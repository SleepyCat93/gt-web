import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { MEAL_NAMES } from '../api/nutrition';
import { addDays, dayString } from '../lib/date';
import { isoWeekday, joinDescription, splitDescription, weekdaysText } from '../api/diets';
import { flushOutbox } from '../api/client';
import { outbox } from '../api/offline';
import { fakeFetch, page } from './fakeWger';

const today = dayString();
const DIARY = 'diary-plan';
const diaryMeals = MEAL_NAMES.map((name, i) => ({ id: `dm${i}`, plan: DIARY, name, time: null }));
const avena = { id: 60, name: 'Copos de avena', brand: null, code: null, energy: 370, protein: '13', carbohydrates: '59', fat: '7', weight_units: [] };
const clients = [{ id: 1, client: 21, client_username: 'cliente1', client_first_name: 'Ana', client_last_name: 'López' }];

interface Opts {
  coach?: boolean;
  library?: boolean;
  assigned?: { start: string; end: string; description?: string } | null;
  ticked?: boolean;
}

/** Without signal: every request fails as on a phone with no connection. */
let down = false;
/** The library diet's name on the server (another device can rename it). */
let libName = 'Definición';
/** Adding a food to a diet fails on the server. */
let foodFails = false;
/** Renaming the library diet fails on the server. */
let renameFails = false;
/** Deleting a meal of a diet fails on the server. */
let mealDeleteFails = false;

