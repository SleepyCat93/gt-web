import { expect, it } from 'vitest';
import type { WorkoutLog } from '../api/training';
import { oneRepMax, progressByExercise, volumeByGroup } from '../lib/progress';

const set = (exercise: number, date: string, reps: number, weight: number | null, extra: Partial<WorkoutLog> = {}): WorkoutLog => ({
  id: `${exercise}-${date}-${reps}-${weight}`,
  date: `${date}T10:00:00`,
  session: null,
  routine: 1,
  iteration: null,
  slot_entry: null,
  exercise,
  repetitions: reps,
  weight,
  repetitions_unit: 1,
  weight_unit: 1,
  ...extra,
});

it('estimates the 1RM only from 1 to 12 reps', () => {
  expect(oneRepMax(100, 1)).toBe(100);
  expect(oneRepMax(100, 10)).toBeCloseTo(133.33, 1);
  expect(oneRepMax(100, 15)).toBeNull();
  expect(oneRepMax(0, 5)).toBeNull();
});

it('finds the best set, the best 1RM per day and the longest hold', () => {
  const logs = [
    set(1, '2026-11-02', 10, 60),
    set(1, '2026-11-02', 8, 65),
    set(1, '2026-11-09', 5, 75),
    set(1, '2026-11-09', 20, 40),
    // 100 lb = 45.4 kg: lighter than 75 kg.
    set(1, '2026-11-16', 3, 100, { weight_unit: 2 }),
    set(2, '2026-11-02', 45, null, { repetitions_unit: 3 }),
    set(2, '2026-11-09', 2, null, { repetitions_unit: 4 }),
  ];
  const [bench, plank] = progressByExercise(logs, 'kg');
  expect(bench.exercise).toBe(1);
  expect(bench.days).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
  expect(bench.best).toEqual({ weight: 75, reps: 5, day: '2026-11-09' });
  expect(bench.max?.value).toBeCloseTo(87.5, 1);
  expect(bench.maxByDay.map((d) => d.day)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
  expect(bench.volume).toBeCloseTo(600 + 520 + 375 + 800 + 3 * 45.5, 0);
  expect(plank.best).toBeNull();
  expect(plank.longest).toBe(120);
});

it('adds sets and volume per muscle group', () => {
  const p = progressByExercise([set(1, '2026-11-02', 10, 50), set(2, '2026-11-02', 10, 20), set(2, '2026-11-03', 10, 20), set(3, '2026-11-03', 10, 10)], 'kg');
  const groups = volumeByGroup(p, (id) => (id === 3 ? null : id === 1 ? 'Pecho' : 'Espalda'));
  expect(groups).toEqual([
    { group: 'Espalda', sets: 2, volume: 400 },
    { group: 'Pecho', sets: 1, volume: 500 },
    { group: 'Sin grupo', sets: 1, volume: 100 },
  ]);
});

it('shows records per exercise and volume per group', async () => {
  const { render, screen, within } = await import('@testing-library/react');
  const { MemoryRouter } = await import('react-router-dom');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { default: App } = await import('../App');
  const { login, logout } = await import('../api/auth');
  const { fakeFetch, page } = await import('./fakeWger');
  const { dayString, addDays } = await import('../lib/date');
  logout();
  localStorage.clear();
  const d = addDays(dayString(), -3);
  fakeFetch((url) => {
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/language/') return { body: page([{ id: 4, short_name: 'es' }]) };
    if (p === '/api/v2/exerciseinfo/73/') return { body: { id: 73, category: { name: 'Chest' }, translations: [{ language: 4, name: 'Press de Banca' }] } };
    if (p === '/api/v2/workoutlog/') return { body: page([set(73, d, 5, 80), set(73, d, 10, 60)]) };
    if (p.startsWith('/api/v2/')) return { body: page([]) };
  });
  await login('cliente1', 'x');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/ejercicios/progreso']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const table = await screen.findByRole('region', { name: 'Por ejercicio' });
  expect(await within(table).findByText('Press de Banca')).toBeInTheDocument();
  expect(within(table).getByText('80 kg × 5')).toBeInTheDocument();
  expect(within(table).getByText('93,3 kg')).toBeInTheDocument();
  expect(await within(screen.getByRole('region', { name: 'Por grupo muscular' })).findByText('Pecho')).toBeInTheDocument();
});
