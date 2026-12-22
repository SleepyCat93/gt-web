import { expect, test, type Page } from '@playwright/test';
import { fakeWger, page as list, signIn } from './fakeWger';

const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 86400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const set = (exercise: number, entry: number) => ({
  slot_entry_id: entry, exercise, weight: '60', max_weight: null, repetitions: '8', max_repetitions: null, rir: null, rest: '90', text_repr_short: '', comment: '', type: 'normal',
});
const info = (id: number, name: string) => ({
  id, category: { id: 9, name: 'Legs' }, equipment: [], images: [], videos: [], muscles: [], muscles_secondary: [], license_author: null,
  translations: [{ language: 4, name, description: '' }],
});

/** A phone with one bar of signal: once `hang` is on, requests leave and no answer ever comes. */
async function gym(page: Page) {
  const state = { hang: false, hangReads: false, sessions: [] as Record<string, unknown>[], logs: [] as Record<string, unknown>[] };
  await fakeWger(page, {
    extra: (path, req) => {
      const post = req.method() === 'POST';
      if (path === '/api/v2/routine/') return { body: list([{ id: 86, name: 'Fuerza', description: '', created: '', start: day(-6), end: day(50), fit_in_week: true }]) };
      if (path === '/api/v2/routine/86/date-sequence-gym/')
        return { body: [{ iteration: 1, date: day(0), label: null, day: { id: 1, name: 'Pierna', description: '', is_rest: false }, slots: [{ comment: '', is_superset: false, exercises: [73], sets: [set(73, 543), set(73, 543), set(73, 543)] }] }] };
      if (path === '/api/v2/exerciseinfo/73/') return { body: info(73, 'Prensa') };
      const rows = path === '/api/v2/workoutsession/' ? state.sessions : path === '/api/v2/workoutlog/' ? state.logs : null;
      if (rows && post) {
        const row = { datetime_end: null, ...(req.postDataJSON() as Record<string, unknown>) };
        if (!rows.some((r) => r.id === row.id)) rows.push(row);
        return { status: 201, body: row };
      }
      if (rows && req.method() === 'GET') return { body: list(new URL(req.url()).searchParams.get('exercise') ? [] : rows) };
    },
  });
  // Tried before fakeWger's own route: the last one registered goes first.
  await page.route(/\/(api|allauth)\//, async (route) => {
    if (!state.hang && !(state.hangReads && route.request().method() === 'GET')) return route.fallback();
    await new Promise(() => undefined);
  });
  return state;
}

/** Wait until the service worker keeps every file of the build. */
const filesKept = (page: Page) =>
  page.waitForFunction(async () => {
    const files = document.querySelector('meta[name="app-files"]')!.getAttribute('content')!.split(' ');
    return (await Promise.all(files.map((f) => caches.match(f)))).every(Boolean);
  });

test('with one bar of signal the workout opens at once, ticks at once and sends later, without a word', async ({ page }) => {
  const server = await gym(page);
  await signIn(page);
  await page.goto('/ejercicios/entreno');
  await expect(page.getByRole('region', { name: 'Prensa' })).toBeVisible();

  server.hang = true;
  await page.reload();
  const card = page.getByRole('region', { name: 'Prensa' });
  await expect(card).toBeVisible({ timeout: 3_000 });
  await card.getByRole('button', { name: 'Hecha serie 1 de Prensa' }).click();
  await expect(card.getByRole('button', { name: 'Desmarcar serie 1 de Prensa' })).toBeVisible({ timeout: 1_000 });
  await card.getByRole('button', { name: 'Hecha serie 2 de Prensa' }).click();
  await expect(page.getByLabel('2 de 3 series')).toBeVisible({ timeout: 1_000 });
  await expect(page.getByRole('region', { name: 'Descanso' })).toBeVisible();
  // A second thought: untick the second one.
  await card.getByRole('button', { name: 'Desmarcar serie 2 de Prensa' }).click();
  await expect(page.getByLabel('1 de 3 series')).toBeVisible({ timeout: 1_000 });
  await expect(page.locator('.offline-strip')).toHaveCount(0);
  await expect(page.getByText(/sin señal|pendiente|enviar/i)).toHaveCount(0);
  expect(server.logs).toHaveLength(0);
});

test('losing the connection with the app open neither freezes a set nor a page', async ({ page, context }) => {
  const server = await gym(page);
  await signIn(page);
  await page.goto('/ejercicios/entreno');
  const card = page.getByRole('region', { name: 'Prensa' });
  await expect(card).toBeVisible();
  await page.goto('/ajustes');
  await expect(page.getByRole('heading', { name: 'Ajustes' }).first()).toBeAttached();

  await filesKept(page);

  await context.setOffline(true);
  server.hang = true;
  await page.locator('.bottomnav, .drawer-nav').getByRole('link', { name: /Ejercicios|Entreno/ }).locator('visible=true').first().click();
  await page.getByRole('link', { name: /Empezar entreno|Abrir el entreno|Seguir con el entreno/ }).click();
  await card.getByRole('button', { name: 'Hecha serie 1 de Prensa' }).click();
  await expect(card.getByRole('button', { name: 'Desmarcar serie 1 de Prensa' })).toBeVisible({ timeout: 1_000 });
  await expect(page.locator('.offline-strip')).toHaveCount(0);

  server.hang = false;
  await context.setOffline(false);
  await expect.poll(() => server.logs.length, { timeout: 5_000 }).toBe(1);
  expect(server.sessions).toHaveLength(1);
  await expect(card.getByRole('button', { name: 'Desmarcar serie 1 de Prensa' })).toBeVisible();
});

test('the app opens with no connection at all', async ({ page, context }) => {
  await gym(page);
  await signIn(page);
  await page.goto('/ejercicios/entreno');
  await expect(page.getByRole('region', { name: 'Prensa' })).toBeVisible();
  await filesKept(page);
  await context.setOffline(true);
  await page.goto('/ejercicios/entreno');
  await expect(page.getByRole('region', { name: 'Prensa' })).toBeVisible({ timeout: 5_000 });
});

test('sets sent by themselves stay ticked when the list of the day cannot be read again', async ({ page }) => {
  test.setTimeout(60_000);
  const server = await gym(page);
  await signIn(page);
  await page.goto('/ejercicios/entreno');
  const card = page.getByRole('region', { name: 'Prensa' });
  await expect(card).toBeVisible();

  // Two sets without an answer; then the signal is just enough to send them, not to read.
  server.hang = true;
  for (const n of [1, 2]) {
    await card.getByRole('button', { name: `Hecha serie ${n} de Prensa` }).click();
    await expect(card.getByRole('button', { name: `Desmarcar serie ${n} de Prensa` })).toBeVisible({ timeout: 20_000 });
  }
  server.hangReads = true;
  server.hang = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => server.logs.length, { timeout: 25_000 }).toBe(2);
  // Longer than any reading waits before settling for what is kept.
  await page.waitForTimeout(8_000);
  for (const n of [1, 2]) await expect(card.getByRole('button', { name: `Desmarcar serie ${n} de Prensa` })).toBeVisible();
  // Nor when the app is opened again.
  await page.reload();
  for (const n of [1, 2]) await expect(card.getByRole('button', { name: `Desmarcar serie ${n} de Prensa` })).toBeVisible({ timeout: 10_000 });
  expect(server.logs).toHaveLength(2);
});
