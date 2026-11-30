import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { hasSession, login, logout } from '../api/auth';
import { MEAL_NAMES } from '../api/nutrition';
import { fakeFetch, page } from './fakeWger';

const profile = { username: 'cliente1', email: 'c1@example.test', birthdate: null, height: null, gender: null, time_zone: 'Europe/Madrid' };

function wger({ accepted = null as string | null, deleteStatus = 204, consented = true } = {}) {
  let acceptedVersion = accepted;
  return fakeFetch((url, init) => {
    const p = url.pathname;
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/consent/' && init.method === 'POST') {
      acceptedVersion = body.version;
      return { status: 201, body: { required_version: '2026-12', accepted_version: body.version, accepted: '2026-12-01T10:00:00Z' } };
    }
    if (p === '/api/v2/consent/') return { body: { required_version: '2026-12', accepted_version: acceptedVersion, accepted: null } };
    if (p === '/api/v2/account-delete/')
      return deleteStatus === 204 ? { status: 204 } : { status: 400, body: { password: ['Wrong password'] } };
    if (p === '/api/v2/trainer-client/')
      return {
        body: page([
          { id: 1, trainer: 2, trainer_username: 'cliente1', client: 3, client_username: 'cliente2', client_first_name: '', client_last_name: '', client_consented: consented },
        ]),
      };
    if (p === '/api/v2/userprofile/') return { body: profile };
    if (p === '/api/v2/client-goal/') return { body: { steps_per_day: null, cardio_minutes_week: null, use_macros: null } };
    if (p === '/api/v2/nutritionplan/') return { body: page([{ id: 'diary', description: 'Diario GT', only_logging: true, goal_energy: null }]) };
    if (p === '/api/v2/meal/') return { body: page(MEAL_NAMES.map((name, i) => ({ id: `m${i}`, plan: 'diary', name, time: null }))) };
    if (p === '/api/v2/nutritiondiary/') return { body: page([]) };
    if (p === '/api/v2/weightentry/') return { body: page([{ id: 'w1', date: '2026-11-30', weight: '80.0' }]) };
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

it('asks for the explicit consent before anything else, with every box ticked', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const form = await screen.findByRole('form', { name: 'Consentimiento' });
  expect(screen.queryByRole('region', { name: 'Desayuno' })).not.toBeInTheDocument();
  const accept = within(form).getByRole('button', { name: 'Aceptar y continuar' });
  expect(accept).toBeDisabled();
  await user.click(within(form).getByLabelText('Tengo 18 años o más.'));
  await user.click(within(form).getByLabelText(/doy mi consentimiento explícito/));
  expect(accept).toBeDisabled();
  await user.click(within(form).getByLabelText(/Acepto las condiciones de uso/));
  await user.click(accept);
  expect(await screen.findByRole('region', { name: 'Desayuno' })).toBeInTheDocument();
  expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/consent/')!.body).toEqual({ version: '2026-12' });
});

it('lets a user who already accepted straight in, and Salir signs out', async () => {
  wger({ accepted: '2026-12' });
  await login('cliente1', '123456');
  renderAt('/');
  expect(await screen.findByRole('region', { name: 'Desayuno' })).toBeInTheDocument();
});

it('signs out from the consent screen', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/');
  await user.click(await screen.findByRole('button', { name: 'Salir' }));
  expect(hasSession()).toBe(false);
  expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
});

it('shows the legal texts without signing in', async () => {
  wger();
  renderAt('/privacidad');
  expect(screen.getByRole('heading', { name: 'Política de privacidad' })).toBeInTheDocument();
  expect(screen.getByText(/artículo 9.2.a del RGPD/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Condiciones' })).toHaveAttribute('href', '/condiciones');
});

it('downloads the data and deletes the account with the password', async () => {
  const calls = wger({ accepted: '2026-12' });
  const created: Blob[] = [];
  URL.createObjectURL = (b: Blob) => {
    created.push(b);
    return 'blob:x';
  };
  URL.revokeObjectURL = () => {};
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ajustes');
  const card = await screen.findByRole('region', { name: 'Tus datos' });
  await user.click(within(card).getByRole('button', { name: 'Descargar mis datos' }));
  expect(await within(card).findByRole('status')).toHaveTextContent('Descargado');
  const text = await new Promise<string>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.readAsText(created[0]);
  });
  const data = JSON.parse(text);
  expect(data.pesos).toEqual([{ id: 'w1', date: '2026-11-30', weight: '80.0' }]);
  expect(data.perfil.username).toBe('cliente1');

  await user.click(within(card).getByRole('button', { name: 'Borrar mi cuenta' }));
  const confirm = within(card).getByRole('form', { name: 'Borrar mi cuenta' });
  await user.type(within(confirm).getByLabelText('Contraseña'), 'secreta1');
  await user.click(within(confirm).getByRole('button', { name: 'Borrar definitivamente' }));
  expect(await screen.findByText('Tu cuenta y tus datos se han borrado.')).toBeInTheDocument();
  expect(calls.find((c) => c.url === '/api/v2/account-delete/')!.body).toEqual({ password: 'secreta1' });
  expect(hasSession()).toBe(false);
});

it('keeps the account on a wrong password', async () => {
  wger({ accepted: '2026-12', deleteStatus: 400 });
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ajustes');
  const card = await screen.findByRole('region', { name: 'Tus datos' });
  await user.click(within(card).getByRole('button', { name: 'Borrar mi cuenta' }));
  await user.type(within(card).getByLabelText('Contraseña'), 'mala');
  await user.click(within(card).getByRole('button', { name: 'Borrar definitivamente' }));
  expect(await within(card).findByRole('alert')).toHaveTextContent('La contraseña no es correcta.');
  await waitFor(() => expect(hasSession()).toBe(true));
});

it('tells the trainer which clients have not accepted yet', async () => {
  wger({ accepted: '2026-12', consented: false });
  await login('coach', '123456');
  renderAt('/clientes');
  expect(await screen.findByText('Aún no ha aceptado la privacidad')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Trabajar como/ })).not.toBeInTheDocument();
});
