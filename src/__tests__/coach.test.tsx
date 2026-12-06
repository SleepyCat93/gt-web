import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { getActingAs } from '../api/acting';
import { fakeFetch, page } from './fakeWger';

const clients = [
  { id: 1, client: 21, client_username: 'cliente1', client_first_name: 'Ana', client_last_name: 'López' },
  { id: 2, client: 22, client_username: 'cliente2', client_first_name: '', client_last_name: '' },
];

function wger(isCoach: boolean) {
  return fakeFetch((url) => {
    if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (url.pathname === '/api/v2/trainer-client/') return isCoach ? { body: page(clients) } : { status: 403, body: { detail: 'no' } };
    if (url.pathname === '/api/v2/weightentry/') return { body: page([{ id: 'w1', date: '2026-11-28T08:00:00+01:00', weight: '72.40' }]) };
    if (url.pathname === '/api/v2/measurement-category/') return { body: page([]) };
    if (url.pathname === '/api/v2/measurement/') return { body: page([]) };
    if (url.pathname === '/api/v2/nutritionplan/') return { body: page([]) };
    return { body: page([]) };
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

it('shows «Clientes» only to trainers', async () => {
  wger(false);
  await login('cliente1', '123456');
  renderAt('/clientes');
  expect(await screen.findByText('Esta sección es para entrenadores.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Clientes' })).not.toBeInTheDocument();
});

it('lets a trainer work as a client and come back', async () => {
  const calls = wger(true);
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/clientes');
  expect((await screen.findAllByRole('link', { name: 'Clientes' })).length).toBeGreaterThan(0);
  const row = (await screen.findByText('Ana López')).closest('li')!;
  await user.click(within(row).getByRole('button', { name: /^Trabajar como/ }));

  expect(await screen.findByRole('status')).toHaveTextContent('Trabajando como Ana López');
  expect(getActingAs()).toEqual({ id: 21, name: 'Ana López' });
  await waitFor(() => expect(calls.some((c) => c.url.startsWith('/api/v2/nutritionplan/'))).toBe(true));
  // The client's data is asked for as the client; the trainer's list never is.
  expect(calls.filter((c) => c.url.startsWith('/api/v2/nutritionplan/')).every((c) => c.actAs === '21')).toBe(true);
  expect(calls.filter((c) => c.url.startsWith('/api/v2/trainer-client/')).every((c) => c.actAs === undefined)).toBe(true);

  await user.click(screen.getByRole('button', { name: 'Volver a mi cuenta' }));
  expect(await screen.findByText('Ana López')).toBeInTheDocument();
  expect(screen.queryByText(/Trabajando como/)).not.toBeInTheDocument();
  expect(getActingAs()).toBeNull();
});

it('hides the weight form while working as a client', async () => {
  wger(true);
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/clientes');
  await user.click(within((await screen.findByText('cliente2')).closest('li')!).getByRole('button', { name: /^Trabajar como/ }));
  await user.click((await screen.findAllByRole('link', { name: 'Check-In' }))[0]);
  expect(await screen.findByText('El peso solo lo puede registrar cliente2.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Peso (kg)')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Borrar el peso/ })).not.toBeInTheDocument();
});

it('forgets the client on logout', async () => {
  wger(true);
  await login('coach', '123456');
  const { setActingAs } = await import('../api/acting');
  setActingAs({ id: 21, name: 'Ana' });
  logout();
  expect(getActingAs()).toBeNull();
});

it('lets a trainer create a client, assigned to them, up to the limit', async () => {
  let created = 9;
  const assigned = [...clients];
  const calls = fakeFetch((url, init) => {
    const method = init.method ?? 'GET';
    if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (url.pathname === '/api/v2/trainer-client/') return { body: page(assigned) };
    if (url.pathname === '/api/v2/trainer-new-client/' && method === 'POST') {
      const body = JSON.parse(String(init.body));
      if (body.username === 'cliente1') return { status: 400, body: { username: ['This username is already taken.'] } };
      created += 1;
      assigned.push({ id: 3, client: 23, client_username: body.username, client_first_name: body.first_name, client_last_name: '' });
      return {
        status: 201,
        body: { id: 23, username: body.username, first_name: body.first_name, last_name: '', password: 'Secreta123', quota: { limit: 10, created, left: 10 - created } },
      };
    }
    if (url.pathname === '/api/v2/trainer-new-client/') return { body: { limit: 10, created, left: 10 - created } };
    return { body: page([]) };
  });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/clientes');

  const card = await screen.findByRole('region', { name: 'Nuevo cliente' });
  expect(await within(card).findByText('9 de 10 creados')).toBeInTheDocument();
  await user.click(within(card).getByRole('button', { name: '+ Crear cliente' }));
  const form = within(card).getByRole('form', { name: 'Crear cliente' });
  await user.type(within(form).getByLabelText('Usuario'), 'cliente1');
  await user.click(within(form).getByRole('button', { name: 'Crear cuenta' }));
  expect(await within(form).findByText('Ese usuario ya existe.')).toBeInTheDocument();

  await user.clear(within(form).getByLabelText('Usuario'));
  await user.type(within(form).getByLabelText('Usuario'), 'marta');
  await user.type(within(form).getByLabelText('Nombre'), 'Marta');
  await user.click(within(form).getByRole('button', { name: 'Crear cuenta' }));

  expect(await within(card).findByText('Secreta123')).toBeInTheDocument();
  expect(within(card).getByText('10 de 10 creados')).toBeInTheDocument();
  expect(within(card).getByText(/Has llegado al máximo de 10 clientes/)).toBeInTheDocument();
  expect(within(card).queryByRole('button', { name: '+ Crear cliente' })).not.toBeInTheDocument();
  // The new client is in the list at once.
  expect(await screen.findByText('Marta')).toBeInTheDocument();
  expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/v2/trainer-new-client/').at(-1)!.body).toEqual({
    username: 'marta',
    first_name: 'Marta',
    last_name: '',
    email: '',
  });
});
