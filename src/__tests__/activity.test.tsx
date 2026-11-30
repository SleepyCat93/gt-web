import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { MEAL_NAMES } from '../api/nutrition';
import { dayString, dayToInstant } from '../lib/date';
import { fakeFetch, page } from './fakeWger';

const today = dayString();

function wger({ categories = [] as object[], measurements = [] as object[] } = {}) {
  let next = 1;
  return fakeFetch((url, init) => {
    const p = url.pathname;
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/trainer-client/') return { status: 403 };
    if (p === '/api/v2/client-goal/') return { body: { steps_per_day: 10000, cardio_minutes_week: 150, use_macros: null } };
    if (p === '/api/v2/measurement-category/' && init.method === 'POST') return { status: 201, body: { id: `cat-${next++}`, ...body } };
    if (p === '/api/v2/measurement-category/') return { body: page(categories) };
    if (p === '/api/v2/measurement/' && init.method === 'POST') return { status: 201, body: { id: `m-${next++}`, ...body } };
    if (p === '/api/v2/measurement/') return { body: page(measurements.filter((m) => (m as { category: string }).category === url.searchParams.get('category'))) };
    if (init.method === 'PATCH') return { body };
    if (p === '/api/v2/nutritionplan/') return { body: page([{ id: 'diary', description: 'Diario GT', only_logging: true }]) };
    if (p === '/api/v2/meal/') return { body: page(MEAL_NAMES.map((name, i) => ({ id: `d${i}`, plan: 'diary', name, time: null }))) };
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
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

const sent = (calls: ReturnType<typeof wger>, method: string, prefix: string) => calls.filter((c) => c.method === method && c.url.startsWith(prefix));

it('logs steps and cardio in Check-In, creating their categories the first time', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/checkin');
  const card = await screen.findByRole('form', { name: 'Actividad' });
  await waitFor(() => expect(within(card).getByLabelText('Pasos')).toHaveAttribute('placeholder', 'Objetivo 10.000'));
  await user.type(within(card).getByLabelText('Pasos'), '8.500');
  await user.type(within(card).getByLabelText('Cardio (min)'), '30');
  await user.click(within(card).getByRole('button', { name: 'Guardar actividad' }));
  await waitFor(() => expect(sent(calls, 'POST', '/api/v2/measurement/')).toHaveLength(2));
  expect(sent(calls, 'POST', '/api/v2/measurement-category/').map((c) => c.body)).toEqual([
    { name: 'Pasos', unit: '', metric_type: 'steps' },
    { name: 'Cardio', unit: 'min', metric_type: 'custom' },
  ]);
  expect(sent(calls, 'POST', '/api/v2/measurement/')[0].body).toMatchObject({ value: 8500, date: dayToInstant(today, '20:00') });
  expect(sent(calls, 'POST', '/api/v2/measurement/')[1].body).toMatchObject({ value: 30 });
});

it('replaces the steps a day already has, and keeps cardio out of the body measurements', async () => {
  const categories = [
    { id: 'steps', name: 'Steps', unit: '', metric_type: 'steps', parent: null },
    { id: 'cardio', name: 'Cardio', unit: 'min', metric_type: 'custom', parent: null },
    { id: 'waist', name: 'Cintura', unit: 'cm', metric_type: 'custom', parent: null },
  ];
  const measurements = [
    { id: 's1', category: 'steps', date: dayToInstant(today, '09:00'), value: '4000' },
    { id: 's2', category: 'steps', date: dayToInstant(today, '19:00'), value: '2000' },
  ];
  const calls = wger({ categories, measurements });
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/checkin');
  const card = await screen.findByRole('form', { name: 'Actividad' });
  await waitFor(() => expect(within(card).getByLabelText('Pasos')).toHaveValue('6000'));
  // Body measurements list Cintura only.
  expect(screen.getByLabelText('Cintura (cm)')).toBeInTheDocument();
  expect(screen.queryByLabelText(/Cardio \(min\) \(/)).not.toBeInTheDocument();

  await user.clear(within(card).getByLabelText('Pasos'));
  await user.type(within(card).getByLabelText('Pasos'), '9000');
  await user.click(within(card).getByRole('button', { name: 'Guardar actividad' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.url === '/api/v2/measurement/s1/')).toBe(true));
  expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ value: 9000 });
  expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/measurement/s2/')).toBe(true);
  expect(sent(calls, 'POST', '/api/v2/measurement/')).toHaveLength(0);
});

it("shows the day's steps and the week's cardio in the diary against the goals", async () => {
  wger({
    categories: [
      { id: 'steps', name: 'Pasos', unit: '', metric_type: 'steps', parent: null },
      { id: 'cardio', name: 'Cardio', unit: 'min', metric_type: 'custom', parent: null },
    ],
    measurements: [
      { id: 's1', category: 'steps', date: dayToInstant(today, '20:00'), value: '7500' },
      { id: 'c1', category: 'cardio', date: dayToInstant(today, '20:00'), value: '45' },
    ],
  });
  await login('cliente1', '123456');
  renderAt('/');
  const card = await screen.findByRole('region', { name: 'Actividad del día' });
  expect(await within(card).findByText('7.500 / 10.000')).toBeInTheDocument();
  expect(within(card).getByText('45 / 150 min')).toBeInTheDocument();
  expect(within(card).getByRole('link', { name: 'Apuntar ›' })).toHaveAttribute('href', `/checkin?day=${today}`);
});
