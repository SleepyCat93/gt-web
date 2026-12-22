import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import type { PlannedSet, RoutineDay, WorkoutLog } from '../api/training';
import { addDays, dayString } from '../lib/date';
import { bump, clock, matchLogs, nextPending, planText, restAfter, setText, stepsOf, targetText, totals } from '../lib/workout';
import { convertWeight, setWeightUnit, usuallyTimed } from '../lib/units';
import { savePlan, type EntryStructure } from '../api/training';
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

describe('units', () => {
  it('shows plans and sets in kg or lb, and timed sets as time', () => {
    const bench = set(73, 1);
    expect(targetText(bench, 'kg')).toBe('8-12 rep × 40 kg');
    expect(targetText(bench, 'lb')).toBe('8-12 rep × 88 lb');
    expect(convertWeight(100, 'lb', 'kg')).toBe(45.5);
    expect(convertWeight(93, 'lb', 'kg')).toBe(42);
    expect(usuallyTimed('Plancha de antebrazo')).toBe(true);
    expect(usuallyTimed('Press de banca')).toBe(false);
    const plank = { ...set(90, 2), repetitions: '45', max_repetitions: null, repetitions_unit: 3 };
    expect(targetText(plank)).toBe('45 s');
    expect(targetText({ ...plank, repetitions: '1.5', repetitions_unit: 4 })).toBe('1:30 min');
    expect(setText({ repetitions: '60', weight: null, repetitions_unit: 3, weight_unit: null })).toBe('1:00 min');
    expect(setText({ repetitions: '10', weight: '95', repetitions_unit: 1, weight_unit: 2 })).toBe('10 rep × 95 lb');
    // Volume in the unit shown; timed sets count only as sets.
    expect(
      totals(
        [
          { repetitions: '10', weight: '100', weight_unit: 2 },
          { repetitions: '45', weight: null, repetitions_unit: 3 },
        ] as WorkoutLog[],
        'kg',
      ),
    ).toEqual({ sets: 2, reps: 10, volume: 455 });
  });

  it('stores timed plans in seconds and the weight unit on the slot entry', async () => {
    const calls = fakeFetch(() => ({ status: 200, body: {} }));
    const entry = { id: 7, repetition_unit: 1, weight_unit: 1, set_nr_configs: [], repetitions_configs: [], max_repetitions_configs: [], weight_configs: [], rest_configs: [] } as unknown as EntryStructure;
    await savePlan(entry, { sets: 3, repetitions: 45, maxRepetitions: null, weight: 20, rest: 60, timed: true }, 'lb');
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ url: '/api/v2/slot-entry/7/', body: { repetition_unit: 3, weight_unit: 2 } });
    expect(calls.find((c) => c.url === '/api/v2/repetitions-config/')!.body).toMatchObject({ slot_entry: 7, value: 45 });
  });
});

const plank = { ...set(90, 544), repetitions: '45', max_repetitions: null, repetitions_unit: 3, weight: null };
let sequence = [day([{ comment: '', is_superset: false, exercises: [73], sets: [set(73, 543), set(73, 543)] }])];

