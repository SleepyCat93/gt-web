import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { hasSession, login, logout } from '../api/auth';
import { MEAL_NAMES } from '../api/nutrition';
import { AGREEMENT_VERSION } from '../legal/holder';
import { appSourceUrl } from '../components/Footer';
import { fakeFetch, page } from './fakeWger';

interface Options {
  /** The version the server asks this user for; null: none (a client). */
  required?: string | null;
  accepted?: string | null;
  acceptStatus?: number;
  trainers?: { username: string; first_name: string; last_name: string; email: string }[];
  members?: unknown[];
  source?: { url: string; commit: string | null; code_url: string } | null;
}

function wger({ required = AGREEMENT_VERSION, accepted = null, acceptStatus = 201, trainers = [], members = [], source = null }: Options = {}) {
  let acceptedVersion = accepted;
  return fakeFetch((url, init) => {
    const p = url.pathname;
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/consent/') return { body: { required_version: '2026-12', accepted_version: '2026-12', accepted: '2026-12-01T10:00:00Z' } };
    if (p === '/api/v2/processor-agreement/' && init.method === 'POST') {
      if (acceptStatus !== 201) return { status: acceptStatus, body: { version: ['This is not the current version of the agreement.'] } };
      acceptedVersion = body.version;
      return { status: 201, body: { required_version: required, accepted_version: body.version, accepted: '2026-12-05T10:00:00Z' } };
    }
    if (p === '/api/v2/processor-agreement/')
      return { body: { required_version: required, accepted_version: acceptedVersion, accepted: acceptedVersion ? '2026-12-05T10:00:00Z' : null } };
    if (p === '/api/v2/my-trainers/') return { body: trainers };
    if (p === '/api/v2/source/') return source ? { body: source } : undefined;
    if (p === '/api/v2/gym-member/') return { body: page(members) };
    if (p === '/api/v2/userprofile/') return { body: { username: 'coach', email: '', birthdate: null, height: null, gender: null, time_zone: 'Europe/Madrid' } };
    if (p === '/api/v2/nutritionplan/') return { body: page([{ id: 'diary', description: 'Diario GT', only_logging: true, goal_energy: null }]) };
    if (p === '/api/v2/meal/') return { body: page(MEAL_NAMES.map((name, i) => ({ id: `m${i}`, plan: 'diary', name, time: null }))) };
    if (p === '/api/v2/client-goal/') return { body: { steps_per_day: null, cardio_minutes_week: null, use_macros: null } };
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

it('asks a trainer to accept the processing agreement before anything else', async () => {
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const form = await screen.findByRole('form', { name: 'Acuerdo de encargado' });
  expect(screen.queryByRole('region', { name: 'Desayuno' })).not.toBeInTheDocument();
  // The whole text is on the screen, with the holder's contact.
  expect(within(form).getByText(/Brechas de seguridad/)).toBeInTheDocument();
  expect(within(form).getByText(/cattrainerprivacidad@gmail\.com/)).toBeInTheDocument();
  const accept = within(form).getByRole('button', { name: 'Aceptar acuerdo' });
  expect(accept).toBeDisabled();
  await user.click(within(form).getByLabelText(/lo acepto como responsable/));
  await user.click(accept);
  expect(await screen.findByRole('region', { name: 'Desayuno' })).toBeInTheDocument();
  const post = calls.find((c) => c.method === 'POST' && c.url === '/api/v2/processor-agreement/')!;
  expect(post.body).toEqual({ version: AGREEMENT_VERSION });
  expect(post.actAs).toBeUndefined();
});

it('never asks clients, nor a trainer who already accepted', async () => {
  wger({ required: null });
  await login('cliente1', '123456');
  renderAt('/');
  expect(await screen.findByRole('region', { name: 'Desayuno' })).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Acuerdo de encargado' })).not.toBeInTheDocument();
});

it('lets a trainer who accepted straight in', async () => {
  wger({ accepted: AGREEMENT_VERSION });
  await login('coach', '123456');
  renderAt('/');
  expect(await screen.findByRole('region', { name: 'Desayuno' })).toBeInTheDocument();
});

it('says when the server asks for a newer text', async () => {
  wger({ acceptStatus: 400 });
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/');
  const form = await screen.findByRole('form', { name: 'Acuerdo de encargado' });
  await user.click(within(form).getByLabelText(/lo acepto como responsable/));
  await user.click(within(form).getByRole('button', { name: 'Aceptar acuerdo' }));
  expect(await within(form).findByRole('alert')).toHaveTextContent('Hay una versión nueva del acuerdo');
});

it('signs out from the agreement screen', async () => {
  wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/');
  await user.click(await screen.findByRole('button', { name: 'Salir' }));
  expect(hasSession()).toBe(false);
});

it('shows the agreement as a public page', () => {
  wger();
  renderAt('/acuerdo-encargado');
  expect(screen.getByRole('heading', { name: 'Acuerdo de encargado del tratamiento' })).toBeInTheDocument();
  expect(screen.getByText(`Versión ${AGREEMENT_VERSION}, 5 de diciembre de 2026.`)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Acuerdo de encargado' })).toHaveAttribute('href', '/acuerdo-encargado');
});

it('tells a client who controls their data, and a trainer when they accepted', async () => {
  wger({
    accepted: AGREEMENT_VERSION,
    trainers: [{ username: 'coach', first_name: 'Carla', last_name: 'Coach', email: 'carla@example.test' }],
  });
  await login('coach', '123456');
  renderAt('/ajustes');
  const card = await screen.findByRole('region', { name: 'Tus datos' });
  expect(await within(card).findByLabelText('Responsable de tus datos')).toHaveTextContent(
    'Responsable de tus datos: Carla Coach (carla@example.test), tu entrenador.',
  );
  expect(within(card).getByRole('link', { name: 'carla@example.test' })).toHaveAttribute('href', 'mailto:carla@example.test');
  expect(await within(card).findByLabelText('Acuerdo de encargado')).toHaveTextContent(`aceptado el 5 de diciembre de 2026 (versión ${AGREEMENT_VERSION})`);
});

it('shows managers which trainers still have to accept', async () => {
  wger({
    required: null,
    members: [
      { id: 2, username: 'coach', first_name: 'Carla', last_name: 'Coach', is_active: true, is_trainer: true, can_be_client: false, processor_agreement: { version: '2026-12', accepted: null } },
      { id: 5, username: 'coach2', first_name: 'Beto', last_name: '', is_active: true, is_trainer: true, can_be_client: false, processor_agreement: { version: '2026-12', accepted: '2026-12-05T10:00:00Z' } },
    ],
  });
  await login('admin', '123456');
  renderAt('/equipo');
  const carla = await screen.findByRole('region', { name: 'Clientes de Carla Coach' });
  expect(within(carla).getByText(/Aún no ha aceptado el acuerdo de encargado/)).toBeInTheDocument();
  const beto = screen.getByRole('region', { name: 'Clientes de Beto' });
  expect(within(beto).getByText(/Acuerdo de encargado aceptado el 5\/12\/2026 \(versión 2026-12\)/)).toBeInTheDocument();
});

it('links the exact source code of the app and of the server', async () => {
  wger({ source: { url: 'https://github.com/SleepyCat93/wger', commit: 'abc1234', code_url: 'https://github.com/SleepyCat93/wger/tree/abc1234' } });
  renderAt('/login');
  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'Servidor (basado en wger)' })).toHaveAttribute(
      'href',
      'https://github.com/SleepyCat93/wger/tree/abc1234',
    ),
  );
  expect(appSourceUrl('0123abc')).toBe('https://github.com/SleepyCat93/gt-web/tree/0123abc');
  expect(appSourceUrl('')).toBe('https://github.com/SleepyCat93/gt-web');
});
