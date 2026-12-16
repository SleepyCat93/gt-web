import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { MEAL_NAMES } from '../api/nutrition';
import { dayString } from '../lib/date';
import { fakeFetch, page } from './fakeWger';

const PLAN = '7c1d6a3e-0000-4000-8000-000000000007';
const mealId = (i: number) => `00000000-0000-4000-8000-00000000000${i + 1}`;
const meals = MEAL_NAMES.map((name, i) => ({ id: mealId(i), plan: PLAN, name, time: null }));
const tortilla = {
  id: 50,
  name: 'Tortilla de patatas',
  brand: 'Mercadona',
  code: '8480000107206',
  energy: 200,
  protein: '6',
  carbohydrates: '15',
  fat: '12',
  weight_units: [],
};

const SAVED = 'saved-plan';
const avena = { id: 'sm1', plan: SAVED, name: 'Avena con leche', time: null };

/** Status the fake wger answers to POST /api/v2/ingredient/ (405 = feature off). */
let ingredientPostStatus = 201;
/** Saving a diary meal as a saved meal fails on the server. */
let savedMealFails = false;

/** The user's own food list on the fake server. */
type Food = { id: number; ingredient: number; origin: string; added: string; added_by_name?: string; ingredient_info: Record<string, unknown> };
let myFoods: Food[] = [];
/** Clients assigned to the signed-in trainer on the fake server; empty for non-trainers. */
let myClientRows: Record<string, unknown>[] = [];
/** Who has each food from the trainer (food id → user ids). */
let shares: Record<number, number[]> = {};
/** Other people's saved meals the signed-in user can see on the fake server. */
let sharedMealRows: Record<string, unknown>[] = [];
let mealShares: Record<string, number[]> = {};
const food = (id: number, origin: string, info: Record<string, unknown>): Food => ({
  id,
  ingredient: id + 100,
  origin,
  added: '2026-12-01T10:00:00Z',
  ingredient_info: { id: id + 100, brand: null, code: null, energy: 100, protein: '1', carbohydrates: '1', fat: '1', weight_units: [], ...info },
});

