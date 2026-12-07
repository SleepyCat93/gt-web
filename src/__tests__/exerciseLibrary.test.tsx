import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { addDays, dayString } from '../lib/date';
import { fakeFetch, page } from './fakeWger';

const info = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  uuid: `u-${id}`,
  category: { id: 11, name: 'Chest' },
  muscles: [{ id: 4, name: 'Pectoralis major', name_en: 'Chest' }],
  muscles_secondary: [{ id: 5, name: 'Triceps brachii', name_en: 'Triceps' }],
  equipment: [{ id: 1, name: 'Barbell' }],
  translations: [{ id: id * 10, language: 4, name, description: '<p>Baja la barra al pecho.</p>' }],
  images: [],
  license_author: 'coach',
  ...extra,
});

let library: Record<string, unknown>[] = [];
let clients: Record<string, unknown>[] = [];
let members: Record<string, unknown>[] | null = null;
let trainerShares: { trainers: { id: number; name: string }[]; shared: number[] } | 'forbidden' = 'forbidden';

function wger(assignStatus = 201) {
  return fakeFetch((url, init) => {
    if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (url.pathname === '/api/v2/language/') return { body: page([{ id: 4, short_name: 'es' }]) };
    if (url.pathname === '/api/v2/trainer-client/') return clients.length ? { body: page(clients) } : { status: 403 };
    if (url.pathname === '/api/v2/gym-member/') return members ? { body: page(members) } : { status: 403 };
    if (url.pathname === '/api/v2/userprofile/') return { body: { username: 'coach' } };
    if (url.pathname === '/api/v2/muscle/')
      return { body: page([{ id: 12, name: 'Latissimus dorsi', name_en: 'Lats' }, { id: 1, name: 'Biceps brachii', name_en: 'Biceps' }]) };
    if (url.pathname === '/api/v2/equipment/') return { body: page([{ id: 3, name: 'Dumbbell' }, { id: 1, name: 'Barbell' }]) };
    if (url.pathname === '/api/v2/my-exercise/new/' && init.method === 'POST')
      return { status: 201, body: { id: 901, exercise: 70, origin: 'created', exercise_info: info(70, 'Remo Pendlay') } };
    const toTrainers = url.pathname.match(/^\/api\/v2\/my-exercise\/(\d+)\/share-trainers\/$/);
    if (toTrainers) {
      if (trainerShares === 'forbidden') return { status: 403 };
      if (init.method === 'POST') trainerShares = { ...trainerShares, shared: JSON.parse(String(init.body)).trainers };
      return { body: trainerShares };
    }
    if (url.pathname === '/api/v2/my-exercise/' && init.method === 'POST')
      return { status: 201, body: { id: 900, ...JSON.parse(String(init.body)) } };
    if (url.pathname === '/api/v2/my-exercise/') {
      const cat = url.searchParams.get('category');
      const rows = library.filter((x) => !cat || (x.exercise_info as { category: { id: number } }).category.id === Number(cat));
      return { body: { count: rows.length, next: null, results: rows } };
    }
    const share = url.pathname.match(/^\/api\/v2\/my-exercise\/(\d+)\/share\/$/);
    if (share && init.method === 'POST') return { body: { clients: JSON.parse(String(init.body)).clients, already: [] } };
    if (share) return { body: { clients: [], already: [] } };
    if (url.pathname === '/api/v2/exerciseinfo/') return { body: page([info(7, 'Remo con barra', { category: { id: 12, name: 'Back' } })]) };
    if (url.pathname === '/api/v2/routine/')
      return {
        body: page([
          { id: 5, name: 'TIRON', description: '', created: '', start: '2026-11-30', end: '2027-01-24', fit_in_week: true },
          { id: 6, name: 'PIERNA', description: '', created: '', start: '2026-11-30', end: '2027-01-24', fit_in_week: true, is_template: true },
        ]),
      };
    if (url.pathname === '/api/v2/routine/5/assign/')
      return assignStatus === 201
        ? { status: 201, body: { created: [{ client: 21, routine: 50 }], refused: [] } }
        : { status: 400, body: { created: [], refused: [21] } };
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
  library = [];
  clients = [];
  members = null;
  trainerShares = 'forbidden';
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it('lists the exercise library in Spanish, with details and a muscle-group filter', async () => {
  library = [{ id: 1, exercise: 3, origin: 'imported', added: '2026-12-01T10:00:00Z', added_by: null, exercise_info: info(3, 'Press de banca') }];
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/biblioteca');
  const row = (await screen.findByText('Press de banca')).closest('tr')!;
  expect(within(row).getAllByText('Pecho')).toHaveLength(2); // group and muscle
  expect(within(row).getByText('Barra')).toBeInTheDocument();
  expect(within(row).getByText('Importado')).toBeInTheDocument();
  await user.click(within(row).getByRole('button', { name: 'Press de banca' }));
  expect(screen.getByText('Baja la barra al pecho.')).toBeInTheDocument();
  expect(screen.getByText('Tríceps')).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Grupo muscular'), 'Espalda');
  await waitFor(() => expect(calls.some((c) => c.url.startsWith('/api/v2/my-exercise/') && c.url.includes('category=12'))).toBe(true));
  expect(await screen.findByText('Ningún ejercicio coincide con la búsqueda.')).toBeInTheDocument();
});

it('adds an exercise from the catalogue to the library', async () => {
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/biblioteca');
  await user.click(await screen.findByRole('button', { name: '+ Añadir' }));
  await user.type(screen.getByLabelText('Buscar en el catálogo'), 'remo');
  await user.click(await screen.findByRole('button', { name: 'Añadir Remo con barra' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/my-exercise/')?.body).toEqual({ exercise: 7, origin: 'imported' }),
  );
});

it('lets a trainer share an exercise with a client', async () => {
  library = [{ id: 1, exercise: 3, origin: 'created', added: '2026-12-01T10:00:00Z', added_by: null, exercise_info: info(3, 'Press de banca') }];
  clients = [{ id: 1, trainer: 9, client: 21, client_username: 'ana', client_first_name: 'Ana', client_last_name: 'López' }];
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/biblioteca');
  await user.click(await screen.findByRole('button', { name: 'Opciones de Press de banca' }));
  await user.click(screen.getByRole('menuitem', { name: 'Compartir con clientes…' }));
  const form = screen.getByRole('form', { name: 'Compartir Press de banca' });
  await user.click(await within(form).findByLabelText('Ana López'));
  await user.click(within(form).getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/my-exercise/1/share/')?.body).toEqual({ clients: [21] }));
});

it('assigns a routine to the clients chosen, with their own dates', async () => {
  clients = [
    { id: 1, trainer: 9, client: 21, client_username: 'ana', client_first_name: 'Ana', client_last_name: 'López', client_consented: true },
    { id: 2, trainer: 9, client: 22, client_username: 'eva', client_first_name: 'Eva', client_last_name: '', client_consented: false },
  ];
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/biblioteca?ver=rutinas');
  await user.click(await screen.findByRole('button', { name: 'Asignar TIRON' }));
  const form = screen.getByRole('form', { name: 'Asignar TIRON' });
  // No consent yet: cannot get a routine
  expect(within(form).getByLabelText(/Eva/)).toBeDisabled();
  expect(within(form).getByRole('button', { name: 'Asignar' })).toBeDisabled();
  await user.click(within(form).getByLabelText('Ana López'));
  await user.click(within(form).getByRole('button', { name: 'Asignar a 1' }));
  const today = dayString();
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/routine/5/assign/')?.body).toEqual({
      clients: [21],
      start: today,
      end: addDays(today, 55),
      name: 'TIRON',
    }),
  );
  expect(await screen.findByText(/asignada a Ana López/)).toBeInTheDocument();
});

it('says who could not get the routine', async () => {
  clients = [{ id: 1, trainer: 9, client: 21, client_username: 'ana', client_first_name: 'Ana', client_last_name: 'López' }];
  wger(400);
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/biblioteca?ver=rutinas');
  await user.click(await screen.findByRole('button', { name: 'Asignar TIRON' }));
  await user.click(screen.getByLabelText('Ana López'));
  await user.click(screen.getByRole('button', { name: 'Asignar a 1' }));
  expect(await screen.findByText(/No se pudo asignar a Ana López/)).toBeInTheDocument();
});

it('hides assigning from someone without clients', async () => {
  wger();
  await login('cliente1', '123456');
  renderAt('/ejercicios/biblioteca?ver=rutinas');
  expect(await screen.findByText('TIRON')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Asignar TIRON' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Editar TIRON' })).toHaveAttribute('href', '/ejercicios/rutina/5');
  await userEvent.setup().type(screen.getByLabelText('Buscar rutina'), 'tir');
  expect(screen.queryByText('PIERNA')).not.toBeInTheDocument();
  expect(screen.getByText('TIRON')).toBeInTheDocument();
  await userEvent.setup().clear(screen.getByLabelText('Buscar rutina'));
  // Templates come first and are marked as such
  const rows = screen.getAllByRole('row').slice(1);
  expect(within(rows[0]).getByText('PIERNA')).toBeInTheDocument();
  expect(within(rows[0]).getByText('Plantilla')).toBeInTheDocument();
});

it('lets a client delete a routine from the library, only after confirming', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/biblioteca?ver=rutinas');
  await user.click(await screen.findByRole('button', { name: 'Borrar TIRON' }));
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  // «No» backs out without deleting
  await user.click(screen.getByRole('button', { name: 'No' }));
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Borrar TIRON' }));
  await user.click(screen.getByRole('button', { name: 'Borrar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/routine/5/')).toBe(true));
});