function wger(logs: unknown[] = []) {
  const stored = [...logs];
  const sessions: unknown[] = [];
  return fakeFetch((url, init) => {
    const method = init.method ?? 'GET';
    if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (url.pathname === '/api/v2/language/') return { body: page([{ id: 4, short_name: 'es' }]) };
    if (url.pathname === '/api/v2/routine/') return { body: page([routine]) };
    if (url.pathname === '/api/v2/routine/86/date-sequence-gym/') return { body: sequence };
    if (url.pathname === '/api/v2/exerciseinfo/73/')
      return { body: { id: 73, category: { name: 'Chest' }, translations: [{ language: 4, name: 'Press de Banca' }] } };
    if (url.pathname === '/api/v2/exerciseinfo/90/')
      return { body: { id: 90, category: { name: 'Abs' }, translations: [{ language: 4, name: 'Plancha' }] } };
    if (url.pathname === '/api/v2/workoutsession/' && method === 'POST') {
      const s = { datetime_end: null, ...JSON.parse(String(init.body)), id: 'live' };
      sessions.push(s);
      return { status: 201, body: s };
    }
    if (url.pathname === '/api/v2/workoutsession/live/' && method === 'PATCH') return { body: { id: 'live' } };
    if (url.pathname === '/api/v2/workoutsession/') return { body: page(sessions) };
    if (url.pathname === '/api/v2/workoutlog/' && method === 'POST') {
      const log = { ...JSON.parse(String(init.body)), id: `log${stored.length + 1}` };
      stored.push(log);
      return { status: 201, body: log };
    }
    const one = url.pathname.match(/^\/api\/v2\/workoutlog\/([^/]+)\/$/);
    if (one && method === 'PATCH') {
      const i = stored.findIndex((l) => (l as { id: string }).id === one[1]);
      stored[i] = { ...(stored[i] as object), ...JSON.parse(String(init.body)) };
      return { body: stored[i] };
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
  // These tests follow the one-set-at-a-time view; the table has its own file.
  localStorage.setItem('gt.workoutView', 'guiado');
});
afterEach(() => {
  vi.unstubAllGlobals();
  setWeightUnit('kg');
});

it('guides a workout set by set, with rest and a summary', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios');
  await user.click(await screen.findByRole('link', { name: '▶ Empezar entreno' }));

  const panel = await screen.findByRole('region', { name: 'Serie actual' });
  expect(await within(panel).findByRole('heading', { name: 'Press de Banca' })).toBeInTheDocument();
  expect(within(panel).getByText(/Ejercicio 1 de 1 · Serie 1 de 2/)).toBeInTheDocument();
  expect(panel.textContent).toContain('Objetivo: 8-12 rep × 40 kg');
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
  expect(within(second).getByText(/Ejercicio 1 de 1 · Serie 2 de 2/)).toBeInTheDocument();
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
  expect(screen.getByText('✓ Entreno guardado. ¡Buen trabajo!')).toBeInTheDocument();
  expect(localStorage.getItem('gt.workout')).toBeNull();
});

it('asks twice before ending with sets left, and skipping a set moves on', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno');
  const panel = await screen.findByRole('region', { name: 'Serie actual' });
  // Skipping is a plain-text action under the big done button, not a ghost button.
  expect(within(panel).getByRole('button', { name: 'Saltar esta serie' })).toHaveClass('text-action');
  await user.click(within(panel).getByRole('button', { name: 'Saltar esta serie' }));
  expect(await screen.findByText(/Ejercicio 1 de 1 · Serie 2 de 2/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Terminar' }));
  // Nothing logged: nothing to save.
  const summary = await screen.findByRole('region', { name: 'Resumen' });
  expect(within(summary).getByText('Aún no has hecho ninguna serie')).toBeInTheDocument();
  await user.click(within(summary).getByRole('button', { name: 'Seguir entrenando' }));
  expect(await screen.findByText(/Ejercicio 1 de 1 · Serie 2 de 2/)).toBeInTheDocument();
  expect(calls.some((c) => c.method !== 'GET' && c.url.startsWith('/api/v2/workout'))).toBe(false);
});

it('picks up a workout already started today', async () => {
  const logs = [{ id: 'l1', date: new Date().toISOString(), session: 's1', routine: 86, iteration: 1, slot_entry: 543, exercise: 73, repetitions: '10.00', weight: '40.00' }];
  wger(logs);
  await login('cliente1', '123456');
  renderAt('/ejercicios');
  const start = await screen.findByRole('link', { name: '▶ Abrir el entreno' });
  expect(start).toHaveAttribute('href', '/ejercicios/entreno?rutina=86');
  const user = userEvent.setup();
  await user.click(start);
  const panel = await screen.findByRole('region', { name: 'Serie actual' });
  expect(within(panel).getByText(/Ejercicio 1 de 1 · Serie 2 de 2/)).toBeInTheDocument();
  expect(screen.getByText('1 de 2 series')).toBeInTheDocument();
});

it('switches to lb during the workout and saves the set in lb', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno');
  const panel = await screen.findByRole('region', { name: 'Serie actual' });
  expect(within(panel).getByLabelText('Kg')).toHaveValue('40');
  await user.click(within(panel).getByRole('button', { name: 'Cambiar a lb' }));
  expect(within(panel).getByLabelText('Lb')).toHaveValue('88');
  expect(panel.textContent).toContain('Objetivo: 8-12 rep × 88 lb');
  await user.click(within(panel).getByRole('button', { name: 'Más lb' }));
  expect(within(panel).getByLabelText('Lb')).toHaveValue('93');
  await user.click(within(panel).getByRole('button', { name: '✓ Serie hecha' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body).toMatchObject({
    weight: 93,
    weight_unit: 2,
    weight_target: 88,
    repetitions_unit: 1,
  });
  expect(localStorage.getItem('gt.weightUnit')).toBe('lb');
});

it('times a plank instead of counting repetitions', async () => {
  const saved = sequence;
  sequence = [day([{ comment: '', is_superset: false, exercises: [90], sets: [plank, plank] }])];
  try {
    const calls = wger();
    await login('cliente1', '123456');
    const user = userEvent.setup();
    renderAt('/ejercicios/entreno');
    const panel = await screen.findByRole('region', { name: 'Serie actual' });
    expect(await within(panel).findByRole('heading', { name: 'Plancha' })).toBeInTheDocument();
    expect(panel.textContent).toContain('Objetivo: 45 s');
    expect(within(panel).getByLabelText('Segundos')).toHaveValue('45');
    expect(within(panel).queryByLabelText('Kg')).not.toBeInTheDocument();
    expect(within(panel).getByRole('timer', { name: 'Cronómetro' })).toHaveTextContent('0:00');
    await user.click(within(panel).getByRole('button', { name: '▶ Iniciar cronómetro' }));
    await user.click(within(panel).getByRole('button', { name: '■ Parar' }));
    // Stopped at once: 0 s is not a set, so put the time by hand.
    await user.clear(within(panel).getByLabelText('Segundos'));
    await user.type(within(panel).getByLabelText('Segundos'), '50');
    await user.click(within(panel).getByRole('button', { name: '✓ Serie hecha' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body).toMatchObject({
      exercise: 90,
      repetitions: 50,
      repetitions_unit: 3,
      repetitions_target: 45,
      weight: null,
      weight_unit: null,
    });
    await user.click(await screen.findByRole('button', { name: 'Saltar descanso' }));
    expect(await screen.findByText('Serie 1: 50 s')).toBeInTheDocument();
  } finally {
    sequence = saved;
  }
});

it('offers to go back to a workout left half done from any section', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno');
  await screen.findByRole('region', { name: 'Serie actual' });
  await user.click(screen.getByRole('link', { name: 'Salir del entreno' }));
  await user.click((await screen.findAllByRole('link', { name: 'Check-In' }))[0]);
  const back = await screen.findByRole('link', { name: '▶ Seguir entrenando' });
  expect(back).toHaveAttribute('href', '/ejercicios/entreno?rutina=86');
});

it('does another routine day on a rest day', async () => {
  const saved = sequence;
  const rest = { iteration: 1, date: today, label: null, day: { id: 2, name: 'Descanso', description: '', is_rest: true }, slots: [] };
  const legs = { iteration: 2, date: addDays(today, 2), label: null, day: { id: 3, name: 'Pierna', description: '', is_rest: false }, slots: [{ comment: '', is_superset: false, exercises: [90], sets: [plank] }] };
  const torsoBefore = { ...day([{ comment: '', is_superset: false, exercises: [73], sets: [set(73, 543)] }]), date: addDays(today, -1) };
  const torsoLater = { ...torsoBefore, iteration: 2, date: addDays(today, 6) };
  sequence = [torsoBefore, rest, legs, torsoLater];
  try {
    const calls = wger();
    await login('cliente1', '123456');
    const user = userEvent.setup();
    renderAt('/ejercicios');
    expect(await screen.findByRole('heading', { name: 'Descanso' })).toBeInTheDocument();
    const pick = screen.getByRole('group', { name: 'Entrenar otro día' });
    await user.selectOptions(within(pick).getByLabelText('Día de la rutina'), 'Torso');
    await user.click(within(pick).getByRole('link', { name: '▶ Empezar entreno' }));
    const panel = await screen.findByRole('region', { name: 'Serie actual' });
    expect(await within(panel).findByRole('heading', { name: 'Press de Banca' })).toBeInTheDocument();
    expect(screen.getByText('Torso')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: '✓ Serie hecha' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
    // The day done, with the targets of the closest week.
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutsession/')!.body).toMatchObject({ day: 1 });
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body).toMatchObject({ iteration: 1, slot_entry: 543 });
    expect(JSON.parse(localStorage.getItem('gt.workout')!)).toMatchObject({ dayId: 1 });
    // Leaving and coming back opens the same day.
    await user.click(screen.getByRole('link', { name: 'Salir del entreno' }));
    await user.click(await screen.findByRole('link', { name: '▶ Seguir con el entreno' }));
    expect(await screen.findByText('1 de 1 series')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar y terminar' }));
    // Back in Ejercicios the day shows as Torso, done instead of the rest.
    expect(await screen.findByText('✓ Entreno guardado. ¡Buen trabajo!')).toBeInTheDocument();
    expect(await screen.findByText('Hecho en lugar del descanso.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Torso' })).toBeInTheDocument();
    expect(screen.queryByText('Fuera de la rutina')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Entrenar otro día' })).not.toBeInTheDocument();
  } finally {
    sequence = saved;
  }
});

describe('planText', () => {
  const set = (reps: number, weight: number, comment = '') =>
    ({ slot_entry_id: 1, exercise: 1, weight, max_weight: null, weight_unit: 1, repetitions: reps, max_repetitions: null, repetitions_unit: 1, rir: null, rest: 90, text_repr_short: '', comment }) as PlannedSet;
  it('keeps warm-up sets apart from the work sets', () => {
    expect(planText([set(8, 20, 'Calentamiento'), set(10, 40), set(10, 40), set(10, 40)])).toBe(
      '3 series · 10 rep × 40 kg · descanso 90 s / + 1 de calentamiento: 8 rep × 20 kg',
    );
  });
  it('names the sets that carry their own label', () => {
    expect(planText([set(10, 70), set(15, 60, 'Back-off')])).toBe('1 serie · 10 rep × 70 kg / 1 serie · 15 rep × 60 kg (back-off) · descanso 90 s');
  });
  it('lists different work sets one after another', () => {
    expect(planText([set(12, 30), set(10, 35)])).toBe('1 serie · 12 rep × 30 kg / 1 serie · 10 rep × 35 kg · descanso 90 s');
  });
});

it('keeps a note with a set and edits a set already done without deleting it', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno?rutina=86');

  const panel = await screen.findByRole('region', { name: 'Serie actual' });
  await user.click(within(panel).getByRole('button', { name: '+ Nota' }));
  await user.type(within(panel).getByLabelText('Nota de esta serie'), 'Codo derecho molesta');
  await user.click(within(panel).getByRole('button', { name: '✓ Serie hecha' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body).toMatchObject({
      notes: 'Codo derecho molesta',
      repetitions: 8,
    }),
  );

  const rest = await screen.findByRole('region', { name: 'Descanso' });
  // A browser that cannot send alerts is not asked to allow them.
  expect(within(rest).queryByRole('group', { name: 'Avisar con la pantalla bloqueada' })).not.toBeInTheDocument();
  await user.click(within(rest).getByRole('button', { name: 'Saltar descanso' }));

  const second = await screen.findByRole('region', { name: 'Serie actual' });
  expect(within(second).getByText('“Codo derecho molesta”')).toBeInTheDocument();
  await user.click(within(second).getByRole('button', { name: 'Editar serie 1' }));
  const form = within(second).getByRole('form', { name: 'Editar serie 1' });
  await user.clear(within(form).getByLabelText('Repeticiones'));
  await user.type(within(form).getByLabelText('Repeticiones'), '10');
  await user.clear(within(form).getByLabelText('Nota'));
  await user.type(within(form).getByLabelText('Nota'), 'Bien');
  await user.click(within(form).getByRole('button', { name: 'Guardar' }));

  await waitFor(() =>
    expect(calls.find((c) => c.method === 'PATCH' && c.url === '/api/v2/workoutlog/log1/')!.body).toMatchObject({
      repetitions: 10,
      weight: 40,
      notes: 'Bien',
    }),
  );
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  expect(await within(second).findByText('Serie 1: 10 rep × 40 kg')).toBeInTheDocument();
  expect(within(second).getByText('“Bien”')).toBeInTheDocument();
});
