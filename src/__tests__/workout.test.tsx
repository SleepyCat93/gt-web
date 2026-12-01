import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import type { PlannedSet, RoutineDay, WorkoutLog } from '../api/training';
import { addDays, dayString } from '../lib/date';
import { bump, clock, matchLogs, nextPending, restAfter, stepsOf, totals } from '../lib/workout';
import { fakeFetch, page } from './fakeWger';

const today = dayString();
const routine = { id: 86, name: 'Rutina GT prueba', description: '', created: '', start: addDays(today, -6), end: addDays(today, 50), fit_in_week: true };
const set = (exercise: number, entry: number, rest: string | null = '60'): PlannedSet => ({
  slot_entry_id: entry,
  exercise,
  weight: exercise === 73 ? '40' : null,
  max_weight: null,
  repetitions: '8',
  max_repetitions: '12',
  rir: null,
  rest,
  text_repr_short: '',
  comment: '',
});
const torso = { id: 1, name: 'Torso', description: '', is_rest: false };
const day = (slots: RoutineDay['slots']): RoutineDay => ({ iteration: 1, date: today, label: null, day: torso, slots });

describe('workout steps', () => {
  const superset = day([
    { comment: '', is_superset: false, exercises: [73], sets: [set(73, 1), set(73, 1)] },
    // wger already interleaves supersets: A B A B
    { comment: '', is_superset: true, exercises: [10, 11], sets: [set(10, 2, '90'), set(11, 3, '90'), set(10, 2, '90'), set(11, 3, '90')] },
  ]);
  const steps = stepsOf(superset);

  it('numbers the sets of each exercise', () => {
    expect(steps.map((s) => `${s.exercise}:${s.setNo}/${s.setsOfExercise}`)).toEqual([
      '73:1/2', '73:2/2', '10:1/2', '11:1/2', '10:2/2', '11:2/2',
    ]);
  });

  it('rests between sets but not inside a superset round, and not after the last set', () => {
    expect(steps.map((_, i) => restAfter(steps, i))).toEqual([60, 60, 0, 90, 0, 0]);
  });

  it('fills steps with the logs of their slot entry, in order', () => {
    const log = (id: string, entry: number) => ({ id, slot_entry: entry, exercise: 0 }) as unknown as WorkoutLog;
    const done = matchLogs(steps, [log('a', 1), log('b', 2), log('c', null as unknown as number)]);
    expect(done.map((d) => d?.id ?? null)).toEqual(['a', null, 'b', null, null, null]);
    expect(nextPending(done, [], 0)).toBe(1);
    expect(nextPending(done, [1], 0)).toBe(3);
    expect(nextPending(done, [], 4)).toBe(4);
    expect(nextPending(done.map(() => log('x', 1)), [], 0)).toBeNull();
  });

  it('steps numbers, totals and clocks', () => {
    expect(bump('40', 2.5)).toBe('42.5');
    expect(bump('1', -2.5)).toBe('0');
    expect(bump('', 1)).toBe('1');
    expect(totals([{ repetitions: '10', weight: '40' }, { repetitions: 8, weight: null }] as WorkoutLog[])).toEqual({ sets: 2, reps: 18, volume: 400 });
    expect(clock(75)).toBe('1:15');
    expect(clock(3725)).toBe('1:02:05');
  });
});

const sequence = [day([{ comment: '', is_superset: false, exercises: [73], sets: [set(73, 543), set(73, 543)] }])];