it('lets a trainer delete a template from the library', async () => {
  clients = [{ id: 1, trainer: 9, client: 21, client_username: 'ana', client_first_name: 'Ana', client_last_name: '', client_consented: true }];
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/biblioteca?ver=rutinas');
  await user.click(await screen.findByRole('button', { name: 'Borrar PIERNA' }));
  await user.click(screen.getByRole('button', { name: 'Borrar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/routine/6/')).toBe(true));
});

it('lets a trainer create their own exercise', async () => {
  clients = [{ id: 1, trainer: 9, client: 21, client_username: 'ana', client_first_name: 'Ana', client_last_name: 'López' }];
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/biblioteca');
  await user.click(await screen.findByRole('button', { name: '+ Crear ejercicio' }));
  const form = screen.getByRole('form', { name: 'Crear ejercicio' });
  const create = within(form).getByRole('button', { name: 'Crear' });
  expect(create).toBeDisabled();
  await user.type(within(form).getByLabelText('Nombre'), 'Remo Pendlay');
  await user.selectOptions(within(form).getByLabelText('Grupo muscular'), 'Espalda');
  // Muscles and equipment in Spanish, alphabetically
  const principal = within(form).getByRole('group', { name: 'Músculos principales (opcional)' });
  expect(within(principal).getAllByRole('checkbox').map((c) => c.parentElement?.textContent)).toEqual(['Bíceps', 'Dorsales']);
  await user.click(within(principal).getByLabelText('Dorsales'));
  // A main muscle is not offered again as secondary
  const secondary = within(form).getByRole('group', { name: 'Músculos secundarios (opcional)' });
  expect(within(secondary).queryByLabelText('Dorsales')).toBeNull();
  await user.click(within(secondary).getByLabelText('Bíceps'));
  await user.click(within(form).getByLabelText('Barra'));
  await user.type(within(form).getByLabelText('Descripción (opcional)'), 'Espalda paralela al suelo.');
  await user.click(create);
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Crear ejercicio' })).toBeNull());
  const sent = calls.find((c) => c.method === 'POST' && c.url === '/api/v2/my-exercise/new/')!.body as FormData;
  expect(sent.get('name')).toBe('Remo Pendlay');
  expect(sent.get('category')).toBe('12');
  expect(sent.getAll('muscles')).toEqual(['12']);
  expect(sent.getAll('muscles_secondary')).toEqual(['1']);
  expect(sent.getAll('equipment')).toEqual(['1']);
  expect(sent.get('description')).toBe('Espalda paralela al suelo.');
  expect(sent.get('language')).toBe('es');
  expect(sent.get('image')).toBeNull();
});