function wger(log: unknown[] = [], goals: Record<string, number> = {}) {
  return fakeFetch((url, init) => {
    if (url.pathname === '/api/v2/language/') return { body: page([{ id: 4, short_name: 'es' }]) };
    if (url.pathname === '/api/v2/userprofile/' && !init.method)
      return { body: { username: 'cliente1', email: 'cliente1@example.com', birthdate: null, height: null, gender: null, time_zone: '' } };
    if (url.pathname === '/api/v2/shared-meal/') return { body: sharedMealRows };
    const mealShare = url.pathname.match(/^\/api\/v2\/meal-share\/([^/]+)\/$/);
    if (mealShare && init.method === 'POST') {
      mealShares[mealShare[1]] = JSON.parse(String(init.body)).clients;
      return { body: { clients: mealShares[mealShare[1]] } };
    }
    if (mealShare) return { body: { clients: mealShares[mealShare[1]] ?? [] } };
    if (url.pathname === '/api/v2/trainer-client/') return myClientRows.length ? { body: page(myClientRows) } : { status: 403 };
    const share = url.pathname.match(/^\/api\/v2\/my-food\/(\d+)\/share\/$/);
    if (share && init.method === 'POST') {
      shares[Number(share[1])] = JSON.parse(String(init.body)).clients;
      return { body: { clients: shares[Number(share[1])], already: [] } };
    }
    if (share) return { body: { clients: shares[Number(share[1])] ?? [], already: Number(share[1]) === 1 ? [23] : [] } };
    if (url.pathname === '/api/v2/my-food/' && init.method === 'POST') return { status: 201, body: { id: 900, ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/my-food/') {
      const term = (url.searchParams.get('search') ?? '').toLowerCase();
      const origin = url.searchParams.get('origin');
      const shared = url.searchParams.get('shared');
      const rows = myFoods.filter(
        (f) =>
          (!origin || f.origin === origin) &&
          (shared === null || (shared === 'true') === Boolean(f.added_by_name)) &&
          String(f.ingredient_info.name).toLowerCase().includes(term),
      );
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 20);
      return { body: { count: rows.length, next: null, results: rows.slice(offset, offset + limit) } };
    }
    if (url.pathname === '/api/v2/ingredient/' && init.method === 'POST')
      return ingredientPostStatus === 201
        ? { status: 201, body: { id: 77, weight_units: [], ...JSON.parse(String(init.body)) } }
        : { status: ingredientPostStatus, body: { detail: 'Method "POST" not allowed.' } };
    if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (url.pathname === '/api/v2/nutritionplan/')
      return {
        body: page([
          { id: PLAN, description: 'Diario GT', only_logging: true, ...goals },
          { id: SAVED, description: 'Comidas guardadas GT', only_logging: false },
        ]),
      };
    if (url.pathname === '/api/v2/meal/' && init.method === 'POST' && savedMealFails) return { status: 500, body: {} };
    if (url.pathname === '/api/v2/meal/' && init.method === 'POST') return { status: 201, body: { id: 'sm-new', ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/meal/' && url.searchParams.get('plan') === SAVED) return { body: page([avena]) };
    if (url.pathname === '/api/v2/meal/') return { body: page(meals) };
    if (url.pathname === '/api/v2/mealitem/' && init.method === 'POST') return { status: 201, body: { id: 99, ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/mealitem/')
      return { body: page([{ id: 1, meal: 'sm1', ingredient: 50, weight_unit: null, amount: '120' }, { id: 2, meal: 'sm1', ingredient: 50, weight_unit: null, amount: '30' }]) };
    if (url.pathname === '/api/v2/nutritiondiary/' && init.method === 'POST') return { status: 201, body: { id: 'new', ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/nutritiondiary/') return { body: page(log) };
    if (init.method === 'DELETE') return { status: 204 };
    if (url.pathname === '/api/v2/ingredientinfo/50/') return { body: tortilla };
    if (url.pathname === '/api/v2/weightentry/' && init.method === 'POST') return { status: 201, body: { id: 'w2', ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/weightentry/') return { body: page([{ id: 'w1', date: '2026-11-28T08:00:00+01:00', weight: '72.40' }]) };
    if (url.pathname === '/api/v2/measurement-category/' && init.method === 'POST') return { status: 201, body: { id: 'c-new', parent: null, ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/measurement-category/')
      return {
        body: page([
          { id: 'c-w', name: 'Peso', unit: 'kg', metric_type: 'body_weight', parent: null },
          { id: 'c-waist', name: 'Cintura', unit: 'cm', metric_type: 'custom', parent: null },
          { id: 'c-steps', name: 'Pasos', unit: '', metric_type: 'steps', parent: null },
        ]),
      };
    if (url.pathname === '/api/v2/measurement/' && init.method === 'POST') return { status: 201, body: { id: 'm2', ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/measurement/') return { body: page([{ id: 'm1', category: 'c-waist', date: '2026-11-20T08:00:00+01:00', value: '84.0' }]) };
    if (url.pathname === '/api/v2/ingredientinfo/' && url.searchParams.get('code') === '8480000107206') return { body: page([tortilla]) };
    if (url.pathname === '/api/v2/ingredientinfo/' && url.searchParams.get('code') === '5555555555555') return { status: 503 };
    if (url.pathname === '/api/v2/ingredientinfo/' && url.searchParams.get('code')) return { body: page([]) };
    if (url.pathname === '/api/v2/ingredientinfo/') return { body: page([tortilla]) };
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
  ingredientPostStatus = 201;
  savedMealFails = false;
  myFoods = [];
  myClientRows = [];
  shares = {};
  sharedMealRows = [];
  mealShares = {};
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it('sends signed-out visitors to the login page, with the source link', () => {
  wger();
  renderAt('/');
  expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Código fuente' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^https:\/\/github\.com\/SleepyCat93\/gt-web(\/tree\/[0-9a-f]{7,40})?$/),
  );
});

it('shows today with the four meals and sums what was logged', async () => {
  wger([{ id: 'a', plan: PLAN, meal: mealId(0), ingredient: 50, weight_unit: null, datetime: '', amount: '150' }]);
  await login('cliente1', '123456');
  renderAt('/');
  for (const name of MEAL_NAMES) expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByTestId('day-kcal')).toHaveTextContent('300'));
  // The food shows under its meal, not just in the day total.
  const breakfast = screen.getByRole('region', { name: 'Desayuno' });
  expect(within(breakfast).getByText('Tortilla de patatas')).toBeInTheDocument();
  expect(within(breakfast).getByText('300 kcal')).toBeInTheDocument();
});

it('removes a food and can undo it', async () => {
  const calls = wger([{ id: 'a', plan: PLAN, meal: mealId(0), ingredient: 50, weight_unit: null, datetime: '2026-11-29T08:10:00+01:00', amount: '150' }]);
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  await user.click(await screen.findByRole('button', { name: 'Quitar Tortilla de patatas' }));
  await user.click(await screen.findByRole('button', { name: 'Deshacer' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')).toBe(true));
  expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/nutritiondiary/a/')).toBe(true);
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')!.body).toMatchObject({
    meal: mealId(0),
    ingredient: 50,
    amount: 150,
    datetime: '2026-11-29T08:10:00+01:00',
  });
});

it('tells the user when the browser cannot scan with the camera', async () => {
  wger();
  await login('cliente1', '123456');
  renderAt(`/add/${dayString()}/${mealId(0)}`);
  expect(await screen.findByText(/no puede escanear con la cámara/)).toBeInTheDocument();
});

it('finds a food by barcode and logs it in the chosen meal', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  const today = dayString();
  renderAt(`/add/${today}/${mealId(0)}`);
  await screen.findByRole('heading', { name: 'Añadir a Desayuno' });
  await user.type(screen.getByLabelText('Código de barras'), '8480000107206');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByRole('heading', { name: 'Tortilla de patatas' })).toBeInTheDocument();
  expect(screen.getByTestId('preview-kcal')).toHaveTextContent('200 kcal');
  await user.click(screen.getByRole('button', { name: 'Añadir a Desayuno' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')).toBe(true));
  const post = calls.find((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')!;
  expect(post.body).toMatchObject({ plan: PLAN, meal: mealId(0), ingredient: 50, amount: 100, weight_unit: null });
  // What you eat goes to your own food list too.
  await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/my-food/')?.body).toEqual({ ingredient: 50, origin: 'logged' }));
});

it('says so when a barcode is unknown', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/${mealId(1)}`);
  await screen.findByRole('heading', { name: 'Añadir a Comida' });
  await user.type(screen.getByLabelText('Código de barras'), '0000');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos el código 0000 en nuestros alimentos ni en las bases de datos públicas');
});

it('offers to retry when the barcode lookup fails', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/${mealId(1)}`);
  await screen.findByRole('heading', { name: 'Añadir a Comida' });
  await user.type(screen.getByLabelText('Código de barras'), ' 5555555555555 ');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo buscar el código 5555555555555');
  const lookups = () => calls.filter((c) => c.url.includes('code=5555555555555')).length;
  const before = lookups();
  await user.click(screen.getByRole('button', { name: 'Reintentar' }));
  await waitFor(() => expect(lookups()).toBeGreaterThan(before));
});

it('shows brand and kcal in search results', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/${mealId(0)}`);
  await user.type(await screen.findByLabelText('Buscar alimento'), 'tortilla');
  expect(await screen.findByText('Mercadona · 200 kcal/100 g')).toBeInTheDocument();
});

it('shows the kcal left against the goal and marks logged days in the calendar', async () => {
  const today = dayString();
  wger([{ id: 'a', plan: PLAN, meal: mealId(0), ingredient: 50, weight_unit: null, datetime: new Date().toISOString(), amount: '150' }], {
    goal_energy: 2000,
    goal_protein: 120,
  });
  await login('cliente1', '123456');
  renderAt('/');
  await waitFor(() => expect(screen.getByTestId('kcal-left')).toHaveTextContent('Quedan 1700 kcal'));
  expect(screen.getByText('9 / 120 g')).toBeInTheDocument();
  // Without a goal, the bar shows the share of kcal instead.
  expect(screen.getByText(/^18 g · \d+ %$/)).toBeInTheDocument();
  expect(await screen.findByTestId(`logged-${today}`)).toBeInTheDocument();
  // The calendar comes after the meals.
  const calendar = screen.getByRole('region', { name: 'Calendario' });
  const dinner = screen.getByRole('region', { name: 'Cena' });
  expect(dinner.compareDocumentPosition(calendar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("saves a diary meal as a saved meal with its foods", async () => {
  const calls = wger([{ id: 'a', plan: PLAN, meal: mealId(0), ingredient: 50, weight_unit: null, datetime: '', amount: '150' }]);
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const breakfast = await screen.findByRole('region', { name: 'Desayuno' });
  await user.click(await within(breakfast).findByRole('button', { name: 'Guardar como comida' }));
  const nameBox = within(breakfast).getByLabelText('Nombre de la comida');
  await user.clear(nameBox);
  await user.type(nameBox, 'Mi tortilla');
  await user.click(within(breakfast).getByRole('button', { name: 'Guardar' }));
  expect(await within(breakfast).findByRole('status')).toHaveTextContent('Guardada como «Mi tortilla»');
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/meal/')!.body).toEqual({ plan: SAVED, name: 'Mi tortilla' });
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/mealitem/')!.body).toEqual({
    meal: 'sm-new',
    ingredient: 50,
    amount: 150,
    weight_unit: null,
    order: 1,
  });
});

it('opens the «save as a meal» form clean after a failed save was cancelled', async () => {
  wger([{ id: 'a', plan: PLAN, meal: mealId(0), ingredient: 50, weight_unit: null, datetime: '', amount: '150' }]);
  savedMealFails = true;
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const breakfast = await screen.findByRole('region', { name: 'Desayuno' });
  await user.click(await within(breakfast).findByRole('button', { name: 'Guardar como comida' }));
  await user.click(within(breakfast).getByRole('button', { name: 'Guardar' }));
  expect(await within(breakfast).findByText('No se pudo guardar la comida. Inténtalo otra vez.')).toBeInTheDocument();

  await user.click(within(breakfast).getByRole('button', { name: 'Cancelar' }));
  await user.click(within(breakfast).getByRole('button', { name: 'Guardar como comida' }));
  expect(within(breakfast).getByLabelText('Nombre de la comida')).toBeInTheDocument();
  expect(within(breakfast).queryByText('No se pudo guardar la comida. Inténtalo otra vez.')).not.toBeInTheDocument();
});

it('cannot save the same meal twice by cancelling while it is being saved and opening the form again', async () => {
  wger([{ id: 'a', plan: PLAN, meal: mealId(0), ingredient: 50, weight_unit: null, datetime: '', amount: '150' }]);
  // The server takes its time with the saved meal.
  const inner = globalThis.fetch;
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) =>
    new URL(input, 'http://gt.test').pathname === '/api/v2/meal/' && init.method === 'POST' ? new Promise(() => undefined) : inner(input, init),
  );
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const breakfast = await screen.findByRole('region', { name: 'Desayuno' });
  await user.click(await within(breakfast).findByRole('button', { name: 'Guardar como comida' }));
  await user.click(within(breakfast).getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(within(breakfast).getByRole('button', { name: 'Guardar' })).toBeDisabled());

  await user.click(within(breakfast).getByRole('button', { name: 'Cancelar' }));
  await user.click(within(breakfast).getByRole('button', { name: 'Guardar como comida' }));
  expect(within(breakfast).getByRole('button', { name: 'Guardar' })).toBeDisabled();
});

it('says so when a save cancelled while it was running fails', async () => {
  wger([{ id: 'a', plan: PLAN, meal: mealId(0), ingredient: 50, weight_unit: null, datetime: '', amount: '150' }]);
  // The server takes its time, then refuses the saved meal.
  let refuse: () => void = () => undefined;
  const inner = globalThis.fetch;
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) =>
    new URL(input, 'http://gt.test').pathname === '/api/v2/meal/' && init.method === 'POST'
      ? new Promise<Response>((resolve) => (refuse = () => resolve(new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } }))))
      : inner(input, init),
  );
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const breakfast = await screen.findByRole('region', { name: 'Desayuno' });
  await user.click(await within(breakfast).findByRole('button', { name: 'Guardar como comida' }));
  await user.click(within(breakfast).getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(within(breakfast).getByRole('button', { name: 'Guardar' })).toBeDisabled());

  await user.click(within(breakfast).getByRole('button', { name: 'Cancelar' }));
  refuse();
  expect(await within(breakfast).findByText('No se pudo guardar la comida. Inténtalo otra vez.')).toBeInTheDocument();
});

it('adds a saved meal to the diary in one tap', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/${mealId(2)}`);
  await user.click(await screen.findByRole('tab', { name: 'Comidas guardadas' }));
  await user.click(await screen.findByRole('button', { name: 'Añadir Avena con leche' }));
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')).toHaveLength(2));
  const posts = calls.filter((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/').map((c) => c.body);
  expect(posts).toMatchObject([
    { meal: mealId(2), ingredient: 50, amount: 120 },
    { meal: mealId(2), ingredient: 50, amount: 30 },
  ]);
});

it('builds a new saved meal from scratch', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/comidas');
  await user.click(await screen.findByRole('button', { name: '+ Nueva comida' }));
  await user.type(screen.getByLabelText('Nombre'), 'Cena ligera');
  await user.click(screen.getByRole('button', { name: '+ Añadir alimento' }));
  await user.type(await screen.findByLabelText('Buscar alimento'), 'tortilla');
  await user.click(await screen.findByRole('button', { name: /Tortilla de patatas/ }));
  await user.clear(screen.getByLabelText('Cantidad'));
  await user.type(screen.getByLabelText('Cantidad'), '80');
  await user.click(screen.getByRole('button', { name: 'Añadir a la comida' }));
  expect(await screen.findByText('Total: 160 kcal')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Guardar comida' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/mealitem/')).toBe(true));
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/meal/')!.body).toEqual({ plan: SAVED, name: 'Cena ligera' });
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/mealitem/')!.body).toMatchObject({ ingredient: 50, amount: 80 });
});

it('deletes a saved meal only after a second tap', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/comidas');
  await user.click(await screen.findByRole('button', { name: 'Borrar Avena con leche' }));
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Borrar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/meal/sm1/')).toBe(true));
});

it('shows every section in the navigation', async () => {
  wger();
  await login('cliente1', '123456');
  renderAt('/');
  const nav = await screen.findByRole('navigation', { name: 'Secciones' });
  for (const name of ['Diario', 'Check-In', 'Alimentos', 'Ejercicios', 'Informes', 'Medicación', 'Analíticas', 'Ajustes'])
    expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
});

it('slides the menu in from ☰, names who is signed in and closes on navigation', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const open = await screen.findByRole('button', { name: 'Abrir menú' });
  expect(open).toHaveAttribute('aria-expanded', 'false');
  await user.click(open);
  expect(open).toHaveAttribute('aria-expanded', 'true');
  const drawer = screen.getByRole('complementary', { name: 'Menú' });
  expect(drawer).toHaveClass('open');
  expect(await within(drawer).findByText('cliente1')).toBeInTheDocument();
  await user.click(within(drawer).getByRole('link', { name: 'Ajustes' }));
  expect(await screen.findByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument();
  expect(drawer).not.toHaveClass('open');
  expect(screen.getByText('Ajustes', { selector: '.appbar-title' })).toBeInTheDocument();
});

it('closes the menu with ✕ and with Escape', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  await user.click(await screen.findByRole('button', { name: 'Abrir menú' }));
  const drawer = screen.getByRole('complementary', { name: 'Menú' });
  await user.click(within(drawer).getByRole('button', { name: 'Cerrar menú' }));
  expect(drawer).not.toHaveClass('open');
  await user.click(screen.getByRole('button', { name: 'Abrir menú' }));
  await user.keyboard('{Escape}');
  expect(drawer).not.toHaveClass('open');
  expect(screen.getByRole('button', { name: 'Abrir menú' })).toHaveFocus();
});

it('deletes a weight after a second tap', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/checkin');
  await user.click(await screen.findByRole('button', { name: /Borrar el peso del 28 nov/ }));
  await user.click(screen.getByRole('button', { name: 'Borrar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/weightentry/w1/')).toBe(true));
});

it('saves the weight and a measurement in one check-in', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/checkin');
  expect(await screen.findByPlaceholderText(/^Último: 72,4 · 28 nov/)).toBeInTheDocument();
  // Weight has its own field; device metrics (steps) are not in the form.
  expect(screen.queryByLabelText(/Pasos \(/)).not.toBeInTheDocument();
  const waist = await screen.findByLabelText('Cintura (cm)');
  expect(waist).toHaveAttribute('placeholder', expect.stringContaining('Último: 84'));
  await user.type(screen.getByLabelText('Peso (kg)'), '72,1');
  await user.type(waist, '83');
  await user.click(screen.getByRole('button', { name: 'Guardar check-in' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Guardado el check-in');
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/weightentry/')!.body).toMatchObject({ weight: 72.1 });
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/measurement/')!.body).toMatchObject({ category: 'c-waist', value: 83 });
});

it('adds a new kind of measurement', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/checkin');
  await user.click(await screen.findByRole('button', { name: /Añadir una medida/ }));
  await user.type(screen.getByLabelText('Nueva medida'), 'Cadera');
  await user.click(screen.getByRole('button', { name: 'Añadir' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/measurement-category/')?.body).toEqual({
      name: 'Cadera',
      unit: 'cm',
      metric_type: 'custom',
    }),
  );
});

it('creates an unknown barcode as a new food and logs it', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/${mealId(0)}`);
  await screen.findByRole('heading', { name: 'Añadir a Desayuno' });
  await user.type(screen.getByLabelText('Código de barras'), '8400000000017');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  await user.click(await screen.findByRole('button', { name: '+ Crear alimento con este código' }));
  const form = screen.getByRole('form', { name: 'Nuevo alimento' });
  expect(within(form).getByLabelText('Código de barras')).toHaveValue('8400000000017');
  await user.type(within(form).getByLabelText('Nombre'), 'Pan integral');
  await user.type(within(form).getByLabelText('Calorías (kcal)'), '250');
  await user.type(within(form).getByLabelText('Proteínas (g)'), '9,5');
  await user.type(within(form).getByLabelText('Hidratos (g)'), '41');
  await user.type(within(form).getByLabelText('Grasas (g)'), '3');
  await user.click(within(form).getByRole('button', { name: 'Guardar alimento' }));
  // Straight to the amount, then into the meal.
  await user.click(await screen.findByRole('button', { name: 'Añadir a Desayuno' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')).toBe(true));
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/ingredient/')!.body).toEqual({
    name: 'Pan integral',
    code: '8400000000017',
    language: 4,
    energy: 250,
    protein: 9.5,
    carbohydrates: 41,
    fat: 3,
  });
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')!.body).toMatchObject({ ingredient: 77, amount: 100 });
});

it('checks a new food before sending it', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  await user.click(await screen.findByRole('button', { name: '+ Nuevo alimento' }));
  const form = screen.getByRole('form', { name: 'Nuevo alimento' });
  await user.type(within(form).getByLabelText('Nombre'), 'Aceite');
  await user.type(within(form).getByLabelText('Calorías (kcal)'), '900');
  await user.type(within(form).getByLabelText('Proteínas (g)'), '0');
  await user.type(within(form).getByLabelText('Hidratos (g)'), '0');
  await user.type(within(form).getByLabelText('Grasas (g)'), '100');
  await user.type(within(form).getByLabelText('de ellas saturadas (g)'), '120');
  await user.click(within(form).getByRole('button', { name: 'Guardar alimento' }));
  expect(within(form).getByRole('alert')).toHaveTextContent('de ellas saturadas (g): no puede pasar de 100 g.');
  expect(calls.some((c) => c.url === '/api/v2/ingredient/')).toBe(false);
  await user.clear(within(form).getByLabelText('de ellas saturadas (g)'));
  await user.type(within(form).getByLabelText('de ellas saturadas (g)'), '14');
  await user.click(within(form).getByRole('button', { name: 'Guardar alimento' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Guardado «Aceite»');
});

it('scans a food into the library from Alimentos, without logging it', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  await user.type(await screen.findByLabelText('Código de barras'), '8480000107206');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByRole('status')).toHaveTextContent('«Tortilla de patatas» (Mercadona) ya está en la biblioteca: 200 kcal/100 g');
  // Nothing is logged: the food only goes to the user's own list.
  await waitFor(() =>
    expect(calls.filter((c) => c.method === 'POST' && !c.url.startsWith('/allauth/')).map((c) => [c.url, c.body])).toEqual([
      ['/api/v2/my-food/', { ingredient: 50, origin: 'scanned' }],
    ]),
  );

  // Unknown: create it with the code already in place.
  await user.clear(screen.getByLabelText('Código de barras'));
  await user.type(screen.getByLabelText('Código de barras'), '8400000000017');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos el código 8400000000017');
  // The note of the previous product goes away with a new lookup.
  expect(screen.queryByText(/ya está en la biblioteca/)).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '+ Crear alimento con este código' }));
  const form = screen.getByRole('form', { name: 'Nuevo alimento' });
  expect(within(form).getByLabelText('Código de barras')).toHaveValue('8400000000017');
});

it('says so when the server does not allow new foods', async () => {
  wger();
  ingredientPostStatus = 405;
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  await user.click(await screen.findByRole('button', { name: '+ Nuevo alimento' }));
  const form = screen.getByRole('form', { name: 'Nuevo alimento' });
  await user.type(within(form).getByLabelText('Nombre'), 'Queso fresco');
  for (const [label, v] of [['Calorías (kcal)', '98'], ['Proteínas (g)', '11'], ['Hidratos (g)', '3'], ['Grasas (g)', '4']])
    await user.type(within(form).getByLabelText(label), v);
  await user.click(within(form).getByRole('button', { name: 'Guardar alimento' }));
  expect(await within(form).findByRole('alert')).toHaveTextContent('no tiene activado crear alimentos');
});

it('says so when the food search fails and can retry', async () => {
  let fail = true;
  wger();
  const base = (fetch as unknown as { getMockImplementation: () => (i: string, init?: RequestInit) => Promise<Response> }).getMockImplementation();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (fail && input.includes('name__search')) return new Response('{}', { status: 504 });
      return base(input, init);
    }),
  );
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/${mealId(0)}`);
  await user.type(await screen.findByLabelText('Buscar alimento'), 'clara');
  expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent('La búsqueda falló');
  fail = false;
  await user.click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('Mercadona · 200 kcal/100 g')).toBeInTheDocument();
});

it('lists my own foods with their values per 100 g, filters them and pages through them', async () => {
  myFoods = [
    food(1, 'created', { name: 'Queso fresco', brand: 'Burgos', energy: 98, protein: '11', carbohydrates: '3', carbohydrates_sugar: '3', fat: '4', fat_saturated: '2.5', fiber: null, sodium: '0.4' }),
    food(2, 'scanned', { name: 'Tortilla de patatas', brand: 'Mercadona', thumbnails: { small: 'http://img/s.jpg', medium: 'http://img/m.jpg' } }),
    ...Array.from({ length: 10 }, (_, i) => food(10 + i, 'logged', { name: `Fruta ${i + 1}` })),
  ];
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  const list = await screen.findByRole('region', { name: 'Mis alimentos' });
  const queso = await within(list).findByRole('row', { name: /Queso fresco/ });
  expect(within(queso).getByText('Burgos')).toBeInTheDocument();
  expect(within(queso).getByText('Creado')).toBeInTheDocument();
  // kcal, proteínas, hidratos, azúcares, grasas, saturadas, fibra, sal (sodio × 2,5)
  expect(within(queso).getAllByRole('cell').slice(1, 9).map((c) => c.textContent)).toEqual(['98', '11', '3', '3', '4', '2,5', '—', '1']);
  expect(within(list).getByText('1–10 de 12')).toBeInTheDocument();

  await user.click(within(list).getByRole('button', { name: 'Página siguiente' }));
  expect(await within(list).findByText('11–12 de 12')).toBeInTheDocument();
  expect(calls.some((c) => c.url.startsWith('/api/v2/my-food/') && c.url.includes('offset=10'))).toBe(true);

  await user.selectOptions(within(list).getByLabelText('Mostrar'), 'scanned');
  expect(await within(list).findByText('1–1 de 1')).toBeInTheDocument();
  expect(within(list).getByRole('row', { name: /Tortilla de patatas/ }).querySelector('img')).toHaveAttribute('src', 'http://img/s.jpg');

  await user.selectOptions(within(list).getByLabelText('Mostrar'), '');
  await user.type(within(list).getByLabelText('Buscar en mis alimentos'), 'zzz');
  expect(await within(list).findByText('Ningún alimento coincide con la búsqueda.')).toBeInTheDocument();
});

it('takes a food off my list from its menu', async () => {
  myFoods = [food(1, 'logged', { name: 'Plátano' })];
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  await user.click(await screen.findByRole('button', { name: 'Opciones de Plátano' }));
  await user.click(screen.getByRole('menuitem', { name: 'Quitar de mis alimentos' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/my-food/1/')).toBe(true));
});

it('says how my list fills up while it is empty', async () => {
  wger();
  await login('cliente1', '123456');
  renderAt('/alimentos');
  expect(await screen.findByText(/Los que crees, escanees o apuntes en el Diario aparecerán en esta lista/)).toBeInTheDocument();
});

it('adds the foods I create and the ones I log to my list', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  await user.click(await screen.findByRole('button', { name: '+ Nuevo alimento' }));
  const form = screen.getByRole('form', { name: 'Nuevo alimento' });
  await user.type(within(form).getByLabelText('Nombre'), 'Queso fresco');
  for (const [label, v] of [['Calorías (kcal)', '98'], ['Proteínas (g)', '11'], ['Hidratos (g)', '3'], ['Grasas (g)', '4']])
    await user.type(within(form).getByLabelText(label), v);
  await user.click(within(form).getByRole('button', { name: 'Guardar alimento' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/my-food/')?.body).toEqual({ ingredient: 77, origin: 'created' }));
});

it('labels the foods that came from a client and filters them', async () => {
  myFoods = [food(1, 'logged', { name: 'Plátano' }), { ...food(2, 'scanned', { name: 'Kéfir' }), added_by_name: 'Ana López' }];
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  const list = await screen.findByRole('region', { name: 'Mis alimentos' });
  const kefir = await within(list).findByRole('row', { name: /Kéfir/ });
  expect(within(kefir).getByText('Añadido por Ana López')).toBeInTheDocument();
  await user.selectOptions(within(list).getByLabelText('Mostrar'), 'shared');
  expect(await within(list).findByText('1–1 de 1')).toBeInTheDocument();
  expect(within(list).queryByText('Plátano')).not.toBeInTheDocument();
  expect(calls.some((c) => c.url.startsWith('/api/v2/my-food/') && c.url.includes('shared=true'))).toBe(true);
});

it('lets a trainer choose which clients get a food', async () => {
  myFoods = [food(1, 'created', { name: 'Tortitas de avena' })];
  myClientRows = [
    { id: 1, trainer: 9, client: 21, client_username: 'ana', client_first_name: 'Ana', client_last_name: 'López' },
    { id: 2, trainer: 9, client: 22, client_username: 'luis2', client_first_name: '', client_last_name: '' },
    { id: 3, trainer: 9, client: 23, client_username: 'eva', client_first_name: 'Eva', client_last_name: '' },
  ];
  shares = { 1: [22] };
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  await user.click(await screen.findByRole('button', { name: 'Opciones de Tortitas de avena' }));
  await user.click(screen.getByRole('menuitem', { name: 'Compartir con clientes…' }));
  const form = screen.getByRole('form', { name: 'Compartir Tortitas de avena' });
  // Starts with who already has it
  expect(await within(form).findByLabelText('luis2')).toBeChecked();
  expect(within(form).getByLabelText('Ana López')).not.toBeChecked();
  // Eva has it on her own: nothing to choose there
  expect(within(form).getByLabelText(/Eva/)).toBeDisabled();
  expect(within(form).getByText('(ya lo tiene en su lista)')).toBeInTheDocument();
  await user.click(within(form).getByLabelText('Todos mis clientes'));
  expect(within(form).getByLabelText('Ana López')).toBeChecked();
  await user.click(within(form).getByLabelText('luis2'));
  await user.click(within(form).getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/my-food/1/share/')?.body).toEqual({ clients: [21] }));
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Compartir Tortitas de avena' })).not.toBeInTheDocument());
});

it('does not offer sharing to someone without clients', async () => {
  myFoods = [food(1, 'created', { name: 'Tortitas de avena' })];
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  await user.click(await screen.findByRole('button', { name: 'Opciones de Tortitas de avena' }));
  expect(screen.queryByRole('menuitem', { name: 'Compartir con clientes…' })).not.toBeInTheDocument();
});

const anaMeal = {
  id: 'ana-1',
  name: 'Tostadas de Ana',
  owner: 21,
  owner_name: 'Ana López',
  items: [{ id: 7, ingredient: 50, weight_unit: null, amount: '100' }],
};

it("shows a client's saved meals to their trainer and copies one into the trainer's own", async () => {
  sharedMealRows = [anaMeal];
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  const meals = await screen.findByRole('region', { name: 'Comidas guardadas' });
  const row = await within(meals).findByRole('row', { name: /Tostadas de Ana/ });
  expect(within(row).getByText('Añadido por Ana López')).toBeInTheDocument();
  // Read only: no delete
  expect(within(row).queryByRole('button', { name: 'Borrar Tostadas de Ana' })).not.toBeInTheDocument();
  await user.click(within(row).getByRole('button', { name: 'Guardar Tostadas de Ana en mis comidas' }));
  expect(await within(meals).findByRole('status')).toHaveTextContent('«Tostadas de Ana» guardada en tus comidas.');
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/meal/')!.body).toEqual({ plan: SAVED, name: 'Tostadas de Ana' });
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/mealitem/')!.body).toMatchObject({ ingredient: 50, amount: 100 });
});

it('lets a trainer share a saved meal with the clients they choose', async () => {
  myClientRows = [{ id: 1, trainer: 9, client: 21, client_username: 'ana', client_first_name: 'Ana', client_last_name: 'López' }];
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/alimentos');
  await user.click(await screen.findByRole('button', { name: 'Compartir Avena con leche' }));
  const form = screen.getByRole('form', { name: 'Compartir Avena con leche' });
  await user.click(await within(form).findByLabelText('Ana López'));
  await user.click(within(form).getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/meal-share/sm1/')?.body).toEqual({ clients: [21] }));
});

it('does not offer to share saved meals without clients', async () => {
  wger();
  await login('cliente1', '123456');
  renderAt('/alimentos');
  expect(await screen.findByRole('button', { name: 'Borrar Avena con leche' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Compartir Avena con leche' })).not.toBeInTheDocument();
});

it('logs a saved meal the trainer shared', async () => {
  sharedMealRows = [{ ...anaMeal, id: 'coach-1', name: 'Batido del coach', owner: 9, owner_name: 'coach' }];
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/${mealId(0)}`);
  await user.click(await screen.findByRole('tab', { name: 'Comidas guardadas' }));
  expect(await screen.findByText(/Añadido por coach/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /Añadir Batido del coach/ }));
  await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')?.body).toMatchObject({ ingredient: 50, amount: 100 }));
});

it("asks for the diary day from the phone's own midnight, not the server's date", async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const today = dayString();
  renderAt('/');
  await screen.findByRole('region', { name: 'Desayuno' });
  const dayCall = calls.find((c) => c.url.startsWith('/api/v2/nutritiondiary/?plan=') && c.url.includes('datetime__gte'))!;
  const q = new URL(dayCall.url, 'http://x').searchParams;
  const [y, m, d] = today.split('-').map(Number);
  expect(q.get('datetime__gte')).toBe(new Date(y, m - 1, d).toISOString());
  expect(q.get('datetime__lt')).toBe(new Date(y, m - 1, d + 1).toISOString());
  // wger answers __date in the profile's zone: a snack at 21:00 in Caracas fell on the next day in Madrid.
  expect(calls.some((c) => c.url.includes('datetime__date='))).toBe(false);
});

it('says on the diary that the food was added', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/${mealId(2)}`);
  await screen.findByRole('heading', { name: 'Añadir a Merienda' });
  await user.type(screen.getByLabelText('Código de barras'), '8480000107206');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  await screen.findByRole('heading', { name: 'Tortilla de patatas' });
  await user.click(screen.getByRole('button', { name: 'Añadir a Merienda' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Tortilla de patatas añadido a Merienda');
  // …and goes away by itself.
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument(), { timeout: 6000 });
}, 15000);

it('says so when the food could not be saved, instead of going back as if it was', async () => {
  wger();
  const ok = fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) =>
      String(input).includes('/api/v2/nutritiondiary/') && init.method === 'POST'
        ? new Response(JSON.stringify({ meal: ['No válido'] }), { status: 400, headers: { 'Content-Type': 'application/json' } })
        : ok(input, init),
    ),
  );
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/${mealId(2)}`);
  await screen.findByRole('heading', { name: 'Añadir a Merienda' });
  await user.type(screen.getByLabelText('Código de barras'), '8480000107206');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  await screen.findByRole('heading', { name: 'Tortilla de patatas' });
  await user.click(screen.getByRole('button', { name: 'Añadir a Merienda' }));
  expect(await screen.findByText(/No se pudo guardar/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Tortilla de patatas' })).toBeInTheDocument();
});