function wger({ coach = false, library = false, assigned = null, ticked = false }: Opts = {}) {
  let next = 500;
  return fakeFetch((url, init) => {
    if (down) throw new TypeError('Failed to fetch');
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/trainer-client/') return coach ? { body: page(clients) } : { status: 403 };
    if (p === '/api/v2/nutritionplan/' && init.method === 'POST') return { status: 201, body: { id: `plan-${next++}`, start: null, end: null, ...body } };
    if (p === '/api/v2/nutritionplan/')
      return {
        body: page([
          { id: DIARY, description: 'Diario GT', only_logging: true, start: '2026-01-01', end: null },
          ...(library ? [{ id: 'lib1', description: 'Definición', only_logging: false, start: '2026-11-01', end: null }] : []),
          ...(assigned ? [{ id: 'asg1', description: 'Definición', only_logging: false, ...assigned }] : []),
        ]),
      };
    if (p === '/api/v2/nutritionplan/lib1/' && init.method === 'PATCH') {
      if (renameFails) return { status: 500, body: {} };
      libName = body.description;
    }
    if (p === '/api/v2/nutritionplan/lib1/') return { body: { id: 'lib1', description: libName, only_logging: false, start: '2026-11-01', end: null } };
    if (p.startsWith('/api/v2/meal/') && init.method === 'DELETE' && mealDeleteFails) return { status: 500, body: {} };
    if (p === '/api/v2/meal/' && init.method === 'POST') return { status: 201, body: { id: `meal-${next++}`, ...body } };
    if (p === '/api/v2/meal/' && url.searchParams.get('plan') === DIARY) return { body: page(diaryMeals) };
    if (p === '/api/v2/meal/' && ['lib1', 'asg1'].includes(url.searchParams.get('plan')!))
      return { body: page([{ id: 'desayuno', plan: url.searchParams.get('plan'), name: 'Desayuno', time: '08:00:00' }]) };
    if (p === '/api/v2/meal/') return { body: page([]) };
    if (p === '/api/v2/mealitem/' && init.method === 'POST' && foodFails) return { status: 500, body: {} };
    if (p === '/api/v2/mealitem/' && init.method === 'POST') return { status: 201, body: { id: next++, ...body } };
    if (p === '/api/v2/mealitem/' && url.searchParams.get('meal') === 'desayuno')
      return { body: page([{ id: 7, meal: 'desayuno', ingredient: 60, weight_unit: null, amount: '75', order: 1 }]) };
    if (p === '/api/v2/mealitem/') return { body: page([]) };
    if (p === '/api/v2/nutritiondiary/' && init.method === 'POST') return { status: 201, body: { id: `log-${next++}`, ...body } };
    if (p === '/api/v2/nutritiondiary/' && url.searchParams.get('plan') === 'asg1')
      return { body: page(ticked ? [{ id: 't1', plan: 'asg1', meal: 'desayuno', ingredient: 60, weight_unit: null, datetime: '', amount: '75' }] : []) };
    if (p === '/api/v2/nutritiondiary/') return { body: page([]) };
    if (p === '/api/v2/ingredientinfo/60/') return { body: avena };
    if (p === '/api/v2/ingredientinfo/') return { body: page([avena]) };
    if (init.method === 'DELETE') return { status: 204 };
    if (init.method === 'PATCH') return { body };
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
  down = false;
  libName = 'Definición';
  foodFails = false;
  renameFails = false;
  mealDeleteFails = false;
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

const posts = (calls: ReturnType<typeof wger>, path: string) => calls.filter((c) => c.method === 'POST' && c.url === path);

it('creates a library diet and opens it', async () => {
  const calls = wger({ coach: true });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas');
  await user.type(await screen.findByLabelText('Nueva dieta'), 'Volumen');
  await user.click(screen.getByRole('button', { name: 'Crear' }));
  await waitFor(() => expect(posts(calls, '/api/v2/nutritionplan/')).toHaveLength(1));
  expect(posts(calls, '/api/v2/nutritionplan/')[0].body).toEqual({ description: 'Volumen', only_logging: false });
  expect(await screen.findByRole('heading', { name: 'Editar dieta' })).toBeInTheDocument();
});

it('edits a library diet: adds a meal and a food to it', async () => {
  const calls = wger({ coach: true, library: true });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/lib1');
  const breakfast = await screen.findByRole('region', { name: 'Desayuno' });
  expect(await within(breakfast).findByText('Copos de avena')).toBeInTheDocument();
  expect(screen.getByTestId('diet-total')).toHaveTextContent('278 kcal');

  await user.type(screen.getByLabelText('Nueva comida'), 'Cena');
  await user.clear(screen.getByLabelText('Hora'));
  await user.type(screen.getByLabelText('Hora'), '21:00');
  await user.click(screen.getByRole('button', { name: '+ Añadir comida' }));
  await waitFor(() => expect(posts(calls, '/api/v2/meal/')).toHaveLength(1));
  expect(posts(calls, '/api/v2/meal/')[0].body).toEqual({ plan: 'lib1', name: 'Cena', time: '21:00' });

  await user.click(within(screen.getByRole('region', { name: 'Desayuno' })).getByRole('button', { name: '+ Añadir alimento' }));
  await user.type(await screen.findByLabelText('Buscar alimento'), 'avena');
  await user.click(await screen.findByRole('button', { name: /Copos de avena/ }));
  await user.click(screen.getByRole('button', { name: 'Añadir a Desayuno' }));
  await waitFor(() => expect(posts(calls, '/api/v2/mealitem/')).toHaveLength(1));
  expect(posts(calls, '/api/v2/mealitem/')[0].body).toMatchObject({ meal: 'desayuno', ingredient: 60, amount: 100, order: 2 });
});

it('shows the new name of a diet renamed elsewhere when it reloads, so a blur does not save the old one back', async () => {
  wger({ coach: true, library: true });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/lib1');
  await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveValue('Definición'));

  // Another device renames it; adding a meal here reloads the diet.
  libName = 'Definición verano';
  await user.type(screen.getByLabelText('Nueva comida'), 'Cena');
  await user.click(screen.getByRole('button', { name: '+ Añadir comida' }));
  await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveValue('Definición verano'));
});

it('keeps what was typed after a rename while the diet reloads with that rename', async () => {
  wger({ coach: true, library: true });
  // The reload that follows the rename waits until the test lets it through.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let hold = false;
  const inner = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const reload = new URL(input, 'http://gt.test').pathname === '/api/v2/nutritionplan/lib1/' && (init.method ?? 'GET') === 'GET';
    if (reload && hold) await held;
    return inner(input, init);
  });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/lib1');
  const field = await screen.findByLabelText('Nombre');
  await waitFor(() => expect(field).toHaveValue('Definición'));

  hold = true;
  await user.clear(field);
  await user.type(field, 'Volumen');
  await user.tab();
  await waitFor(() => expect(libName).toBe('Volumen'));
  await user.type(screen.getByLabelText('Nombre'), ' 2');
  release();
  await waitFor(() => expect(screen.getByTestId('diet-total')).toBeInTheDocument());
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getByLabelText('Nombre')).toHaveValue('Volumen 2');
});

it('hides the rename error once the saved name is back', async () => {
  wger({ coach: true, library: true });
  renameFails = true;
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/lib1');
  const field = await screen.findByLabelText('Nombre');
  await waitFor(() => expect(field).toHaveValue('Definición'));
  await user.type(field, ' X');
  await user.tab();
  expect(await screen.findByText('No se pudo cambiar el nombre.')).toBeInTheDocument();

  await user.clear(screen.getByLabelText('Nombre'));
  await user.type(screen.getByLabelText('Nombre'), 'Definición');
  await user.tab();
  expect(screen.queryByText('No se pudo cambiar el nombre.')).not.toBeInTheDocument();
});

