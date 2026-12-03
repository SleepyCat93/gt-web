import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { currentRoutine, type Routine } from '../api/training';
import { addDays, dayString, formatDay } from '../lib/date';
import { fakeFetch, page } from './fakeWger';

const today = dayString();
const routine = { id: 86, name: 'Rutina GT prueba', description: '', created: '', start: addDays(today, -6), end: addDays(today, 50), fit_in_week: true };
const set = (weight: string | null) => ({
  slot_entry_id: 543,
  exercise: 73,
  sets: 1,
  weight,
  max_weight: null,
  repetitions: '8',
  max_repetitions: '12',
  rir: null,
  rest: '90',
  text_repr_short: weight ? `8-12 × ${weight} kg` : '8-12',
  comment: '',
});
const torso = { id: 1, routine: 86, order: 1, name: 'Torso', description: '', is_rest: false };
const sequence = [
  { iteration: 1, date: addDays(today, -1), label: null, day: torso, slots: [{ comment: '', is_superset: false, exercises: [73], sets: [set('40'), set('40')] }] },
  { iteration: 1, date: today, label: null, day: torso, slots: [{ comment: '', is_superset: false, exercises: [73], sets: [set('40'), set('40')] }] },
  { iteration: 1, date: addDays(today, 1), label: null, day: { ...torso, id: 2, name: 'Descanso', is_rest: true }, slots: [] },
  { iteration: 1, date: addDays(today, 2), label: null, day: null, slots: [] },
  { iteration: 2, date: addDays(today, 3), label: null, day: torso, slots: [{ comment: '', is_superset: false, exercises: [73], sets: [set('42.5')] }] },
];

