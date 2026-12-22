import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import type { PlannedSet, RoutineDay, WorkoutLog } from '../api/training';
import { addDays, dayString } from '../lib/date';
import { matchLogs, stepsOf } from '../lib/workout';
import {
  addExercise,
  addSet,
  applyEdits,
  editsText,
  moveBlock,
  removeAddedSet,
  removeExercise,
  swapExercise,
  weightStep,
} from '../lib/workoutEdits';
import { recordOf } from '../lib/records';
import { fakeFetch, page } from './fakeWger';

const today = dayString();
const routine = { id: 86, name: 'Rutina GT prueba', description: '', created: '', start: addDays(today, -6), end: addDays(today, 50), fit_in_week: true };
const set = (exercise: number, entry: number, extra: Partial<PlannedSet> = {}): PlannedSet => ({
  slot_entry_id: entry,
  exercise,
  weight: '40',
  max_weight: null,
  repetitions: '8',
  max_repetitions: null,
  rir: null,
  rest: '60',
  text_repr_short: '',
  comment: '',
  ...extra,
});
const torso = { id: 1, name: 'Torso', description: '', is_rest: false };
const day = (slots: RoutineDay['slots']): RoutineDay => ({ iteration: 1, date: today, label: null, day: torso, slots });
const log = (id: string, exercise: number, entry: number | null, extra: Partial<WorkoutLog> = {}) =>
  ({ id, exercise, slot_entry: entry, repetitions: '8', weight: '40', weight_unit: 1, repetitions_unit: 1, date: '', ...extra }) as WorkoutLog;

describe('changes to today’s workout', () => {
  const plan = stepsOf(
    day([
      { comment: '', is_superset: false, exercises: [73], sets: [set(73, 1, { type: 'warmup', weight: '20' }), set(73, 1), set(73, 1)] },
      { comment: '', is_superset: false, exercises: [10], sets: [set(10, 2), set(10, 2)] },
    ]),
  );

  it('reads the set type from wger', () => {
    expect(plan.map((s) => s.type)).toEqual(['warmup', 'normal', 'normal', 'normal', 'normal']);
    expect(plan.map((s) => s.key)).toEqual(['1:1', '1:2', '1:3', '2:1', '2:2']);
  });

  it('swaps an exercise for today, keeping the slot so the trainer sees what replaced what', () => {
    const steps = applyEdits(plan, swapExercise({}, plan[3], 74));
    expect(steps.filter((s) => s.slot === 1).map((s) => [s.exercise, s.original, s.set.slot_entry_id])).toEqual([
      [74, 10, 2],
      [74, 10, 2],
    ]);
    // Swapping back to the planned one undoes it.
    const back = swapExercise(swapExercise({}, plan[3], 74), steps[3], 10);
    expect(back.swaps).toEqual({});
    expect(editsText(plan, steps, (id) => `E${id}`)).toBe('E10 → E74');
  });

  it('adds and takes off exercises and sets', () => {
    let e = addExercise({}, 99);
    e = addSet(e, 73);
    e = removeExercise(e, 10);
    const steps = applyEdits(plan, e);
    expect(steps.map((s) => `${s.exercise}:${s.setNo}/${s.setsOfExercise}${s.free ? 'f' : ''}${s.extra ? '+' : ''}`)).toEqual([
      '73:1/4', '73:2/4', '73:3/4', '73:4/4+', '99:1/3f', '99:2/3f', '99:3/3f',
    ]);
    expect(editsText(plan, steps, (id) => `E${id}`)).toBe('+ E99; − E10');
    // The added set goes first; then the added exercise loses one; a planned set can't go this way.
    expect(removeAddedSet(e, 73)?.extraSets).toEqual({ 73: 0 });
    expect(removeAddedSet(e, 99)?.added).toEqual([{ exercise: 99, sets: 2 }]);
    expect(removeAddedSet({}, 10)).toBeNull();
  });

  it('puts a set saved from a given row in that row, whatever the order', () => {
    const logs = [log('x', 73, 1)];
    expect(matchLogs(plan, logs, { x: '1:3' }).map((l) => l?.id ?? null)).toEqual([null, null, 'x', null, null]);
    // A row that no longer fits (another slot) falls back to the order.
    expect(matchLogs(plan, logs, { x: '2:1' }).map((l) => l?.id ?? null)).toEqual(['x', null, null, null, null]);
  });

  it('moves blocks up and down', () => {
    const e = moveBlock(plan, {}, 1, -1);
    expect(applyEdits(plan, e).map((s) => s.exercise)).toEqual([10, 10, 73, 73, 73]);
  });

  it('never loses a set already saved that the plan has no place for', () => {
    const logs = [log('a', 10, 2), log('b', 10, 2), log('c', 10, 2), log('d', 55, null)];
    const steps = applyEdits(plan, {}, logs);
    expect(steps.map((s) => s.exercise)).toEqual([73, 73, 73, 10, 10, 10, 55]);
    expect(matchLogs(steps, logs).map((l) => l?.id ?? null)).toEqual([null, null, null, 'a', 'b', 'c', 'd']);
  });

  it('steps the weight by the equipment', () => {
    expect(weightStep(['Dumbbell'], 'Press inclinado', 'kg')).toBe(2);
    expect(weightStep([], 'Jalón al pecho', 'kg')).toBe(5);
    expect(weightStep(['Cable machine'], 'Face pull', 'lb')).toBe(10);
    expect(weightStep(['Barbell'], 'Sentadilla', 'kg')).toBe(2.5);
  });

  it('tells a new record from an old one, and the first time is none', () => {
    const before = [log('a', 73, 1, { weight: '60', repetitions: '5' })];
    expect(recordOf(log('n', 73, 1, { weight: '62.5', repetitions: '3' }), before, 'kg')).toMatchObject({ kind: 'weight', value: 62.5 });
    expect(recordOf(log('n', 73, 1, { weight: '60', repetitions: '8' }), before, 'kg')).toMatchObject({ kind: 'oneRm' });
    expect(recordOf(log('n', 73, 1, { weight: '50', repetitions: '5' }), before, 'kg')).toBeNull();
    expect(recordOf(log('n', 73, 1), [], 'kg')).toBeNull();
  });
});