function wger(logs: unknown[] = []) {
  const stored = [...logs];
  return fakeFetch((url, init) => {
    const method = init.method ?? 'GET';
    if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (url.pathname === '/api/v2/language/') return { body: page([{ id: 4, short_name: 'es' }]) };
    if (url.pathname === '/api/v2/routine/') return { body: page([routine]) };
    if (url.pathname === '/api/v2/routine/86/date-sequence-gym/') return { body: sequence };
    if (url.pathname === '/api/v2/exerciseinfo/73/')
      return { body: { id: 73, category: { name: 'Chest' }, translations: [{ language: 4, name: 'Press de Banca' }] } };
    if (url.pathname === '/api/v2/workoutsession/' && method === 'POST')
      return { status: 201, body: { id: 'live', datetime_end: null, ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/workoutsession/live/' && method === 'PATCH') return { body: { id: 'live' } };
    if (url.pathname === '/api/v2/workoutsession/') return { body: page([]) };
    if (url.pathname === '/api/v2/workoutlog/' && method === 'POST') {
      const log = { id: `log${stored.length + 1}`, ...JSON.parse(String(init.body)) };
      stored.push(log);
      return { status: 201, body: log };
    }
    if (url.pathname === '/api/v2/workoutlog/') return { body: page(stored) };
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

it('guides a workout set by set, with rest and a summary', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios');
  await user.click(await screen.findByRole('link', { name: '▶ Empezar entreno guiado' }));

  const panel = await screen.findByRole('region', { name: 'Serie actual' });
  expect(await within(panel).findByRole('heading', { name: 'Press de Banca' })).toBeInTheDocument();
  expect(within(panel).getByText('Serie 1 de 2')).toBeInTheDocument();
  expect(within(panel).getByText('Objetivo: 8-12 rep × 40 kg')).toBeInTheDocument();
  expect(within(panel).getByLabelText('Kg')).toHaveValue('40');
  await user.click(within(panel).getByRole('button', { name: 'Más kg' }));
  expect(within(panel).getByLabelText('Kg')).toHaveValue('42.5');
  await user.click(within(panel).getByRole('button', { name: 'Más repeticiones' }));
  await user.click(within(panel).getByRole('button', { name: '✓ Serie hecha' }));

  // The session opens with the first set, and the set goes into it.
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutsession/')!.body).toMatchObject({ routine: 86, day: 1 });
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body).toMatchObject({
    session: 'live',
    slot_entry: 543,
    repetitions: 9,
    weight: 42.5,
  });

  const rest = await screen.findByRole('region', { name: 'Descanso' });
  expect(within(rest).getByRole('timer')).toHaveTextContent(/^[01]:\d\d$/);
  expect(within(rest).getByText(/Siguiente: Press de Banca · serie 2 de 2/)).toBeInTheDocument();
  expect(screen.getByText('1 de 2 series')).toBeInTheDocument();
  await user.click(within(rest).getByRole('button', { name: 'Saltar descanso' }));

  const second = await screen.findByRole('region', { name: 'Serie actual' });
  expect(within(second).getByText('Serie 2 de 2')).toBeInTheDocument();
  // Starts from what was just lifted.
  expect(within(second).getByLabelText('Kg')).toHaveValue('42.5');
  expect(within(second).getByText('Serie 1: 9 rep × 42.5 kg')).toBeInTheDocument();
  await user.click(within(second).getByRole('button', { name: '✓ Serie hecha' }));

  const summary = await screen.findByRole('region', { name: 'Resumen' });
  expect(within(summary).getByRole('heading', { name: '¡Entreno completado!' })).toBeInTheDocument();
  expect(within(summary).getByText('765 kg')).toBeInTheDocument();
  await user.click(within(summary).getByRole('button', { name: '💪 Bien' }));
  await user.click(within(summary).getByRole('button', { name: 'Guardar y terminar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.url === '/api/v2/workoutsession/live/')).toBe(true));
  expect(calls.find((c) => c.method === 'PATCH')!.body).toMatchObject({ impression: '3', notes: '' });
  expect(await screen.findByRole('heading', { name: 'Ejercicios' })).toBeInTheDocument();
  expect(localStorage.getItem('gt.workout')).toBeNull();
});

it('asks twice before ending with sets left, and skipping a set moves on', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno');
  const panel = await screen.findByRole('region', { name: 'Serie actual' });
  await user.click(within(panel).getByRole('button', { name: 'Saltar esta serie' }));
  expect(await screen.findByText('Serie 2 de 2')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Terminar' }));
  // Nothing logged: nothing to save.
  const summary = await screen.findByRole('region', { name: 'Resumen' });
  expect(within(summary).getByText('Aún no has hecho ninguna serie')).toBeInTheDocument();
  await user.click(within(summary).getByRole('button', { name: 'Seguir entrenando' }));
  expect(await screen.findByText('Serie 2 de 2')).toBeInTheDocument();
  expect(calls.some((c) => c.method !== 'GET' && c.url.startsWith('/api/v2/workout'))).toBe(false);
});

it('picks up a workout already started today', async () => {
  const logs = [{ id: 'l1', date: new Date().toISOString(), session: 's1', routine: 86, iteration: 1, slot_entry: 543, exercise: 73, repetitions: '10.00', weight: '40.00' }];
  wger(logs);
  await login('cliente1', '123456');
  renderAt('/ejercicios');
  const start = await screen.findByRole('link', { name: '▶ Seguir con el entreno guiado' });
  expect(start).toHaveAttribute('href', '/ejercicios/entreno?rutina=86');
  const user = userEvent.setup();
  await user.click(start);
  const panel = await screen.findByRole('region', { name: 'Serie actual' });
  expect(within(panel).getByText('Serie 2 de 2')).toBeInTheDocument();
  expect(screen.getByText('1 de 2 series')).toBeInTheDocument();
});
