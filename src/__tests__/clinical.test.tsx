import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { setActingAs } from '../api/acting';
import { addDays, dayString } from '../lib/date';
import { decimalOrNull, dosesOf, dueOn, flagOf, scheduleText, weekdayOf } from '../lib/clinical';
import type { Medication } from '../api/clinical';
import { fakeFetch, page } from './fakeWger';

const med = (extra: Partial<Medication> = {}): Medication => ({
  id: 1,
  name: 'Vitamina D',
  kind: 'supplement',
  dose: '1000',
  unit: 'UI',
  times: ['09:00'],
  weekdays: [],
  start: null,
  end: null,
  notes: '',
  active: true,
  ...extra,
});

let meds: Medication[] = [];
let labs: Record<string, unknown>[] = [];
let doseLogs: Record<string, unknown>[] = [];
/** Deleting a dose log (undo) fails on the server. */
let undoFails = false;
/** The lab result POST that fails (1 = the first), or null. */
let failLabPost: number | null = null;
let labPosts = 0;

function wger(missing = false) {
  return fakeFetch((url, init) => {
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (missing && (p.startsWith('/api/v2/medication') || p.startsWith('/api/v2/lab-result'))) return { status: 404 };
    if (p === '/api/v2/medication/' && init.method === 'POST') return { status: 201, body: { id: 9, ...JSON.parse(String(init.body)) } };
    if (p === '/api/v2/medication/') return { body: page(meds) };
    if (p === '/api/v2/medication-log/' && init.method === 'POST') return { status: 201, body: { id: 70, ...JSON.parse(String(init.body)) } };
    if (p.startsWith('/api/v2/medication-log/') && init.method === 'DELETE' && undoFails) return { status: 500, body: {} };
    if (p === '/api/v2/medication-log/') return { body: page(doseLogs) };
    if (p === '/api/v2/lab-result/' && init.method === 'POST' && ++labPosts === failLabPost) return { status: 500, body: {} };
    if (p === '/api/v2/lab-result/' && init.method === 'POST') return { status: 201, body: { id: 80, ...JSON.parse(String(init.body)) } };
    if (p === '/api/v2/lab-result/') return { body: page(labs) };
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
  meds = [];
  labs = [];
  failLabPost = null;
  doseLogs = [];
  undoFails = false;
  labPosts = 0;
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('schedule', () => {
  const today = dayString();
  it('is due on its days, inside its dates, while active', () => {
    expect(dueOn(med(), today)).toBe(true);
    expect(dueOn(med({ weekdays: [(weekdayOf(today) + 1) % 7] }), today)).toBe(false);
    expect(dueOn(med({ end: addDays(today, -1) }), today)).toBe(false);
    expect(dueOn(med({ active: false }), today)).toBe(false);
  });
  it('fills doses with the logs of the day in order', () => {
    const m = med({ times: ['21:00', '09:00'].sort() });
    const log = { id: 1, medication: 1, datetime: '', dose: null, unit: '', taken: true, site: '', notes: '' };
    const doses = dosesOf([m], [log], today, () => today);
    expect(doses.map((d) => [d.time, !!d.log])).toEqual([
      ['09:00', true],
      ['21:00', false],
    ]);
  });
  it('describes the schedule', () => {
    expect(scheduleText(med())).toBe('Todos los días · 09:00');
    expect(scheduleText(med({ weekdays: [6], times: [] }))).toBe('Los domingos');
  });
  it('flags values out of range', () => {
    expect(flagOf(110, 70, 100)).toBe('high');
    expect(flagOf(35, 40, null)).toBe('low');
    expect(flagOf(90, 70, 100)).toBe('ok');
    expect(flagOf(90, null, null)).toBeNull();
  });
});

describe('decimalOrNull', () => {
  it('normalizes commas and rejects text that overflows to Infinity', () => {
    expect(decimalOrNull('  2,5 ')).toBe('2.5');
    expect(decimalOrNull('1000')).toBe('1000');
    expect(decimalOrNull('abc')).toBeNull();
    expect(decimalOrNull('')).toBeNull();
    // Enough digits pass the regex but overflow to Infinity as a number.
    expect(decimalOrNull('9'.repeat(400))).toBeNull();
  });
});

it('marks a dose as taken today', async () => {
  meds = [med()];
  const calls = wger();
  await login('cliente1', 'x');
  const user = userEvent.setup();
  renderAt('/medicacion');
  const today = await screen.findByRole('region', { name: 'Tomas del día' });
  await user.click(await within(today).findByRole('button', { name: 'Tomada Vitamina D' }));
  await waitFor(() => {
    const body = calls.find((c) => c.method === 'POST' && c.url === '/api/v2/medication-log/')?.body as Record<string, unknown>;
    expect(body).toMatchObject({ medication: 1, dose: '1000', unit: 'UI', taken: true });
    expect(new Date(String(body.datetime)).getHours()).toBe(9);
  });
});

it('says that undoing failed, not that the dose could not be recorded', async () => {
  meds = [med()];
  const nine = new Date();
  nine.setHours(9, 0, 0, 0);
  doseLogs = [{ id: 70, medication: 1, datetime: nine.toISOString(), dose: '1000', unit: 'UI', taken: true, site: '', notes: '' }];
  undoFails = true;
  wger();
  await login('cliente1', 'x');
  const user = userEvent.setup();
  renderAt('/medicacion');
  const today = await screen.findByRole('region', { name: 'Tomas del día' });
  await user.click(await within(today).findByRole('button', { name: 'Deshacer Vitamina D' }));
  expect(await within(today).findByText('No se pudo deshacer la toma.')).toBeInTheDocument();
  expect(within(today).queryByText('No se pudo registrar la toma.')).not.toBeInTheDocument();
});

it('adds a GLP-1 taken on Sundays', async () => {
  const calls = wger();
  await login('cliente1', 'x');
  const user = userEvent.setup();
  renderAt('/medicacion');
  await user.click(await screen.findByRole('button', { name: '+ Añadir' }));
  const form = screen.getByRole('form', { name: 'Nuevo medicamento' });
  await user.click(within(form).getByRole('button', { name: 'GLP-1' }));
  await user.type(within(form).getByLabelText('Nombre'), 'Semaglutida');
  await user.type(within(form).getByLabelText('Dosis'), '0,25');
  await user.clear(within(form).getByLabelText('Unidad'));
  await user.type(within(form).getByLabelText('Unidad'), 'mg');
  await user.click(within(form).getByRole('button', { name: 'D' }));
  await user.click(within(form).getByRole('button', { name: 'Guardar' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/medication/')?.body).toMatchObject({
      name: 'Semaglutida',
      kind: 'glp1',
      dose: '0.25',
      unit: 'mg',
      weekdays: [6],
      times: ['09:00'],
    }),
  );
});

it('saves lab results and shows the latest against its range', async () => {
  labs = [
    { id: 1, date: '2026-11-20', test: 'glucose', name: 'Glucosa en ayunas', value: '112', unit: 'mg/dL', reference_low: '70', reference_high: '100', laboratory: '', notes: '' },
    { id: 2, date: '2026-06-01', test: 'glucose', name: 'Glucosa en ayunas', value: '98', unit: 'mg/dL', reference_low: '70', reference_high: '100', laboratory: '', notes: '' },
  ];
  const calls = wger();
  await login('cliente1', 'x');
  const user = userEvent.setup();
  renderAt('/analiticas');
  const row = (await screen.findByRole('button', { name: 'Glucosa en ayunas' })).closest('tr')!;
  expect(within(row).getByText('Alto')).toBeInTheDocument();
  expect(within(row).getByText(/98/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '+ Añadir resultados' }));
  const form = screen.getByRole('form', { name: 'Añadir resultados' });
  await user.selectOptions(within(form).getByLabelText('Prueba'), 'Vitamina D');
  await user.type(within(form).getByLabelText('Resultado'), '24,5');
  await user.click(within(form).getByRole('button', { name: 'Guardar resultado' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/lab-result/')?.body).toMatchObject({
      test: 'vitamin_d',
      name: 'Vitamina D',
      value: '24.5',
      unit: 'ng/mL',
      reference_low: '30',
      reference_high: '100',
    }),
  );
});

it('after a failed save, sends every identical row the server still lacks, not one per content', async () => {
  const calls = wger();
  failLabPost = 2;
  await login('cliente1', 'x');
  const user = userEvent.setup();
  renderAt('/analiticas');
  await user.click(await screen.findByRole('button', { name: '+ Añadir resultados' }));
  const form = screen.getByRole('form', { name: 'Añadir resultados' });
  // Two identical rows: the same test, value and range, measured twice.
  await user.click(within(form).getByRole('button', { name: '+ Otra prueba' }));
  for (const i of [0, 1]) {
    await user.selectOptions(within(form).getAllByLabelText('Prueba')[i], 'Vitamina D');
    await user.type(within(form).getAllByLabelText('Resultado')[i], '24,5');
  }
  await user.click(within(form).getByRole('button', { name: 'Guardar 2 resultados' }));
  // The first row reaches the server, the second fails.
  await waitFor(() => expect(within(form).getByRole('button', { name: 'Guardar 2 resultados' })).toBeEnabled());
  expect(labPosts).toBe(2);

  await user.click(within(form).getByRole('button', { name: 'Guardar 2 resultados' }));
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Añadir resultados' })).not.toBeInTheDocument());
  // The retry skips the row already saved and sends the other: two saved in all.
  expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/v2/lab-result/')).toHaveLength(3);
});

it('says so on a server without the module', async () => {
  wger(true);
  await login('cliente1', 'x');
  renderAt('/analiticas');
  expect(await screen.findByText('Este servidor aún no tiene el módulo de analíticas.')).toBeInTheDocument();
});

it('shows a trainer the medication and lab results without changing them', async () => {
  meds = [med()];
  wger();
  await login('coach', 'x');
  setActingAs({ id: 7, name: 'Ana' });
  const first = renderAt('/medicacion');
  const today = await screen.findByRole('region', { name: 'Tomas del día' });
  expect(await within(today).findByText(/Vitamina D/)).toBeInTheDocument();
  expect(within(today).queryByRole('button', { name: 'Tomada Vitamina D' })).not.toBeInTheDocument();
  const mine = screen.getByRole('region', { name: 'Lo que tomo' });
  expect(within(mine).queryByRole('button', { name: '+ Añadir' })).not.toBeInTheDocument();
  expect(within(mine).queryByRole('button', { name: 'Borrar Vitamina D' })).not.toBeInTheDocument();
  first.unmount();

  renderAt('/analiticas');
  expect(await screen.findByText('Solo las añade tu cliente.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '+ Añadir resultados' })).not.toBeInTheDocument();
  setActingAs(null);
});
