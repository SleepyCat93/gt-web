import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import { login, logout } from '../api/auth';
import { MEAL_NAMES } from '../api/nutrition';
import { addDays, dayString, dayToInstant } from '../lib/date';
import { daysBetween, kcalByDay, periodStart, shownStart, trainingByWeek, weekOf, weeklyAverage, weightSeries } from '../lib/reports';
import { fakeFetch, page } from './fakeWger';

const today = dayString();
const avena = { id: 60, name: 'Copos de avena', brand: null, code: null, energy: 400, protein: '10', carbohydrates: '60', fat: '5', weight_units: [] };

it('periods end today and weeks start on Monday', () => {
  expect(periodStart('4s', '2026-11-30')).toBe('2026-11-02');
  expect(periodStart('4s', '2026-12-02')).toBe('2026-11-02');
  expect(daysBetween('2026-11-02', '2026-11-30')).toBe(29);
  expect(shownStart('2026-06-01', ['2026-08-05', undefined, '2026-08-03'])).toBe('2026-08-03');
  expect(shownStart('2026-11-02', ['2026-08-05'])).toBe('2026-11-02');
  expect(shownStart('2026-11-02', [])).toBe('2026-11-02');
  expect(weekOf('2026-12-06')).toBe('2026-11-30');
  expect(weekOf('2026-11-30')).toBe('2026-11-30');
});

it('keeps the last weight of each day, oldest first', () => {
  expect(
    weightSeries([
      { id: 'a', date: '2026-11-02', weight: '80.0' },
      { id: 'b', date: '2026-11-01', weight: '81.0' },
      { id: 'c', date: '2026-11-02', weight: '79.5' },
    ]),
  ).toEqual([
    { day: '2026-11-01', value: 81 },
    { day: '2026-11-02', value: 79.5 },
  ]);
});

it('adds up kcal per local day and averages weeks over the days with food', () => {
  const ing = new Map([[60, avena as never]]);
  const log = (day: string, amount: number) => ({ id: day + amount, plan: 'p', meal: null, ingredient: 60, weight_unit: null, datetime: dayToInstant(day, '09:00'), amount });
  const days = kcalByDay([log('2026-11-30', 100), log('2026-11-30', 50), log('2026-12-01', 200)], ing);
  expect(days.map((d) => [d.day, d.energy])).toEqual([
    ['2026-11-30', 600],
    ['2026-12-01', 800],
  ]);
  expect(weeklyAverage(days)).toEqual([{ day: '2026-11-30', value: 700 }]);
});

it('leaves days with an ingredient still loading out of the averages', () => {
  const ing = new Map([[60, avena as never]]);
  const log = (day: string, ingredient: number, amount: number) => ({
    id: `${day}${ingredient}${amount}`,
    plan: 'p',
    meal: null,
    ingredient,
    weight_unit: null,
    datetime: dayToInstant(day, '09:00'),
    amount,
  });
  // Ingredient 61 is not loaded yet: its 200 g would count 0 kcal.
  const days = kcalByDay([log('2026-11-30', 60, 100), log('2026-12-01', 61, 200)], ing);
  expect(days.map((d) => [d.day, d.energy, d.complete])).toEqual([
    ['2026-11-30', 400, true],
    ['2026-12-01', 0, false],
  ]);
  expect(weeklyAverage(days)).toEqual([{ day: '2026-11-30', value: 400 }]);
});

it('counts training days, sets and volume per week, including empty weeks', () => {
  const set = (date: string, weight: number | null, reps: number) => ({ id: date + weight, date, session: null, routine: null, iteration: null, slot_entry: null, exercise: 1, repetitions: reps, weight });
  const weeks = trainingByWeek([set('2026-11-16', 50, 10), set('2026-11-16', 50, 8), set('2026-11-18', null, 12)], '2026-11-10', '2026-11-30');
  expect(weeks).toEqual([
    { week: '2026-11-09', days: 0, sets: 0, volume: 0 },
    { week: '2026-11-16', days: 2, sets: 3, volume: 900 },
    { week: '2026-11-23', days: 0, sets: 0, volume: 0 },
    { week: '2026-11-30', days: 0, sets: 0, volume: 0 },
  ]);
});

