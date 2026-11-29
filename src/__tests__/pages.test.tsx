import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { MEAL_NAMES } from '../api/nutrition';
import { dayString } from '../lib/date';
import { fakeFetch, page } from './fakeWger';

const meals = MEAL_NAMES.map((name, i) => ({ id: i + 1, plan: 7, order: i + 1, name }));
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

function wger(log: unknown[] = []) {
  return fakeFetch((url, init) => {
    if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (url.pathname === '/api/v2/nutritionplan/') return { body: page([{ id: 7, description: 'Diario GT', only_logging: true }]) };
    if (url.pathname === '/api/v2/meal/') return { body: page(meals) };
    if (url.pathname === '/api/v2/nutritiondiary/' && init.method === 'POST') return { status: 201, body: { id: 'new', ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/nutritiondiary/') return { body: page(log) };
    if (url.pathname === '/api/v2/ingredientinfo/50/') return { body: tortilla };
    if (url.pathname === '/api/v2/ingredientinfo/' && url.searchParams.get('code') === '8480000107206') return { body: page([tortilla]) };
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
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it('sends signed-out visitors to the login page, with the source link', () => {
  wger();
  renderAt('/');
  expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Código fuente' })).toHaveAttribute('href', 'https://github.com/SleepyCat93/gt-web');
});

it('shows today with the four meals and sums what was logged', async () => {
  wger([{ id: 'a', plan: 7, meal: 1, ingredient: 50, weight_unit: null, datetime: '', amount: '150' }]);
  await login('cliente1', '123456');
  renderAt('/');
  for (const name of MEAL_NAMES) expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByTestId('day-kcal')).toHaveTextContent('300'));
  expect(screen.getByText('Tortilla de patatas')).toBeInTheDocument();
});

it('finds a food by barcode and logs it in the chosen meal', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  const today = dayString();
  renderAt(`/add/${today}/1`);
  await screen.findByRole('heading', { name: 'Añadir a Desayuno' });
  await user.type(screen.getByLabelText('Código de barras'), '8480000107206');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByRole('heading', { name: 'Tortilla de patatas' })).toBeInTheDocument();
  expect(screen.getByTestId('preview-kcal')).toHaveTextContent('200 kcal');
  await user.click(screen.getByRole('button', { name: 'Añadir a Desayuno' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')).toBe(true));
  const post = calls.find((c) => c.method === 'POST' && c.url === '/api/v2/nutritiondiary/')!;
  expect(post.body).toMatchObject({ plan: 7, meal: 1, ingredient: 50, amount: 100, weight_unit: null });
});

it('says so when a barcode is unknown', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/2`);
  await screen.findByRole('heading', { name: 'Añadir a Comida' });
  await user.type(screen.getByLabelText('Código de barras'), '0000');
  await user.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos el código 0000');
});

it('shows brand and kcal in search results', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt(`/add/${dayString()}/1`);
  await user.type(await screen.findByLabelText('Buscar alimento'), 'tortilla');
  expect(await screen.findByText('Mercadona · 200 kcal/100 g')).toBeInTheDocument();
});
