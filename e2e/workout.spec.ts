import { expect, test } from '@playwright/test';
import { fakeWger, page as list, signIn } from './fakeWger';

const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 86400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const today = day(0);
const routine = { id: 86, name: 'Fuerza', description: '', created: '', start: day(-6), end: day(50), fit_in_week: true };
const set = (exercise: number, entry: number, weight: string | null, extra = {}) => ({
  slot_entry_id: entry, exercise, weight, max_weight: null, repetitions: '8', max_repetitions: '10', rir: null, rest: '90', text_repr_short: '', comment: '', type: 'normal', ...extra,
});
const sequence = [
  {
    iteration: 1,
    date: today,
    label: null,
    day: { id: 1, name: 'Torso', description: '', is_rest: false },
    slots: [
      { comment: '', is_superset: false, exercises: [73], sets: [set(73, 543, '30', { type: 'warmup' }), set(73, 543, '60'), set(73, 543, '60')] },
      { comment: '', is_superset: false, exercises: [81], sets: [set(81, 544, '40'), set(81, 544, '40')] },
    ],
  },
];
const info = (id: number, name: string, equipment: string) => ({
  id,
  category: { id: 11, name: 'Chest' },
  equipment: [{ name: equipment }],
  images: [],
  videos: [],
  muscles: [],
  muscles_secondary: [],
  license_author: null,
  translations: [{ language: 4, name, description: '' }],
});
const lastWeek = new Date(Date.now() - 7 * 86400_000).toISOString();
const history = [
  { id: 'h1', exercise: 73, slot_entry: 543, repetitions: '8', weight: '57.5', weight_unit: 1, repetitions_unit: 1, date: lastWeek },
  { id: 'h2', exercise: 73, slot_entry: 543, repetitions: '7', weight: '57.5', weight_unit: 1, repetitions_unit: 1, date: lastWeek },
];

