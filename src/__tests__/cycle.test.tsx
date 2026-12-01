import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { setActingAs } from '../api/acting';
import { expected, forecast, periodStarts, type CycleDay } from '../lib/cycle';
import { addDays, dayString } from '../lib/date';
import { fakeFetch, page } from './fakeWger';

const day = (date: string, flow: number): CycleDay => ({ id: 0, date, flow, symptoms: [], notes: '' });
const period = (start: string, n = 4) => Array.from({ length: n }, (_, i) => day(addDays(start, i), 3));
const settings = { enabled: true, cycle_length: 28, period_length: 5 };

it('finds the periods and averages the cycles', () => {
  const days = [...period('2026-09-01'), day('2026-09-15', 1), ...period('2026-10-01'), ...period('2026-10-31')];
  expect(periodStarts(days)).toEqual(['2026-09-01', '2026-10-01', '2026-10-31']);
  const f = forecast(days, settings, '2026-11-05');
  expect(f).toMatchObject({ cycleDay: 6, length: 30, basedOn: 2, next: ['2026-11-30', '2026-12-30', '2027-01-29'] });
  expect(expected(f, 5, '2026-12-04')).toBe(true);
  expect(expected(f, 5, '2026-12-05')).toBe(false);
});

it('uses the setting with one period, and moves a late one to today on', () => {
  const f = forecast(period('2026-10-01'), settings, '2026-11-02');
  expect(f).toMatchObject({ cycleDay: 33, length: 28, basedOn: 0 });
  expect(f.next[0]).toBe('2026-11-26');
  expect(forecast([], settings, '2026-11-02').cycleDay).toBeNull();
});

let enabled = true;
function wger() {
  return fakeFetch((url, init) => {
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/cycle-settings/') {
      const acting = (init.headers as Record<string, string>)['X-Act-As-User'];
      if (acting && init.method === 'PATCH') return { status: 403 };
      if (init.method === 'PATCH') enabled = JSON.parse(String(init.body)).enabled ?? enabled;
      return { body: { ...settings, enabled } };
    }
    if (p === '/api/v2/cycle-day/' && init.method === 'POST') return { status: 201, body: { id: 3, symptoms: [], notes: '', flow: 0, ...JSON.parse(String(init.body)) } };
    if (p.startsWith('/api/v2/')) return { body: page([]) };
  });
}

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  enabled = true;
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it('logs the first day of a period from the Ciclo page', async () => {
  const calls = wger();
  await login('cliente1', 'x');
  const user = userEvent.setup();
  renderAt('/ciclo');
  expect(await screen.findByText(/Apunta el primer día de tu regla/)).toBeInTheDocument();
  const form = screen.getByRole('region', { name: 'Día del ciclo' });
  await user.click(within(form).getByRole('button', { name: 'Medio' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/cycle-day/')?.body).toEqual({ date: dayString(), flow: 3 }));
  expect(screen.getAllByRole('link', { name: 'Ciclo' }).length).toBeGreaterThan(0);
});

it('is hidden while off, and read-only for a trainer working as the client', async () => {
  enabled = false;
  wger();
  await login('cliente1', 'x');
  const first = renderAt('/ajustes');
  const card = await screen.findByRole('region', { name: 'Ciclo menstrual' });
  expect(screen.queryByRole('link', { name: 'Ciclo' })).not.toBeInTheDocument();
  expect(within(card).getByRole('checkbox')).not.toBeChecked();
  first.unmount();

  enabled = true;
  setActingAs({ id: 7, name: 'Ana' });
  const second = renderAt('/ajustes');
  const readOnly = await screen.findByRole('region', { name: 'Ciclo menstrual' });
  expect(within(readOnly).getByRole('checkbox')).toBeDisabled();
  expect((await screen.findAllByRole('link', { name: 'Ciclo' })).length).toBeGreaterThan(0);
  second.unmount();

  renderAt('/ciclo');
  expect(await screen.findByRole('heading', { name: 'Ciclo de Ana' })).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: 'Día del ciclo' })).getByRole('button', { name: 'Medio' })).toBeDisabled();
  setActingAs(null);
});