it('puts the saved name back when the name is left empty, instead of a blank field', async () => {
  const calls = wger({ coach: true, library: true });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/lib1');
  const field = await screen.findByLabelText('Nombre');
  await waitFor(() => expect(field).toHaveValue('Definición'));
  await user.clear(field);
  await user.tab();
  expect(screen.getByLabelText('Nombre')).toHaveValue('Definición');
  expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
});

it('drops the error of a failed meal removal once a food is removed fine', async () => {
  wger({ coach: true, library: true });
  mealDeleteFails = true;
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/lib1');
  const breakfast = await screen.findByRole('region', { name: 'Desayuno' });
  await within(breakfast).findByText('Copos de avena');
  await user.click(within(breakfast).getByRole('button', { name: 'Borrar Desayuno' }));
  await user.click(within(breakfast).getByRole('button', { name: 'Borrar comida' }));
  expect(await within(breakfast).findByText('No se pudo cambiar la comida.')).toBeInTheDocument();

  await user.click(within(breakfast).getByRole('button', { name: 'Quitar Copos de avena de Desayuno' }));
  await waitFor(() => expect(within(breakfast).queryByText('No se pudo cambiar la comida.')).not.toBeInTheDocument());
});

it('does not show the error of a failed food on the next food picked', async () => {
  wger({ coach: true, library: true });
  foodFails = true;
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/lib1');
  await user.click(within(await screen.findByRole('region', { name: 'Desayuno' })).getByRole('button', { name: '+ Añadir alimento' }));
  await user.type(await screen.findByLabelText('Buscar alimento'), 'avena');
  await user.click(await screen.findByRole('button', { name: /Copos de avena/ }));
  await user.click(screen.getByRole('button', { name: 'Añadir a Desayuno' }));
  expect(await screen.findByText('No se pudo añadir el alimento.')).toBeInTheDocument();

  // Back to the list and the same food again: the form opens clean.
  await user.click(screen.getByRole('button', { name: '‹ Volver' }));
  await user.type(await screen.findByLabelText('Buscar alimento'), 'avena');
  await user.click(await screen.findByRole('button', { name: /Copos de avena/ }));
  expect(await screen.findByRole('button', { name: 'Añadir a Desayuno' })).toBeInTheDocument();
  expect(screen.queryByText('No se pudo añadir el alimento.')).not.toBeInTheDocument();
});

it("assigns a library diet to a client: copies it into the client's account with the dates", async () => {
  const calls = wger({ coach: true, library: true });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas');
  const card = await screen.findByRole('region', { name: 'Definición' });
  await user.click(within(card).getByRole('button', { name: 'Asignar a un cliente' }));
  const form = within(card).getByRole('form', { name: 'Asignar Definición' });
  await user.selectOptions(within(form).getByLabelText('Cliente'), '21');
  await user.clear(within(form).getByLabelText('Desde'));
  await user.type(within(form).getByLabelText('Desde'), '2026-12-01');
  await user.clear(within(form).getByLabelText('Hasta'));
  await user.type(within(form).getByLabelText('Hasta'), '2026-12-31');
  await user.click(within(form).getByRole('button', { name: 'Asignar' }));
  expect(await screen.findByRole('status')).toHaveTextContent('«Definición» asignada a Ana López: 1/12 – 31/12.');

  const plan = posts(calls, '/api/v2/nutritionplan/')[0];
  expect(plan.body).toEqual({ description: 'Definición', only_logging: false, start: '2026-12-01', end: '2026-12-31' });
  expect(plan.actAs).toBe('21');
  expect(posts(calls, '/api/v2/meal/')[0]).toMatchObject({ actAs: '21', body: { name: 'Desayuno', time: '08:00:00' } });
  expect(posts(calls, '/api/v2/mealitem/')[0]).toMatchObject({ actAs: '21', body: { ingredient: 60, amount: 75, order: 1 } });
  // The library itself is read from the trainer's own account.
  expect(calls.filter((c) => c.method === 'GET' && c.url.startsWith('/api/v2/meal/?plan=lib1')).every((c) => c.actAs === undefined)).toBe(true);
});

