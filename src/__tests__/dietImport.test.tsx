import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { fakeFetch, page } from './fakeWger';
import { docxLines } from '../lib/docxText';

vi.mock('../lib/docxText', () => ({
  docxLines: vi.fn(async () => [
    'PLAN NUTRICIONAL',
    'COMIDA 1:',
    '200gr de pollo + 10 ml aove',
    '1 plátano',
    '1 cap de berberina',
    '2 huevos',
    'COMIDA 2:',
    '100gr de mango',
  ]),
}));

const pollo = { id: 1, name: 'Pechuga de pollo', brand: null, code: null, energy: 110, protein: '23', carbohydrates: '0', fat: '1', weight_units: [] };
const aceite = { id: 2, name: 'Aceite de oliva virgen extra', brand: null, code: null, energy: 900, protein: '0', carbohydrates: '0', fat: '100', weight_units: [] };
const platano = { id: 3, name: 'Plátano', brand: null, code: null, energy: 90, protein: '1', carbohydrates: '20', fat: '0', weight_units: [{ id: 9, name: 'unidad', gram: 120 }] };
const banana = { id: 4, name: 'Plátano de Canarias', brand: null, code: null, energy: 95, protein: '1', carbohydrates: '21', fat: '0', weight_units: [] };
const huevo = { id: 5, name: 'Huevo de gallina', brand: null, code: null, energy: 143, protein: '13', carbohydrates: '1', fat: '10', weight_units: [] };
const ALL = [pollo, aceite, platano, banana, huevo];