// ---- The table on screen ------------------------------------------------------

const info = (id: number, name: string, equipment: string[] = []) => ({
  id,
  category: { id: 11, name: 'Chest' },
  equipment: equipment.map((n) => ({ name: n })),
  images: [{ image: `/media/${id}.png`, is_main: true }],
  videos: [],
  muscles: [{ name: 'Pectoralis major', name_en: 'Chest' }],
  muscles_secondary: [],
  license_author: 'wger',
  translations: [{ language: 4, name, description: '<p>Baja la barra al pecho.</p>' }],
});

function wger(history: WorkoutLog[] = []) {
  const stored: WorkoutLog[] = [];
  const sessions: unknown[] = [];
  return {
    stored,
    calls: fakeFetch((url, init) => {
      const method = init.method ?? 'GET';
      if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
      if (url.pathname === '/api/v2/language/') return { body: page([{ id: 4, short_name: 'es' }]) };
      if (url.pathname === '/api/v2/routine/') return { body: page([routine]) };
      if (url.pathname === '/api/v2/routine/86/date-sequence-gym/')
        return { body: [day([{ comment: '', is_superset: false, exercises: [73], sets: [set(73, 543), set(73, 543)] }])] };
      if (url.pathname === '/api/v2/exerciseinfo/73/') return { body: info(73, 'Press de Banca', ['Barbell']) };
      if (url.pathname === '/api/v2/exerciseinfo/74/') return { body: info(74, 'Press con mancuernas', ['Dumbbell']) };
      if (url.pathname === '/api/v2/exerciseinfo/' && url.searchParams.get('name__search'))
        return { body: page([info(74, 'Press con mancuernas', ['Dumbbell'])]) };
      if (url.pathname === '/api/v2/exerciseinfo/' && url.searchParams.get('category') === '11')
        return { body: page([info(73, 'Press de Banca', ['Barbell']), info(74, 'Press con mancuernas', ['Dumbbell'])]) };
      if (url.pathname === '/api/v2/workoutsession/' && method === 'POST') {
        const s = { datetime_end: null, ...JSON.parse(String(init.body)), id: 'live' };
        sessions.push(s);
        return { status: 201, body: s };
      }
      if (url.pathname === '/api/v2/workoutsession/live/' && method === 'PATCH') return { body: { id: 'live' } };
      if (url.pathname === '/api/v2/workoutsession/') return { body: page(sessions) };
      if (url.pathname === '/api/v2/workoutlog/' && method === 'POST') {
        const l = { ...JSON.parse(String(init.body)), id: `log${stored.length + 1}` };
        stored.push(l);
        return { status: 201, body: l };
      }
      const one = url.pathname.match(/^\/api\/v2\/workoutlog\/([^/]+)\/$/);
      if (one && method === 'DELETE') {
        stored.splice(stored.findIndex((l) => l.id === one[1]), 1);
        return { status: 204 };
      }
      if (url.pathname === '/api/v2/workoutlog/') {
        const ex = url.searchParams.get('exercise');
        if (ex) return { body: page(history.filter((l) => l.exercise === Number(ex))) };
        return { body: page(stored) };
      }
    }),
  };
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

const lastWeek = new Date(Date.now() - 7 * 86400_000).toISOString();

it('shows every set in a table, filled in, and saves each with one tap', async () => {
  const { calls } = wger([log('h1', 73, 543, { weight: '40', repetitions: '8', date: lastWeek }), log('h2', 73, 543, { weight: '40', repetitions: '7', date: lastWeek })]);
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno');

  const card = await screen.findByRole('region', { name: 'Press de Banca' });
  expect(within(card).getByLabelText('Kg serie 1 de Press de Banca')).toHaveValue('40');
  expect(within(card).getByLabelText('Repeticiones serie 2 de Press de Banca')).toHaveValue('8');
  // Last time, set by set.
  const prev = await within(card).findByRole('button', { name: 'Copiar la última vez: 7 rep × 40 kg' });
  expect(prev).toBeInTheDocument();
  // Previous set is a teal reference pill, not a bordered ghost button.
  expect(prev).toHaveClass('wk-prev');

  // A barbell goes up 2.5 kg a tap.
  await user.click(within(card).getByLabelText('Kg serie 1 de Press de Banca'));
  await user.click(await within(card).findByRole('button', { name: '+2.5 kg' }));
  expect(within(card).getByLabelText('Kg serie 1 de Press de Banca')).toHaveValue('42.5');
  await user.click(within(card).getByRole('button', { name: 'Hecha serie 1 de Press de Banca' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body).toMatchObject({ slot_entry: 543, weight: 42.5, repetitions: 8 });

  // The next set follows the one just done, the rest timer shows at the bottom, and a record is cheered.
  await waitFor(() => expect(within(card).getByLabelText('Kg serie 2 de Press de Banca')).toHaveValue('42.5'));
  expect(screen.getByRole('region', { name: 'Descanso' })).toBeInTheDocument();
  expect(await screen.findByRole('status')).toHaveTextContent('Nuevo récord de peso: 42,5 kg (antes 40)');
  expect(screen.getByText('1 de 2 series')).toBeInTheDocument();

  // Unticking deletes the set.
  await user.click(within(card).getByRole('button', { name: 'Desmarcar serie 1 de Press de Banca' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
});

it('swaps a busy machine for another exercise of the group, and the trainer sees it', async () => {
  const { calls } = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno');

  await user.click(await screen.findByRole('button', { name: 'Opciones de Press de Banca' }));
  await user.click(screen.getByRole('button', { name: '🔄 Cambiar por otro ejercicio' }));
  const chooser = await screen.findByRole('dialog', { name: 'Cambiar Press de Banca por…' });
  await user.click(await within(chooser).findByRole('button', { name: /Press con mancuernas/ }));

  const card = await screen.findByRole('region', { name: 'Press con mancuernas' });
  expect(within(card).getByText(/Cambiado hoy/)).toBeInTheDocument();
  // Dumbbells go up 2 kg a tap.
  await user.click(within(card).getByLabelText('Kg serie 1 de Press con mancuernas'));
  expect(await within(card).findByRole('button', { name: '+2 kg' })).toBeInTheDocument();
  await user.click(within(card).getByRole('button', { name: 'Hecha serie 1 de Press con mancuernas' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body).toMatchObject({ exercise: 74, slot_entry: 543 });

  await user.click(screen.getByRole('button', { name: 'Terminar entreno' }));
  const summary = await screen.findByRole('region', { name: 'Resumen' });
  expect(within(summary).getByText(/Press de Banca → Press con mancuernas/)).toBeInTheDocument();
  await user.click(within(summary).getByRole('button', { name: 'Guardar y terminar' }));
  await user.click(await within(summary).findByRole('button', { name: 'Sí, terminar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.url === '/api/v2/workoutsession/live/')).toBe(true));
  expect((calls.find((c) => c.method === 'PATCH')!.body as { notes: string }).notes).toBe('Cambios de hoy: Press de Banca → Press con mancuernas');
});

it('adds an exercise and a set, and shows how an exercise is done', async () => {
  const { calls } = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno');

  const card = await screen.findByRole('region', { name: 'Press de Banca' });
  // Foot actions are differentiated: + Serie is amber, + Nota is plain text.
  expect(within(card).getByRole('button', { name: '+ Serie' })).toHaveClass('add-set-btn');
  expect(within(card).getByRole('button', { name: '+ Nota' })).toHaveClass('text-action');
  await user.click(within(card).getByRole('button', { name: '+ Serie' }));
  expect(within(card).getByLabelText('Kg serie 3 de Press de Banca')).toHaveValue('40');

  await user.click(within(card).getByRole('button', { name: 'Cómo se hace: Press de Banca' }));
  const howTo = await screen.findByRole('dialog', { name: 'Press de Banca' });
  expect(within(howTo).getByText('Baja la barra al pecho.')).toBeInTheDocument();
  expect(within(howTo).getByText(/Autoría: wger/)).toBeInTheDocument();
  await user.click(within(howTo).getByRole('button', { name: 'Cerrar' }));

  await user.click(screen.getByRole('button', { name: '+ Añadir ejercicio' }));
  const chooser = await screen.findByRole('dialog', { name: 'Añadir ejercicio' });
  await user.type(within(chooser).getByLabelText('Buscar ejercicio'), 'mancuernas');
  await user.click(await within(chooser).findByRole('button', { name: /Press con mancuernas/ }));
  const added = await screen.findByRole('region', { name: 'Press con mancuernas' });
  expect(within(added).getByText(/Añadido hoy/)).toBeInTheDocument();
  await user.type(within(added).getByLabelText('Kg serie 1 de Press con mancuernas'), '14');
  await user.type(within(added).getByLabelText('Repeticiones serie 1 de Press con mancuernas'), '10');
  await user.click(within(added).getByRole('button', { name: 'Hecha serie 1 de Press con mancuernas' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
  const body = calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body as Record<string, unknown>;
  expect(body).toMatchObject({ exercise: 74, weight: 14, repetitions: 10 });
  expect(body.slot_entry).toBeUndefined();
  // Still there after the set is saved (it is matched by exercise, not by slot).
  expect(await within(added).findByRole('button', { name: 'Desmarcar serie 1 de Press con mancuernas' })).toBeInTheDocument();
});

it('opens the history of an exercise from the workout', async () => {
  wger([log('h1', 73, 543, { weight: '50', repetitions: '5', date: lastWeek })]);
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno');
  await user.click(await screen.findByRole('button', { name: 'Historial de Press de Banca' }));
  const sheet = await screen.findByRole('dialog', { name: 'Historial · Press de Banca' });
  expect(await within(sheet).findByText('50 kg × 5')).toBeInTheDocument();
  expect(within(sheet).getByText('5 rep × 50 kg')).toBeInTheDocument();
});

it('switches the table between kg and lb, converting what was typed, and saves in lb', async () => {
  const { calls } = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/entreno');

  const card = await screen.findByRole('region', { name: 'Press de Banca' });
  // Set 2 is typed by hand; set 1 follows the plan.
  await user.clear(within(card).getByLabelText('Kg serie 2 de Press de Banca'));
  await user.type(within(card).getByLabelText('Kg serie 2 de Press de Banca'), '50');
  await user.click(within(card).getByRole('button', { name: 'Cambiar a libras' }));

  expect(await within(card).findByLabelText('Lb serie 1 de Press de Banca')).toHaveValue('88');
  expect(within(card).getByLabelText('Lb serie 2 de Press de Banca')).toHaveValue('110');
  expect(localStorage.getItem('gt.weightUnit')).toBe('lb');

  await user.click(within(card).getByRole('button', { name: 'Hecha serie 2 de Press de Banca' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')).toBe(true));
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/workoutlog/')!.body).toMatchObject({ weight: 110, weight_unit: 2 });

  // And back.
  await user.click(within(card).getByRole('button', { name: 'Cambiar a kilos' }));
  expect(await within(card).findByLabelText('Kg serie 1 de Press de Banca')).toHaveValue('40');
});
