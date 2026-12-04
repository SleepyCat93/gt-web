import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { fakeFetch, page } from './fakeWger';

const cfg = (id: number, value: string | number) => [{ id, slot_entry: 543, iteration: 1, value }];
const structure = {
  id: 86,
  name: 'Rutina GT prueba',
  description: '',
  created: '',
  start: '2026-11-23',
  end: '2027-01-17',
  fit_in_week: true,
  days: [
    {
      id: 1,
      order: 1,
      name: 'Torso',
      description: '',
      is_rest: false,
      slots: [
        {
          id: 543,
          order: 1,
          entries: [
            {
              id: 543,
              exercise: 73,
              order: 1,
              set_nr_configs: cfg(1, 4),
              repetitions_configs: cfg(2, '8.00'),
              max_repetitions_configs: cfg(3, '12.00'),
              weight_configs: cfg(4, '40.00'),
              rest_configs: [],
            },
          ],
        },
      ],
    },
    { id: 2, order: 2, name: 'Descanso', description: '', is_rest: true, slots: [] },
  ],
};

function wger() {
  let next = 900;
  return fakeFetch((url, init) => {
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (url.pathname === '/api/v2/language/') return { body: page([{ id: 4, short_name: 'es' }]) };
    if (url.pathname === '/api/v2/trainer-client/') return { status: 403 };
    if (url.pathname === '/api/v2/routine/' && init.method === 'POST') return { status: 201, body: { id: 87, ...body } };
    if (url.pathname === '/api/v2/routine/87/structure/') return { body: { ...structure, id: 87, name: 'Fuerza', days: [] } };
    if (url.pathname === '/api/v2/routine/86/structure/') return { body: structure };
    if (url.pathname === '/api/v2/exerciseinfo/73/')
      return { body: { id: 73, category: { name: 'Chest' }, translations: [{ language: 4, name: 'Press de Banca' }] } };
    if (url.pathname === '/api/v2/exerciseinfo/')
      return { body: page([{ id: 615, category: { name: 'Legs' }, translations: [{ language: 2, name: 'Squats' }, { language: 4, name: 'Sentadilla' }] }]) };
    if (init.method === 'POST') return { status: 201, body: { id: next++, ...body } };
    if (init.method === 'PATCH') return { body: { id: 1, ...body } };
    if (init.method === 'DELETE') return { status: 204 };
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

const posts = (calls: ReturnType<typeof wger>, path: string) => calls.filter((c) => c.method === 'POST' && c.url === path);

it('creates a routine that fits in the week and then adds days', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/rutina/nueva');
  await user.type(await screen.findByLabelText('Nombre'), 'Fuerza');
  await user.clear(screen.getByLabelText('Empieza'));
  await user.type(screen.getByLabelText('Empieza'), '2026-11-30');
  await user.clear(screen.getByLabelText('Semanas'));
  await user.type(screen.getByLabelText('Semanas'), '4');
  await user.click(screen.getByRole('button', { name: 'Crear rutina' }));
  await waitFor(() => expect(posts(calls, '/api/v2/routine/')).toHaveLength(1));
  expect(posts(calls, '/api/v2/routine/')[0].body).toEqual({ name: 'Fuerza', start: '2026-11-30', end: '2026-12-27', fit_in_week: true });

  await user.click(await screen.findByRole('button', { name: '+ Día de entreno' }));
  await waitFor(() => expect(posts(calls, '/api/v2/day/')).toHaveLength(1));
  expect(posts(calls, '/api/v2/day/')[0].body).toEqual({ routine: 87, order: 1, name: 'Día 1', is_rest: false });
});

it('adds an exercise from the catalogue with its plan', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/rutina/86');
  const torso = await screen.findByRole('region', { name: 'Torso' });
  await user.click(within(torso).getByRole('button', { name: '+ Añadir ejercicio' }));
  await user.type(within(torso).getByLabelText('Buscar ejercicio'), 'sentadilla');
  await user.click(await within(torso).findByRole('button', { name: /Sentadilla/ }));
  const form = within(torso).getByRole('form', { name: 'Plan de Sentadilla' });
  await user.clear(within(form).getByLabelText('Series'));
  await user.type(within(form).getByLabelText('Series'), '4');
  await user.type(within(form).getByLabelText('Kg'), '60');
  await user.click(within(form).getByRole('button', { name: 'Añadir' }));
  await waitFor(() => expect(posts(calls, '/api/v2/rest-config/')).toHaveLength(1));
  expect(posts(calls, '/api/v2/slot/')[0].body).toEqual({ day: 1, order: 2 });
  expect(posts(calls, '/api/v2/slot-entry/')[0].body).toEqual({ slot: 900, exercise: 615, order: 1, repetition_unit: 1, weight_unit: 1 });
  const entry = 901;
  expect(posts(calls, '/api/v2/sets-config/')[0].body).toEqual({ slot_entry: entry, iteration: 1, value: 4 });
  expect(posts(calls, '/api/v2/repetitions-config/')[0].body).toEqual({ slot_entry: entry, iteration: 1, value: 8 });
  expect(posts(calls, '/api/v2/max-repetitions-config/')[0].body).toEqual({ slot_entry: entry, iteration: 1, value: 12 });
  expect(posts(calls, '/api/v2/weight-config/')[0].body).toEqual({ slot_entry: entry, iteration: 1, value: 60 });
});

it('edits the plan of an exercise: updates, creates and clears configs', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/rutina/86');
  const form = await screen.findByRole('form', { name: 'Plan de Press de Banca' });
  expect(within(form).getByLabelText('Series')).toHaveValue('4');
  expect(within(form).getByLabelText('Kg')).toHaveValue('40');
  await user.clear(within(form).getByLabelText('Kg'));
  await user.type(within(form).getByLabelText('Kg'), '42,5');
  await user.clear(within(form).getByLabelText('Reps máx.'));
  await user.type(within(form).getByLabelText('Descanso (s)'), '120');
  await user.click(within(form).getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  expect(calls.find((c) => c.method === 'PATCH' && c.url === '/api/v2/weight-config/4/')!.body).toEqual({ value: 42.5 });
  expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/max-repetitions-config/3/')).toBe(true);
  expect(posts(calls, '/api/v2/rest-config/')[0].body).toEqual({ slot_entry: 543, iteration: 1, value: 120 });
  // Unchanged values are not sent again.
  expect(calls.some((c) => c.url.startsWith('/api/v2/sets-config/'))).toBe(false);
});

it('removes an exercise and a day only after a second tap', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/rutina/86');
  await user.click(await screen.findByRole('button', { name: 'Quitar Press de Banca' }));
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Quitar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/slot/543/')).toBe(true));
  await user.click(screen.getByRole('button', { name: 'Borrar descanso' }));
  await user.click(screen.getByRole('button', { name: 'Borrar día' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/day/2/')).toBe(true));
});

it('checks the rep range', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/rutina/86');
  const form = await screen.findByRole('form', { name: 'Plan de Press de Banca' });
  await user.clear(within(form).getByLabelText('Reps máx.'));
  await user.type(within(form).getByLabelText('Reps máx.'), '6');
  await user.click(within(form).getByRole('button', { name: 'Guardar' }));
  expect(within(form).getByRole('alert')).toHaveTextContent('no puede ser menor');
  expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
});

it('deletes the routine from the editor after confirming and goes back to Ejercicios', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderAt('/ejercicios/rutina/86');
  await user.click(await screen.findByRole('button', { name: 'Borrar Rutina GT prueba' }));
  expect(screen.getByText(/Los entrenos ya registrados se conservan/)).toBeInTheDocument();
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Borrar' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v2/routine/86/')).toBe(true));
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Editar rutina' })).not.toBeInTheDocument());
});