function wger(routines: unknown[] = [routine], logs: unknown[] = []) {
  return fakeFetch((url, init) => {
    if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (url.pathname === '/api/v2/language/') return { body: page([{ id: 4, short_name: 'es' }]) };
    if (url.pathname === '/api/v2/routine/') return { body: page(routines) };
    if (url.pathname === '/api/v2/routine/86/date-sequence-gym/') return { body: sequence };
    if (url.pathname === '/api/v2/exerciseinfo/73/')
      return { body: { id: 73, category: { name: 'Chest' }, translations: [{ language: 2, name: 'Bench Press' }, { language: 4, name: 'Press de Banca' }] } };
    if (url.pathname === '/api/v2/exerciseinfo/615/')
      return { body: { id: 615, category: { name: 'Legs' }, translations: [{ language: 4, name: 'Sentadilla' }] } };
    if (url.pathname === '/api/v2/exerciseinfo/')
      return { body: page([{ id: 615, category: { name: 'Legs' }, translations: [{ language: 4, name: 'Sentadilla' }] }]) };
    if (url.pathname === '/api/v2/workoutlog/' && init.method === 'POST')
      return { status: 201, body: { id: 'log-new', session: 's1', ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/workoutlog/') return { body: page(logs) };
    if (url.pathname === '/api/v2/workoutsession/')
      return { body: page(logs.length ? [{ id: 's1', routine: 86, day: 1, datetime_start: new Date().toISOString(), datetime_end: null }] : []) };
    if (init.method === 'DELETE') return { status: 204 };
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

it('picks the routine running today', () => {
  const old = { ...routine, id: 1, start: '2020-01-01', end: '2020-03-01' } as Routine;
  const now = routine as Routine;
  expect(currentRoutine([old, now], today)?.id).toBe(86);
  expect(currentRoutine([old], today)?.id).toBe(1);
  expect(currentRoutine([], today)).toBeNull();
  // Two running: the newest, unless one was picked on this device
  const other = { ...routine, id: 40, start: addDays(today, -1) } as Routine;
  expect(currentRoutine([other, now], today)?.id).toBe(86);
  expect(currentRoutine([other, now], today, 40)?.id).toBe(40);
  expect(currentRoutine([other, now], today, 1)?.id).toBe(86);
});

it('says so when there is no routine yet', async () => {
  wger([]);
  await login('cliente1', '123456');
  renderAt('/ejercicios');
  expect(await screen.findByText('Aún no tienes ninguna rutina.')).toBeInTheDocument();
});

it("shows today's exercises in Spanish and logs a set with the planned values", async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios');
  const card = await screen.findByRole('region', { name: 'Press de Banca' });
  expect(within(card).getByText('2 series · 8-12 rep × 40 kg · descanso 90 s')).toBeInTheDocument();
  // Today the guided workout is the way in; the quick form is behind a switch.
  expect(within(card).queryByLabelText('Repeticiones')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '✎ Apuntar sin guía' }));
  expect(within(card).getByLabelText('Repeticiones')).toHaveValue('8');
  expect(within(card).getByLabelText('Kg')).toHaveValue('40');
  await user.clear(within(card).getByLabelText('Repeticiones'));
  await user.type(within(card).getByLabelText('Repeticiones'), '10');
  await user.click(within(card).getByRole('button', { name: '✓ Serie 1' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body).toMatchObject({
    routine: 86,
    iteration: 1,
    slot_entry: 543,
    exercise: 73,
    repetitions: 10,
    repetitions_target: '8',
    weight: 40,
    weight_target: 40,
  });
});

it('lists the sets done and the session in the history', async () => {
  const logs = [
    { id: 'l1', date: new Date().toISOString(), session: 's1', routine: 86, iteration: 1, slot_entry: 543, exercise: 73, repetitions: '10.00', weight: '40.00' },
    { id: 'l2', date: new Date().toISOString(), session: 's1', routine: 86, iteration: 1, slot_entry: 543, exercise: 73, repetitions: '9.00', weight: '40.00' },
  ];
  const calls = wger([routine], logs);
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios');
  const card = await screen.findByRole('region', { name: 'Press de Banca' });
  expect(await within(card).findByText('Serie 2: 9 rep × 40 kg')).toBeInTheDocument();
  expect(within(card).getByText('2/2')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '✎ Apuntar sin guía' }));
  expect(within(card).getByRole('button', { name: '+ Serie extra' })).toBeInTheDocument();
  const history = screen.getByRole('region', { name: 'Historial' });
  expect(await within(history).findByText(/2 series · Press de Banca/)).toBeInTheDocument();
  expect(within(history).getByText(/Torso/)).toBeInTheDocument();
  await user.click(within(card).getByRole('button', { name: 'Quitar serie 1 de Press de Banca' }));
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  await user.click(within(card).getByRole('button', { name: 'Borrar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/workoutlog/l1/')).toBe(true));
});

it('shows rest days and does not log future days', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios');
  await screen.findByRole('region', { name: 'Press de Banca' });
  const week = screen.getByRole('region', { name: 'Semana' });
  // Open a day of the strip, moving to the next week when it is not shown.
  const open = async (day: string) => {
    const label = new RegExp(`^${formatDay(day)}`);
    if (!within(week).queryByRole('button', { name: label }))
      await user.click(within(week).getByRole('button', { name: 'Semana siguiente' }));
    await user.click(within(week).getByRole('button', { name: label }));
  };
  await open(addDays(today, 1));
  expect(await screen.findByRole('heading', { name: 'Descanso' })).toBeInTheDocument();
  await user.click(within(week).getByRole('button', { name: 'Ir a hoy' }));
  await open(addDays(today, 3));
  const card = await screen.findByRole('region', { name: 'Press de Banca' });
  expect(within(card).getByText('1 serie · 8-12 rep × 42.5 kg · descanso 90 s')).toBeInTheDocument();
  expect(within(card).queryByRole('button', { name: /Serie/ })).not.toBeInTheDocument();
  expect(screen.getByText('Podrás registrar las series ese día.')).toBeInTheDocument();
});

it('logs an exercise that is not in the plan', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios');
  await screen.findByRole('region', { name: 'Press de Banca' });
  await user.click(screen.getByRole('button', { name: '+ Añadir ejercicio' }));
  await user.type(screen.getByLabelText('Buscar ejercicio'), 'sentadilla');
  await user.click(await screen.findByRole('button', { name: /Sentadilla/ }));
  const card = await screen.findByRole('region', { name: 'Sentadilla' });
  expect(within(card).getByText('Fuera de la rutina')).toBeInTheDocument();
  await user.type(within(card).getByLabelText('Repeticiones'), '10');
  await user.type(within(card).getByLabelText('Kg'), '60');
  await user.click(within(card).getByRole('button', { name: '✓ Serie 1' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
  const body = calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body as Record<string, unknown>;
  expect(body).toMatchObject({ routine: 86, iteration: 1, exercise: 615, repetitions: 10, weight: 60 });
  expect(body).not.toHaveProperty('slot_entry');
});

it('shows sets logged outside the plan on their day', async () => {
  const logs = [{ id: 'x1', date: new Date().toISOString(), session: 's1', routine: 86, iteration: 1, slot_entry: null, exercise: 615, repetitions: '12.00', weight: null }];
  wger([routine], logs);
  await login('cliente1', '123456');
  renderAt('/ejercicios');
  const card = await screen.findByRole('region', { name: 'Sentadilla' });
  expect(within(card).getByText('Serie 1: 12 rep')).toBeInTheDocument();
});