it("shows today's diet in the diary and ticks a meal into the day's totals", async () => {
  const calls = wger({ assigned: { start: addDays(today, -3), end: addDays(today, 3) } });
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const diet = await screen.findByRole('region', { name: 'Dieta Definición' });
  expect(await within(diet).findByText(/Copos de avena/)).toBeInTheDocument();
  expect(within(diet).getByText(/0\/1/)).toBeInTheDocument();
  await user.click(within(diet).getByRole('button', { name: 'Marcar Desayuno como hecha' }));
  await waitFor(() => expect(posts(calls, '/api/v2/nutritiondiary/')).toHaveLength(1));
  expect(posts(calls, '/api/v2/nutritiondiary/')[0].body).toMatchObject({ plan: 'asg1', meal: 'desayuno', ingredient: 60, amount: 75 });
});

it('counts ticked diet meals in the day and can untick them', async () => {
  const calls = wger({ assigned: { start: addDays(today, -3), end: addDays(today, 3) }, ticked: true });
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const diet = await screen.findByRole('region', { name: 'Dieta Definición' });
  await waitFor(() => expect(screen.getByTestId('day-kcal')).toHaveTextContent('278'));
  // The ticked foods also show in the diary section closest to the meal's time.
  const breakfast = screen.getByRole('region', { name: 'Desayuno' });
  expect(within(breakfast).getByText('✓ dieta')).toBeInTheDocument();
  expect(within(breakfast).getByText('278 kcal')).toBeInTheDocument();
  await user.click(within(diet).getByRole('button', { name: 'Desmarcar Desayuno' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/nutritiondiary/t1/')).toBe(true));
});

it('does not show a diet outside its dates, nor tick future days', async () => {
  wger({ assigned: { start: addDays(today, 1), end: addDays(today, 5) } });
  await login('cliente1', '123456');
  renderAt('/');
  await screen.findByRole('region', { name: 'Desayuno' });
  expect(screen.queryByRole('region', { name: 'Dieta Definición' })).not.toBeInTheDocument();
  logout();
  wger({ assigned: { start: addDays(today, 1), end: addDays(today, 5) } });
  await login('cliente1', '123456');
  renderAt(`/?day=${addDays(today, 2)}`);
  const diet = await screen.findAllByRole('region', { name: 'Dieta Definición' });
  expect(within(diet[diet.length - 1]).queryByRole('button', { name: /Marcar/ })).not.toBeInTheDocument();
});

it('lists the assigned diets in Alimentos and removes one after a second tap', async () => {
  const calls = wger({ assigned: { start: '2026-12-01', end: '2026-12-31' } });
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  const list = await screen.findByRole('region', { name: 'Dietas asignadas' });
  const row = within(list).getByRole('row', { name: /Definición/ });
  expect(within(row).getByText('1/12 – 31/12')).toBeInTheDocument();
  expect(within(row).getByText('Todos')).toBeInTheDocument();
  await user.click(within(list).getByRole('button', { name: 'Quitar la dieta Definición' }));
  await user.click(within(list).getByRole('button', { name: 'Quitar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/nutritionplan/asg1/')).toBe(true));
});

it('keeps the weekdays of an assigned diet in its description', () => {
  expect(joinDescription('Volumen 1 – Entreno', [5, 1, 3])).toBe('Volumen 1 – Entreno {dias:1,3,5}');
  expect(joinDescription('Volumen', [1, 2, 3, 4, 5, 6, 7])).toBe('Volumen');
  expect(joinDescription('Volumen', null)).toBe('Volumen');
  expect(splitDescription('Volumen 1 – Entreno {dias:1,3,5}')).toEqual({ name: 'Volumen 1 – Entreno', weekdays: [1, 3, 5] });
  expect(splitDescription('Volumen')).toEqual({ name: 'Volumen', weekdays: null });
  expect(weekdaysText([1, 3, 5])).toBe('L, X, V');
  expect(isoWeekday('2026-11-30')).toBe(1);
  expect(isoWeekday('2026-12-06')).toBe(7);
});

it('assigns a diet on some weekdays only, and warns when the client already has a diet those days', async () => {
  const calls = wger({ coach: true, library: true, assigned: { start: '2026-12-01', end: '2026-12-31', description: 'Descanso {dias:2,4,6,7}' } });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas');
  const card = await screen.findByRole('region', { name: 'Definición' });
  await user.click(within(card).getByRole('button', { name: 'Asignar a un cliente' }));
  const form = within(card).getByRole('form', { name: 'Asignar Definición' });
  await user.selectOptions(within(form).getByLabelText('Cliente'), '21');
  await user.clear(within(form).getByLabelText('Desde'));
  await user.type(within(form).getByLabelText('Desde'), '2026-11-30');
  await user.clear(within(form).getByLabelText('Hasta'));
  await user.type(within(form).getByLabelText('Hasta'), '2026-12-27');
  // Every day at first: clashes with the rest diet.
  expect(await within(form).findByRole('note')).toHaveTextContent('«Descanso»');
  for (const d of ['martes', 'jueves', 'sábado', 'domingo']) await user.click(within(form).getByLabelText(d));
  expect(within(form).queryByRole('note')).not.toBeInTheDocument();
  expect(within(form).getByText(/Se aplicará 12 días/)).toBeInTheDocument();
  await user.click(within(form).getByRole('button', { name: 'Asignar' }));
  expect(await screen.findByRole('status')).toHaveTextContent('«Definición» asignada a Ana López: 30/11 – 27/12 (L, X, V).');
  expect(posts(calls, '/api/v2/nutritionplan/')[0].body).toEqual({
    description: 'Definición {dias:1,3,5}',
    only_logging: false,
    start: '2026-11-30',
    end: '2026-12-27',
  });
});

it('shows an assigned diet in the diary only on its weekdays', async () => {
  const wd = isoWeekday(today);
  const other = (wd % 7) + 1;
  wger({ assigned: { start: addDays(today, -7), end: addDays(today, 7), description: `Definición {dias:${other}}` } });
  await login('cliente1', '123456');
  renderAt('/');
  await screen.findByRole('region', { name: 'Desayuno' });
  await waitFor(() => expect(screen.getAllByRole('region', { name: 'Desayuno' }).length).toBeGreaterThan(0));
  expect(screen.queryByRole('region', { name: 'Dieta Definición' })).not.toBeInTheDocument();
  logout();
  wger({ assigned: { start: addDays(today, -7), end: addDays(today, 7), description: `Definición {dias:${other}}` } });
  await login('cliente1', '123456');
  renderAt(`/?day=${addDays(today, 1)}`);
  expect((await screen.findAllByRole('region', { name: 'Dieta Definición' })).length).toBeGreaterThan(0);
});

it('lists the weekdays of an assigned diet in Alimentos', async () => {
  wger({ assigned: { start: '2026-12-01', end: '2026-12-31', description: 'Definición {dias:1,3,5}' } });
  await login('cliente1', '123456');
  renderAt('/alimentos');
  const list = await screen.findByRole('region', { name: 'Dietas asignadas' });
  expect(within(list).getByText('Definición')).toBeInTheDocument();
  const row = within(list).getByRole('row', { name: /Definición/ });
  expect(within(row).getByText('1/12 – 31/12')).toBeInTheDocument();
  expect(within(row).getByText('L, X, V')).toBeInTheDocument();
  expect(within(row).getByRole('cell', { name: '1' })).toBeInTheDocument();
});

it('ticks a diet meal without signal and sends it when the signal is back', async () => {
  const calls = wger({ assigned: { start: addDays(today, -3), end: addDays(today, 3) } });
  await login('cliente1', '123456');
  const user = userEvent.setup();
  // Seen once with signal.
  const first = renderAt('/');
  await within(await screen.findByRole('region', { name: 'Dieta Definición' })).findByText(/Copos de avena/);
  first.unmount();

  down = true;
  renderAt('/');
  const diet = await screen.findByRole('region', { name: 'Dieta Definición' });
  await user.click(await within(diet).findByRole('button', { name: 'Marcar Desayuno como hecha' }));
  await waitFor(() => expect(screen.getByTestId('day-kcal')).toHaveTextContent('278'));
  expect(screen.getByText(/Sin señal/)).toHaveTextContent('1 comida pendiente de enviar');
  expect(outbox()).toHaveLength(1);
  // Tried once, with no answer.
  const tried = posts(calls, '/api/v2/nutritiondiary/');
  expect(tried).toHaveLength(1);

  down = false;
  await flushOutbox();
  const sent = posts(calls, '/api/v2/nutritiondiary/');
  expect(sent).toHaveLength(2);
  expect(sent[1].body).toMatchObject({ plan: 'asg1', meal: 'desayuno', ingredient: 60, amount: 75 });
  // The same id both times, so the server can never store it twice.
  expect((sent[1].body as { id: string }).id).toBe((tried[0].body as { id: string }).id);
  expect(outbox()).toEqual([]);
});