/** A wger with the trainer's plans; `learned` adds the hidden plan of what the importer learned. */
function wger(learned = false, first?: Parameters<typeof fakeFetch>[0]) {
  let next = 100;
  return fakeFetch((url, init) => {
    const forced = first?.(url, init);
    if (forced) return forced;
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/trainer-client/') return { body: page([]) };
    if (p === '/api/v2/nutritionplan/' && init.method === 'POST') return { status: 201, body: { id: `plan-${next++}`, start: null, end: null, ...body } };
    if (p === '/api/v2/nutritionplan/')
      return { body: page(learned ? [{ id: 'eq', description: 'Equivalencias GT', only_logging: false, start: null, end: null }] : []) };
    if (p === '/api/v2/meal/' && init.method === 'POST') return { status: 201, body: { id: `meal-${next++}`, ...body } };
    if (p === '/api/v2/meal/' && url.searchParams.get('plan') === 'eq')
      return { body: page([{ id: 'eq1', plan: 'eq', name: 'platano', time: '00:00' }]) };
    if (p === '/api/v2/meal/') return { body: page([]) };
    if (p === '/api/v2/mealitem/' && init.method === 'POST') return { status: 201, body: { id: next++, ...body } };
    if (p === '/api/v2/mealitem/' && url.searchParams.get('meal') === 'eq1')
      return { body: page([{ id: 5, meal: 'eq1', ingredient: 4, weight_unit: null, amount: '150', order: 2 }]) };
    if (p === '/api/v2/mealitem/') return { body: page([]) };
    const one = p.match(/^\/api\/v2\/ingredientinfo\/(\d+)\/$/);
    if (one) return { body: ALL.find((i) => i.id === Number(one[1])) };
    if (p === '/api/v2/ingredientinfo/') {
      const q = (url.searchParams.get('name__search') ?? '').toLowerCase();
      if (q.startsWith('aceite')) return { body: page([aceite]) };
      if (q.startsWith('pollo')) return { body: page([pollo]) };
      if (q.startsWith('huevo')) return { body: page([huevo]) };
      if (q.startsWith('platano') || q.startsWith('plátano')) return { body: page([platano, banana]) };
      return { body: page([]) };
    }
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

const posts = (calls: ReturnType<typeof wger>, path: string) => calls.filter((c) => c.method === 'POST' && c.url === path);
const file = () => new File(['x'], 'PLAN NUTRICIONAL Volumen 1.docx');

it('imports a diet from a Word document after the trainer checks it, and learns their choices', async () => {
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas');
  await user.click(await screen.findByRole('link', { name: /Importar de un documento/ }));
  await user.upload(await screen.findByLabelText('Elegir documento'), file());

  expect(await screen.findByText(/He encontrado 1 dieta/)).toBeInTheDocument();
  expect(screen.getByLabelText('Nombre en tu biblioteca')).toHaveValue('Volumen 1');
  const meal1 = screen.getByRole('group', { name: 'Comida 1' });
  expect(within(meal1).getByText('Pechuga de pollo')).toBeInTheDocument();
  expect(within(meal1).getByText('Aceite de oliva virgen extra')).toBeInTheDocument();
  expect(within(meal1).getByText('No se importa: 1 cap de berberina')).toBeInTheDocument();
  // "1 plátano": the suggestion's own unit gives the grams of one.
  expect(within(screen.getByRole('listitem', { name: 'Comida 1: 1 plátano' })).getByLabelText('Gramos por unidad')).toHaveValue('120');
  // "2 huevos": the food has no unit of its own, so the usual weight of an egg, flagged to check.
  const eggs = screen.getByRole('listitem', { name: 'Comida 1: 2 huevos' });
  expect(within(eggs).getByLabelText('Gramos por unidad')).toHaveValue('55');
  expect(within(eggs).getByText('peso habitual: compruébalo')).toBeInTheDocument();
  expect(within(eggs).getByText(/110 g/)).toBeInTheDocument();
  // Nothing matched "mango": saving waits for the trainer.
  expect(screen.getByText(/Falta 1 alimento/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Guardar dieta' })).toBeDisabled();
  expect(posts(calls, '/api/v2/nutritionplan/')).toHaveLength(0);

  // The trainer swaps the plátano for another one, sets its weight, and leaves the mango out.
  const row = screen.getByRole('listitem', { name: 'Comida 1: 1 plátano' });
  await user.click(within(row).getByRole('button', { name: 'Cambiar' }));
  await user.click(await within(row).findByRole('button', { name: /Plátano de Canarias/ }));
  await user.clear(within(row).getByLabelText('Gramos por unidad'));
  await user.type(within(row).getByLabelText('Gramos por unidad'), '150');
  const mango = screen.getByRole('listitem', { name: 'Comida 2: 100gr de mango' });
  await user.click(within(mango).getByLabelText('Incluir'));
  await user.click(screen.getByRole('button', { name: 'Guardar dieta' }));

  await screen.findByText('Dieta importada: «Volumen 1».');
  const plans = posts(calls, '/api/v2/nutritionplan/').map((c) => c.body);
  expect(plans).toEqual([
    { description: 'Volumen 1', only_logging: false },
    { description: 'Equivalencias GT', only_logging: false },
  ]);
  const items = posts(calls, '/api/v2/mealitem/').map((c) => c.body);
  expect(items.slice(0, 4)).toEqual([
    { meal: expect.any(String), ingredient: 1, amount: 200, weight_unit: null, order: 1 },
    { meal: expect.any(String), ingredient: 2, amount: 10, weight_unit: null, order: 2 },
    { meal: expect.any(String), ingredient: 4, amount: 150, weight_unit: null, order: 3 },
    { meal: expect.any(String), ingredient: 5, amount: 110, weight_unit: null, order: 4 },
  ]);
  // Comida 2 had no food left: it is not created.
  expect(posts(calls, '/api/v2/meal/').map((c) => (c.body as { name: string }).name)).toEqual(['Comida 1', 'pollo', 'aove', 'platano', 'huevos']);
  // What was learned: the plátano with its 150 g and the egg with 55 g; the others with no weight per piece.
  expect(items.slice(4)).toEqual([
    { meal: expect.any(String), ingredient: 1, amount: 100, weight_unit: null, order: 1 },
    { meal: expect.any(String), ingredient: 2, amount: 100, weight_unit: null, order: 1 },
    { meal: expect.any(String), ingredient: 4, amount: 150, weight_unit: null, order: 2 },
    { meal: expect.any(String), ingredient: 5, amount: 55, weight_unit: null, order: 2 },
  ]);
});

it('a new document starts a fresh import: a name saved by an earlier failed attempt is saved again', async () => {
  // First document: two diets. The first one is saved, the second one fails.
  vi.mocked(docxLines).mockResolvedValueOnce(['DÍAS DE ENTRENO', 'COMIDA 1:', '200gr de pollo', 'DÍAS DE NO ENTRENO', 'COMIDA 1:', '2 huevos']);
  // Second document: only the diet the first attempt already saved, same name.
  vi.mocked(docxLines).mockResolvedValueOnce(['DÍAS DE ENTRENO', 'COMIDA 1:', '200gr de pollo']);
  let failed = false;
  const calls = wger(false, (url, init) => {
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (url.pathname === '/api/v2/nutritionplan/' && init.method === 'POST' && body.description === 'Volumen 1 – No entreno' && !failed) {
      failed = true;
      return { status: 500, body: {} };
    }
    return undefined;
  });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/importar');

  await user.upload(await screen.findByLabelText('Elegir documento'), file());
  await user.click(await screen.findByRole('button', { name: 'Guardar 2 dietas' }));
  expect(await screen.findByText('No se pudo guardar. Inténtalo otra vez.')).toBeInTheDocument();

  await user.upload(screen.getByLabelText('Elegir documento'), file());
  await user.click(await screen.findByRole('button', { name: 'Guardar dieta' }));
  await screen.findByText('Dieta importada: «Volumen 1 – Entreno».');
  const entreno = posts(calls, '/api/v2/nutritionplan/').filter((c) => (c.body as { description: string }).description === 'Volumen 1 – Entreno');
  expect(entreno).toHaveLength(2);
});

it('a retry saves the second of two diets with the same name when only the first got through', async () => {
  vi.mocked(docxLines).mockResolvedValueOnce(['DÍAS DE ENTRENO', 'COMIDA 1:', '200gr de pollo', 'DÍAS DE ENTRENO', 'COMIDA 1:', '2 huevos']);
  let plans = 0;
  const calls = wger(false, (url, init) =>
    url.pathname === '/api/v2/nutritionplan/' && init.method === 'POST' && ++plans === 2 ? { status: 500, body: {} } : undefined,
  );
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/importar');
  await user.upload(await screen.findByLabelText('Elegir documento'), file());
  await user.click(await screen.findByRole('button', { name: 'Guardar 2 dietas' }));
  expect(await screen.findByText('No se pudo guardar. Inténtalo otra vez.')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Guardar 2 dietas' }));
  await screen.findByText(/2 dietas importadas/);
  const saved = posts(calls, '/api/v2/nutritionplan/').filter((c) => (c.body as { description: string }).description === 'Volumen 1 – Entreno');
  // The first diet once, the second one twice (failed, then saved).
  expect(saved).toHaveLength(3);
});

it('a diet whose foods fail to save is taken away, so the retry does not leave half a copy behind', async () => {
  let items = 0;
  const calls = wger(false, (url, init) =>
    url.pathname === '/api/v2/mealitem/' && init.method === 'POST' && ++items === 1 ? { status: 500, body: {} } : undefined,
  );
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/importar');
  await user.upload(await screen.findByLabelText('Elegir documento'), file());
  const mango = await screen.findByRole('listitem', { name: 'Comida 2: 100gr de mango' });
  await user.click(within(mango).getByLabelText('Incluir'));
  await user.click(screen.getByRole('button', { name: 'Guardar dieta' }));
  expect(await screen.findByText('No se pudo guardar. Inténtalo otra vez.')).toBeInTheDocument();
  const halfDone = calls.filter((c) => c.method === 'DELETE' && /^\/api\/v2\/nutritionplan\/plan-\d+\/$/.test(c.url));
  expect(halfDone).toHaveLength(1);

  await user.click(screen.getByRole('button', { name: 'Guardar dieta' }));
  await screen.findByText('Dieta importada: «Volumen 1».');
});

it('uses what it learned before', async () => {
  wger(true);
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/dietas/importar');
  await user.upload(await screen.findByLabelText('Elegir documento'), file());
  const row = await screen.findByRole('listitem', { name: 'Comida 1: 1 plátano' });
  expect(within(row).getByText('Plátano de Canarias')).toBeInTheDocument();
  expect(within(row).getByText('✓ ya lo conoces')).toBeInTheDocument();
  expect(within(row).getByLabelText('Gramos por unidad')).toHaveValue('150');
});
