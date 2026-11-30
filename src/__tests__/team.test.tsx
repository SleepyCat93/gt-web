import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { listMyClients } from '../api/coach';
import { fakeFetch, page } from './fakeWger';

const members = [
  { id: 2, username: 'coach', first_name: 'Carla', last_name: 'Coach', is_active: true, is_trainer: true, can_be_client: false },
  { id: 3, username: 'cliente1', first_name: 'Ana', last_name: 'López', is_active: true, is_trainer: false, can_be_client: true },
  { id: 4, username: 'cliente2', first_name: '', last_name: '', is_active: true, is_trainer: false, can_be_client: true },
  { id: 1, username: 'admin', first_name: '', last_name: '', is_active: true, is_trainer: false, can_be_client: false },
];
const row = (id: number, trainer: number, client: number) => {
  const t = members.find((m) => m.id === trainer)!;
  const c = members.find((m) => m.id === client)!;
  return { id, trainer, trainer_username: t.username, client, client_username: c.username, client_first_name: c.first_name, client_last_name: c.last_name };
};

function wger({ me = 'admin', manager = true, rows = [row(10, 2, 3)] } = {}) {
  let next = 100;
  return fakeFetch((url, init) => {
    const p = url.pathname;
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/userprofile/') return { body: { username: me } };
    if (p === '/api/v2/gym-member/') return manager ? { body: page(members) } : { status: 403 };
    if (p === '/api/v2/trainer-client/' && init.method === 'POST') return { status: 201, body: row(next++, body.trainer, body.client) };
    if (p === '/api/v2/trainer-client/') return { body: page(rows) };
    if (init.method === 'DELETE') return { status: 204 };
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

it('lets a manager assign and remove clients of a trainer', async () => {
  const calls = wger();
  await login('admin', 'x');
  const user = userEvent.setup();
  renderAt('/equipo');
  const card = await screen.findByRole('region', { name: 'Clientes de Carla Coach' });
  expect(await within(card).findByText('Ana López')).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Sin entrenador' })).toHaveTextContent('cliente2');
  // Trainers and the admin are not offered as clients.
  const select = within(card).getByLabelText('Añadir cliente');
  expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Elige…', 'cliente2']);

  await user.selectOptions(select, '4');
  await user.click(within(card).getByRole('button', { name: 'Añadir' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v2/trainer-client/')).toBe(true));
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/trainer-client/')!.body).toEqual({ trainer: 2, client: 4 });

  await user.click(within(card).getByRole('button', { name: 'Quitar Ana López de Carla Coach' }));
  await user.click(within(card).getByRole('button', { name: 'Quitar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/trainer-client/10/')).toBe(true));
});

it('shows «Equipo» only to managers, and «Clientes» only to trainers', async () => {
  wger();
  await login('admin', 'x');
  renderAt('/');
  const nav = await screen.findByRole('navigation', { name: 'Secciones' });
  expect(await within(nav).findByRole('link', { name: 'Equipo' })).toBeInTheDocument();
  // The admin sees every assignment but trains nobody.
  expect(await listMyClients()).toBeNull();
});

it("keeps a manager-trainer's own clients only", async () => {
  wger({ me: 'coach', rows: [row(10, 2, 3), { ...row(11, 2, 4), trainer: 9, trainer_username: 'otro' }] });
  await login('coach', 'x');
  expect((await listMyClients())!.map((c) => c.client_username)).toEqual(['cliente1']);
});

it('tells a non-manager the page is not for them', async () => {
  wger({ manager: false, me: 'cliente1', rows: [] });
  await login('cliente1', 'x');
  renderAt('/equipo');
  expect(await screen.findByText(/Solo los gestores del gimnasio/)).toBeInTheDocument();
});