function wger() {
  return fakeFetch((url) => {
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/trainer-client/') return { status: 403 };
    if (p === '/api/v2/nutritionplan/')
      return { body: page([{ id: 'diary', description: 'Diario GT', only_logging: true, goal_energy: 2000 }]) };
    if (p === '/api/v2/meal/') return { body: page(MEAL_NAMES.map((name, i) => ({ id: `m${i}`, plan: 'diary', name, time: null }))) };
    if (p === '/api/v2/weightentry/')
      return {
        body: page([
          { id: 'w1', date: addDays(today, -10), weight: '82.0' },
          { id: 'w2', date: addDays(today, -1), weight: '80.6' },
          // Older than four weeks: left out even if the server ignores the filter.
          { id: 'w0', date: addDays(today, -60), weight: '90.0' },
        ]),
      };
    if (p === '/api/v2/nutritiondiary/')
      return {
        body: page([
          { id: 'l1', plan: 'diary', meal: 'm0', ingredient: 60, weight_unit: null, datetime: dayToInstant(addDays(today, -1), '08:00'), amount: '500' },
          { id: 'l2', plan: 'diet', meal: 'x', ingredient: 60, weight_unit: null, datetime: dayToInstant(today, '08:00'), amount: '400' },
          // Before the period: wger may ignore a filter, so the web drops it too.
          { id: 'l0', plan: 'diary', meal: 'm0', ingredient: 60, weight_unit: null, datetime: dayToInstant(addDays(today, -90), '08:00'), amount: '900' },
        ]),
      };
    if (p === '/api/v2/workoutlog/')
      return { body: page([{ id: 's1', date: `${today}T10:00:00Z`, session: 'x', routine: 1, iteration: 1, slot_entry: 1, exercise: 1, repetitions: 10, weight: '60' }]) };
    if (p === '/api/v2/ingredientinfo/60/') return { body: avena };
  });
}

beforeEach(() => {
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it('shows weight, kcal against the goal and training for the chosen period', async () => {
  const calls = wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/informes']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  expect(await screen.findByRole('heading', { name: 'Informes' })).toBeInTheDocument();
  const weight = await screen.findByRole('region', { name: 'Peso' });
  expect((await within(weight).findAllByText('80,6 kg')).length).toBeGreaterThan(0);
  expect(screen.getByText('-1,4 kg en el periodo')).toBeInTheDocument();

  const kcal = screen.getByRole('region', { name: 'Kcal por día' });
  await waitFor(() => expect(within(kcal).getAllByText('1600 kcal').length).toBeGreaterThan(0));
  expect(screen.getByText(/2 de \d+ días con comida · objetivo 2000 kcal/)).toBeInTheDocument();
  // Ticked diet meals (another plan) count too: (2000 + 1600) / 2.
  expect(screen.getByText('1800 kcal')).toBeInTheDocument();

  const volume = screen.getByRole('region', { name: 'Volumen por semana' });
  expect(within(volume).getAllByText('600 kg levantados').length).toBeGreaterThan(0);
  expect(screen.getAllByText('1 día').length).toBeGreaterThan(1);

  const foodCall = calls.find((c) => c.url.startsWith('/api/v2/nutritiondiary/'))!;
  const q = new URL(foodCall.url, 'http://x').searchParams;
  expect(q.get('datetime__gte')).toBe(dayToInstant(periodStart('4s', today), '00:00'));
  expect(q.get('datetime__lt')).toBe(dayToInstant(addDays(today, 1), '00:00'));
  expect(q.has('datetime__date__gte')).toBe(false);

  // The readout links to that day; a mouse click on the chart opens it too.
  expect(within(weight).getByRole('link', { name: 'Abrir en el diario ›' })).toHaveAttribute('href', `/?day=${addDays(today, -1)}`);
  expect(within(volume).getByRole('link', { name: 'Abrir en ejercicios ›' })).toHaveAttribute('href', `/ejercicios?day=${weekOf(today)}`);

  await user.click(screen.getByRole('button', { name: '6 meses' }));
  expect(await screen.findByRole('region', { name: 'Kcal: media de cada semana' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '6 meses' })).toHaveAttribute('aria-pressed', 'true');
  const from = periodStart('6m', today);
  await waitFor(() => expect(calls.some((c) => c.url.includes(`/api/v2/weightentry/?ordering=date&date__gte=${from}`))).toBe(true));
});

it('opens the diary on the day of the bar clicked with the mouse', async () => {
  wger();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/informes']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const kcal = await screen.findByRole('region', { name: 'Kcal por día' });
  await waitFor(() => expect(within(kcal).getAllByText('1600 kcal').length).toBeGreaterThan(0));
  // jsdom has no layout: every click lands on the first bar (yesterday).
  await user.click(within(kcal).getByRole('img'));
  expect(await screen.findByRole('region', { name: 'Desayuno' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Informes' })).not.toBeInTheDocument();
});

it('opens on the period given in the URL', async () => {
  wger();
  await login('cliente1', '123456');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/informes?periodo=3m']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('button', { name: '3 meses' })).toHaveAttribute('aria-pressed', 'true');
});
