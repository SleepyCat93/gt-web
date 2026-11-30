import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { setActingAs } from '../api/acting';
import { MEAL_NAMES } from '../api/nutrition';
import { fakeFetch, page } from './fakeWger';

const goal = { steps_per_day: 10000, cardio_minutes_week: null, use_macros: true };
const profile = { username: 'cliente1', email: 'c1@example.test', birthdate: '1990-05-20', height: 175, gender: '1', time_zone: 'Europe/Madrid' };

function wger({ coach = false, passwordStatus = 200 }: { coach?: boolean; passwordStatus?: number } = {}) {
  return fakeFetch((url, init) => {
    const p = url.pathname;
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/allauth/app/v1/account/password/change')
      return passwordStatus === 200
        ? { body: { status: 200 } }
        : { status: passwordStatus, body: { errors: [{ message: 'Incorrect password.', param: 'current_password' }] } };
    if (p === '/api/v2/trainer-client/') return coach ? { body: page([]) } : { status: 403 };
    if (p === '/api/v2/client-goal/' && init.method === 'PATCH') return { body: { ...goal, ...body } };
    if (p === '/api/v2/client-goal/') return { body: goal };
    if (p === '/api/v2/userprofile/' && init.method === 'PATCH') return { body: { ...profile, ...body } };
    if (p === '/api/v2/userprofile/') return { body: profile };
    if (p === '/api/v2/nutritionplan/diary/' && init.method === 'PATCH') return { body };
    if (p === '/api/v2/nutritionplan/')
      return { body: page([{ id: 'diary', description: 'Diario GT', only_logging: true, goal_energy: 2400, goal_protein: 170, goal_carbohydrates: null, goal_fat: null }]) };
    if (p === '/api/v2/meal/') return { body: page(MEAL_NAMES.map((name, i) => ({ id: `m${i}`, plan: 'diary', name, time: null }))) };
  });
}

function renderSettings() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/ajustes']}>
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

const sent = (calls: ReturnType<typeof wger>, method: string, path: string) => calls.filter((c) => c.method === method && c.url === path);

it('edits the profile and checks the height first', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderSettings();
  const form = await screen.findByRole('form', { name: 'Perfil' });
  expect(within(form).getByLabelText('Altura (cm)')).toHaveValue('175');
  await user.clear(within(form).getByLabelText('Altura (cm)'));
  await user.type(within(form).getByLabelText('Altura (cm)'), '300');
  await user.click(within(form).getByRole('button', { name: 'Guardar perfil' }));
  expect(within(form).getByRole('alert')).toHaveTextContent('La altura va de 140 a 230 cm.');
  await user.clear(within(form).getByLabelText('Altura (cm)'));
  await user.type(within(form).getByLabelText('Altura (cm)'), '178');
  await user.selectOptions(within(form).getByLabelText('Zona horaria'), 'America/Caracas');
  await user.click(within(form).getByRole('button', { name: 'Guardar perfil' }));
  await waitFor(() => expect(sent(calls, 'PATCH', '/api/v2/userprofile/')).toHaveLength(1));
  expect(sent(calls, 'PATCH', '/api/v2/userprofile/')[0].body).toEqual({ birthdate: '1990-05-20', height: 178, gender: '1', time_zone: 'America/Caracas' });
  expect(await within(form).findByRole('button', { name: 'Guardado ✓' })).toBeInTheDocument();
});

it('shows a client only the goals that are set', async () => {
  wger();
  await login('cliente1', '123456');
  renderSettings();
  const goals = await screen.findByRole('region', { name: 'Objetivos' });
  expect(within(goals).getByText('2.400 kcal al día')).toBeInTheDocument();
  expect(within(goals).getByText('10.000 pasos al día')).toBeInTheDocument();
  expect(within(goals).getByText('Proteína 170 g · hidratos — g · grasa — g')).toBeInTheDocument();
  expect(within(goals).queryByText(/cardio/)).not.toBeInTheDocument();
  expect(within(goals).queryByRole('textbox')).not.toBeInTheDocument();
});