it('does not offer creating exercises to clients', async () => {
  wger();
  await login('ana', '123456');
  renderAt('/ejercicios/biblioteca');
  expect(await screen.findByRole('button', { name: '+ Añadir' })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('button', { name: '+ Crear ejercicio' })).toBeNull());
});

it('lets the administrator share an exercise with other trainers', async () => {
  library = [{ id: 1, exercise: 3, origin: 'created', added: '2026-12-01T10:00:00Z', added_by: null, exercise_info: info(3, 'Press de banca') }];
  members = [{ id: 2, username: 'coach', first_name: '', last_name: '', is_active: true, is_trainer: false, can_be_client: false }];
  trainerShares = { trainers: [{ id: 5, name: 'Rodrigo' }, { id: 6, name: 'Íñigo' }], shared: [] };
  const calls = wger();
  await login('coach', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/biblioteca');
  await user.click(await screen.findByRole('button', { name: 'Opciones de Press de banca' }));
  await user.click(screen.getByRole('menuitem', { name: 'Compartir con entrenadores…' }));
  const form = screen.getByRole('form', { name: 'Compartir Press de banca con entrenadores' });
  await user.click(await within(form).findByLabelText('Rodrigo'));
  await user.click(within(form).getByRole('button', { name: 'Guardar' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/my-exercise/1/share-trainers/')?.body).toEqual({ trainers: [5] }),
  );
});
