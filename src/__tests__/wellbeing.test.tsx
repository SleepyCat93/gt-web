import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { dayString } from '../lib/date';
import { fakeFetch, page } from './fakeWger';

let checks: Record<string, unknown>[] = [];
let photos: Record<string, unknown>[] = [];
let waterGoal: number | null = null;

function wger() {
  return fakeFetch((url, init) => {
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/client-goal/') return { body: { steps_per_day: null, cardio_minutes_week: null, water_ml_day: waterGoal, use_macros: null } };
    if (p === '/api/v2/daily-check/' && init.method === 'POST') {
      const row = { id: 5, water_ml: 0, sleep_hours: null, sleep_quality: null, mood: null, stress: null, notes: '', ...JSON.parse(String(init.body)) };
      checks = [row];
      return { status: 201, body: row };
    }
    if (p === '/api/v2/daily-check/5/' && init.method === 'PATCH') {
      checks = [{ ...checks[0], ...JSON.parse(String(init.body)) }];
      return { body: checks[0] };
    }
    if (p === '/api/v2/daily-check/') return { body: page(checks) };
    if (p === '/api/v2/gallery/' && init.method === 'POST') return { status: 201, body: { id: 9, date: dayString(), pose: 'side', description: '', width: 3, height: 4 } };
    if (p === '/api/v2/gallery/') return { body: page(photos) };
    if (p.startsWith('/api/v2/')) return { body: page([]) };
  });
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  checks = [];
  photos = [];
  waterGoal = null;
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it('saves the mood with a tap and counts glasses of water against the goal', async () => {
  waterGoal = 2500;
  const calls = wger();
  await login('cliente1', 'x');
  const user = userEvent.setup();
  renderAt('/checkin');
  const how = await screen.findByRole('region', { name: 'Cómo estás' });
  await user.click(within(how).getByRole('button', { name: 'Ánimo: 4' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/daily-check/')?.body).toEqual({ date: dayString(), mood: 4 }),
  );
  await waitFor(() => expect(within(how).getByRole('button', { name: 'Ánimo: 4' })).toHaveAttribute('aria-pressed', 'true'));

  const water = screen.getByRole('region', { name: 'Agua' });
  expect(within(water).getByText(/de 2500 ml/)).toBeInTheDocument();
  await user.click(within(water).getByRole('button', { name: '+ Vaso (250 ml)' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ water_ml: 250 }));
  expect(await within(water).findByText('250 ml')).toBeInTheDocument();
});

it('uploads a progress photo with its pose', async () => {
  const calls = wger();
  await login('cliente1', 'x');
  const user = userEvent.setup();
  renderAt('/checkin');
  const card = await screen.findByRole('region', { name: 'Fotos de progreso' });
  await user.selectOptions(within(card).getByLabelText('Pose'), 'side');
  await user.upload(within(card).getByLabelText('Añadir foto'), new File(['x'], 'yo.jpg', { type: 'image/jpeg' }));
  await waitFor(() => {
    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/v2/gallery/');
    expect(post).toBeTruthy();
  });
});