it('lets a trainer working as a client set the goals, but not the profile or the password', async () => {
  const calls = wger({ coach: true });
  await login('coach', '123456');
  setActingAs({ id: 21, name: 'Ana' });
  const user = userEvent.setup();
  renderSettings();
  expect(await screen.findByRole('heading', { name: 'Ajustes de Ana' })).toBeInTheDocument();
  const form = await screen.findByRole('form', { name: 'Perfil' });
  expect(within(form).getByLabelText('Altura (cm)')).toBeDisabled();
  expect(screen.queryByRole('form', { name: 'Cambiar contraseña' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).not.toBeInTheDocument();

  const goals = await screen.findByRole('form', { name: 'Objetivos' });
  expect(within(goals).getByLabelText('Pasos al día')).toHaveValue('10000');
  await user.type(within(goals).getByLabelText('Cardio (min a la semana)'), '150');
  await user.type(within(goals).getByLabelText('Hidratos (g)'), '260');
  await user.type(within(goals).getByLabelText('Grasa (g)'), '70');
  expect(within(goals).getByText('Los macros suman 2350 kcal (objetivo 2400 kcal).')).toBeInTheDocument();
  await user.click(within(goals).getByRole('button', { name: 'Guardar objetivos' }));
  await waitFor(() => expect(sent(calls, 'PATCH', '/api/v2/nutritionplan/diary/')).toHaveLength(1));
  const patch = sent(calls, 'PATCH', '/api/v2/nutritionplan/diary/')[0];
  expect(patch.body).toEqual({ goal_energy: 2400, goal_protein: 170, goal_carbohydrates: 260, goal_fat: 70 });
  expect(patch.actAs).toBe('21');
  await waitFor(() => expect(sent(calls, 'PATCH', '/api/v2/client-goal/')).toHaveLength(1));
  expect(sent(calls, 'PATCH', '/api/v2/client-goal/')[0]).toMatchObject({
    actAs: '21',
    body: { steps_per_day: 10000, cardio_minutes_week: 150, use_macros: true },
  });

  // Without macros the fields hide, but the numbers stay saved for later.
  await user.click(within(goals).getByLabelText(/Trabajo con macros/));
  expect(within(goals).queryByLabelText('Hidratos (g)')).not.toBeInTheDocument();
  await user.click(within(goals).getByRole('button', { name: 'Guardar objetivos' }));
  await waitFor(() => expect(sent(calls, 'PATCH', '/api/v2/nutritionplan/diary/')).toHaveLength(2));
  expect(sent(calls, 'PATCH', '/api/v2/nutritionplan/diary/')[1].body).toEqual({ goal_energy: 2400, goal_protein: 170, goal_carbohydrates: 260, goal_fat: 70 });
  expect(sent(calls, 'PATCH', '/api/v2/client-goal/')[1].body).toMatchObject({ use_macros: false });
});

it('changes the password, and explains a wrong current one', async () => {
  let calls = wger({ passwordStatus: 400 });
  await login('cliente1', '123456');
  const user = userEvent.setup();
  renderSettings();
  const form = await screen.findByRole('form', { name: 'Cambiar contraseña' });
  await user.type(within(form).getByLabelText('Contraseña actual'), 'vieja1234');
  await user.type(within(form).getByLabelText('Nueva contraseña'), 'nueva1234');
  await user.type(within(form).getByLabelText('Repítela'), 'otra12345');
  await user.click(within(form).getByRole('button', { name: 'Cambiar contraseña' }));
  expect(within(form).getByRole('alert')).toHaveTextContent('no coinciden');
  await user.clear(within(form).getByLabelText('Repítela'));
  await user.type(within(form).getByLabelText('Repítela'), 'nueva1234');
  await user.click(within(form).getByRole('button', { name: 'Cambiar contraseña' }));
  expect(await within(form).findByRole('alert')).toHaveTextContent('La contraseña actual no es correcta.');
  const call = sent(calls, 'POST', '/allauth/app/v1/account/password/change')[0];
  expect(call.body).toEqual({ current_password: 'vieja1234', new_password: 'nueva1234' });
  expect(call.auth).toBe('Bearer A');

  vi.unstubAllGlobals();
  calls = wger();
  await user.click(within(form).getByRole('button', { name: 'Cambiar contraseña' }));
  expect(await within(form).findByRole('status')).toHaveTextContent('Contraseña cambiada.');
  expect(within(form).getByLabelText('Contraseña actual')).toHaveValue('');
  // wger ends the old session: the app signs in again with the new password.
  expect(sent(calls, 'POST', '/allauth/app/v1/auth/login')[0].body).toEqual({ username: 'cliente1', password: 'nueva1234' });
});

it('sends any page to the login when the session ends', async () => {
  wger();
  await login('cliente1', '123456');
  renderSettings();
  await screen.findByRole('form', { name: 'Perfil' });
  const { act } = await import('@testing-library/react');
  act(() => logout());
  expect(await screen.findByLabelText('Contraseña')).toBeInTheDocument();
});

it('goes to the login when another tab signs out', async () => {
  wger();
  await login('cliente1', '123456');
  renderSettings();
  await screen.findByRole('form', { name: 'Perfil' });
  const { act } = await import('@testing-library/react');
  act(() => {
    localStorage.removeItem('gt.refresh');
    window.dispatchEvent(new StorageEvent('storage', { key: 'gt.refresh', newValue: null }));
  });
  expect(await screen.findByLabelText('Contraseña')).toBeInTheDocument();
});

it('hides macro goals in the diary when the trainer does not use macros', async () => {
  vi.unstubAllGlobals();
  fakeFetch((url) => {
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/trainer-client/') return { status: 403 };
    if (p === '/api/v2/client-goal/') return { body: { steps_per_day: null, cardio_minutes_week: null, use_macros: false } };
    if (p === '/api/v2/nutritionplan/')
      return { body: page([{ id: 'diary', description: 'Diario GT', only_logging: true, goal_energy: 2400, goal_protein: 170, goal_carbohydrates: 260, goal_fat: 70 }]) };
    if (p === '/api/v2/meal/') return { body: page(MEAL_NAMES.map((name, i) => ({ id: `m${i}`, plan: 'diary', name, time: null }))) };
    if (p.startsWith('/api/v2/')) return { body: page([]) };
  });
  await login('cliente1', '123456');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('region', { name: 'Desayuno' });
  await waitFor(() => expect(screen.queryByText(/\/ 170 g/)).not.toBeInTheDocument());
  expect(screen.queryByText(/170/)).not.toBeInTheDocument();
});