test('the workout is a table of sets that can be changed for today', async ({ page }, info_) => {
  const logs: unknown[] = [];
  await fakeWger(page, {
    extra: (path, req) => {
      const url = new URL(req.url());
      const method = req.method();
      if (path === '/api/v2/routine/') return { body: list([routine]) };
      if (path === '/api/v2/routine/86/date-sequence-gym/') return { body: sequence };
      if (path === '/api/v2/exerciseinfo/73/') return { body: info(73, 'Press de banca', 'Barbell') };
      if (path === '/api/v2/exerciseinfo/81/') return { body: info(81, 'Jalón al pecho', 'Cable machine') };
      if (path === '/api/v2/exerciseinfo/82/') return { body: info(82, 'Remo en polea', 'Cable machine') };
      if (path === '/api/v2/exerciseinfo/' && url.searchParams.get('category'))
        return { body: list([info(81, 'Jalón al pecho', 'Cable machine'), info(82, 'Remo en polea', 'Cable machine')]) };
      if (path === '/api/v2/workoutsession/' && method === 'POST') return { status: 201, body: { id: 'live', datetime_end: null } };
      if (path === '/api/v2/workoutlog/' && method === 'POST') {
        const l = { id: `l${logs.length + 1}`, date: new Date().toISOString(), ...req.postDataJSON() };
        logs.push(l);
        return { status: 201, body: l };
      }
      if (path === '/api/v2/workoutlog/') {
        const ex = url.searchParams.get('exercise');
        return { body: list(ex ? history.filter((h) => h.exercise === Number(ex)) : logs) };
      }
    },
  });
  await signIn(page);
  await page.goto('/ejercicios/entreno');

  const bench = page.getByRole('region', { name: 'Press de banca' });
  await expect(bench.getByLabel('Kg serie 2 de Press de banca')).toHaveValue('60');
  await bench.getByRole('button', { name: 'Hecha serie 2 de Press de banca' }).click();
  await expect(page.getByRole('region', { name: 'Descanso' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Nuevo récord de peso');
  // A strip at the top, never a panel over the sets.
  const record = (await page.getByRole('status').boundingBox())!;
  expect(record.height).toBeLessThan(100);
  expect(record.y).toBeLessThan(40);
  await page.screenshot({ path: `test-results/entreno-lista-${info_.project.name}.png`, fullPage: true });

  // The lat machine is taken: do the row instead.
  await page.getByRole('button', { name: 'Opciones de Jalón al pecho' }).click();
  await page.screenshot({ path: `test-results/entreno-opciones-${info_.project.name}.png` });
  await page.getByRole('button', { name: '🔄 Cambiar por otro ejercicio' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Remo en polea/ }).click();
  await expect(page.getByRole('region', { name: 'Remo en polea' })).toContainText('Cambiado hoy');
  await page.getByRole('button', { name: 'Paso a paso' }).click();
  await page.getByRole('button', { name: 'Saltar descanso' }).click();
  await expect(page.getByRole('region', { name: 'Serie actual' })).toBeVisible();
  await page.screenshot({ path: `test-results/entreno-guiado-${info_.project.name}.png` });
});

test('without signal the workout opens from the copy and sets go out later by themselves', async ({ page }, info_) => {
  const logs: Record<string, unknown>[] = [];
  await fakeWger(page, {
    extra: (path, req) => {
      const url = new URL(req.url());
      const method = req.method();
      if (path === '/api/v2/routine/') return { body: list([routine]) };
      if (path === '/api/v2/routine/86/date-sequence-gym/') return { body: sequence };
      if (path === '/api/v2/exerciseinfo/73/') return { body: info(73, 'Press de banca', 'Barbell') };
      if (path === '/api/v2/exerciseinfo/81/') return { body: info(81, 'Jalón al pecho', 'Cable machine') };
      if (path === '/api/v2/workoutsession/' && method === 'POST') return { status: 201, body: { datetime_end: null, ...req.postDataJSON() } };
      if (path === '/api/v2/workoutlog/' && method === 'POST') {
        const l = { date: new Date().toISOString(), ...req.postDataJSON() };
        logs.push(l);
        return { status: 201, body: l };
      }
      if (path === '/api/v2/workoutlog/') {
        const ex = url.searchParams.get('exercise');
        return { body: list(ex ? history.filter((h) => h.exercise === Number(ex)) : logs) };
      }
    },
  });
  await signIn(page);
  await page.goto('/ejercicios/entreno');
  await expect(page.getByRole('region', { name: 'Press de banca' }).getByLabel('Kg serie 2 de Press de banca')).toHaveValue('60');

  // In the gym: the server cannot be reached. The page is opened again from scratch.
  await page.route('**/api/**', (r) => r.abort('internetdisconnected'));
  await page.route('**/allauth/**', (r) => r.abort('internetdisconnected'));
  await page.reload();
  const bench = page.getByRole('region', { name: 'Press de banca' });
  await expect(bench.getByLabel('Kg serie 2 de Press de banca')).toHaveValue('60');
  await bench.getByRole('button', { name: 'Hecha serie 2 de Press de banca' }).click();
  await expect(bench.getByRole('button', { name: 'Desmarcar serie 2 de Press de banca' })).toBeVisible();
  await expect(page.getByText(/sin señal|pendiente|enviar/i)).toHaveCount(0);
  await page.screenshot({ path: `test-results/entreno-sin-senal-${info_.project.name}.png`, fullPage: true });
  expect(logs).toHaveLength(0);

  // Signal again.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await fakeWger(page, {
    extra: (path, req) => {
      if (path === '/api/v2/workoutsession/' && req.method() === 'POST') return { status: 201, body: { datetime_end: null, ...req.postDataJSON() } };
      if (path === '/api/v2/workoutlog/' && req.method() === 'POST') {
        const l = { date: new Date().toISOString(), ...req.postDataJSON() };
        logs.push(l);
        return { status: 201, body: l };
      }
      if (path === '/api/v2/routine/') return { body: list([routine]) };
      if (path === '/api/v2/routine/86/date-sequence-gym/') return { body: sequence };
      if (path === '/api/v2/exerciseinfo/73/') return { body: info(73, 'Press de banca', 'Barbell') };
      if (path === '/api/v2/exerciseinfo/81/') return { body: info(81, 'Jalón al pecho', 'Cable machine') };
      if (path === '/api/v2/workoutlog/') return { body: list(logs) };
    },
  });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => logs.length).toBe(1);
  expect(logs[0]).toMatchObject({ exercise: 73, slot_entry: 543, weight: 60 });
});
