import { vi } from 'vitest';
import { login, logout } from '../api/auth';
import { api, flushOutbox, type Page } from '../api/client';
import { outbox } from '../api/offline';
import { searchIngredients, updateGoals } from '../api/nutrition';
import { deletePhoto, saveDailyCheck } from '../api/wellbeing';
import { page } from './fakeWger';

const plan = { id: 'plan-1', description: 'Dieta', only_logging: false, goal_energy: 2000, goal_protein: 150, goal_carbohydrates: 200, goal_fat: 60 };

function server() {
  const state = { down: false, busy: false, calls: [] as { method: string; url: string; body?: Record<string, unknown> }[] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = new URL(input, 'http://gt.test');
      const method = init.method ?? 'GET';
      const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      if (state.down) throw new TypeError('Failed to fetch');
      state.calls.push({ method, url: url.pathname + url.search, body });
      const json = (b: unknown, status = 200) =>
        new Response(status === 204 ? null : JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
      const p = url.pathname;
      if (p === '/allauth/app/v1/auth/login') return json({ meta: { access_token: 'A', refresh_token: 'R' } });
      if (p === '/api/v2/consent/') return json({ required_version: '2026-12', accepted_version: '2026-12', accepted: '2026-12-01T10:00:00Z' });
      if (state.busy && method === 'GET') return json({ detail: 'busy' }, 503);
      if (p === '/api/v2/nutritionplan/' && method === 'GET') return json(page([plan]));
      if (p === '/api/v2/nutritionplan/plan-1/' && method === 'PATCH') return json({ ...plan, ...body });
      if (p === '/api/v2/meal/' && method === 'POST') return json({ ...body, id: body!.id }, 201);
      if (p === '/api/v2/daily-check/7/' && method === 'PATCH') return json({ id: 7, date: '2026-12-22', ...body });
      if (p === '/api/v2/gallery/9/' && method === 'DELETE') return json(null, 204);
      const ingredient = (id: number) =>
        id === 1
          ? { id: 1, name: 'Yogur natural', energy: 60, protein: 3, carbohydrates: 5, fat: 1, translations: [{ language: 4, name: 'Yogur natural' }] }
          : { id: 2, name: 'Pollo', energy: 165, protein: 31, carbohydrates: 0, fat: 4, translations: [{ language: 4, name: 'Pechuga de pollo' }] };
      const dm = p.match(/^\/api\/v2\/ingredientinfo\/(\d+)\/$/);
      if (dm) return json(ingredient(Number(dm[1])));
      if (p === '/api/v2/ingredientinfo/' && method === 'GET') {
        const q = (url.searchParams.get('name__search') ?? '').toLowerCase();
        const all = [ingredient(1), ingredient(2)];
        return json(page(all.filter((a) => a.translations[0].name.toLowerCase().includes(q))));
      }
      return json({ detail: 'not found' }, 404);
    }),
  );
  return state;
}

beforeEach(() => {
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it('answers a kept GET from the copy when the server answers 5xx', async () => {
  const s = server();
  await login('cliente1', '123456');
  await api('/api/v2/nutritionplan/?limit=100');
  s.busy = true;
  expect((await api<Page<typeof plan>>('/api/v2/nutritionplan/?limit=100')).results).toEqual([plan]);
  s.busy = false;
});

it('queues a structural PATCH offline and sends it when the connection returns', async () => {
  const s = server();
  await login('cliente1', '123456');
  await api('/api/v2/nutritionplan/?limit=100');
  s.down = true;
  await updateGoals('plan-1', { energy: 2200, protein: 160, carbohydrates: 210, fat: 65 });
  expect(outbox().map((c) => `${c.method} ${c.collection}`)).toEqual(['PATCH nutritionplan']);
  s.down = false;
  expect(await flushOutbox()).toBe(1);
  expect(s.calls.at(-1)).toMatchObject({ method: 'PATCH', url: '/api/v2/nutritionplan/plan-1/' });
  expect(outbox()).toEqual([]);
});

it('queues a new meal offline with a client-made id and shows it as saved', async () => {
  const s = server();
  await login('cliente1', '123456');
  s.down = true;
  const meal = await api<{ id: string }>('/api/v2/meal/', {
    method: 'POST',
    body: JSON.stringify({ plan: 'plan-1', name: 'Comida guardada' }),
  });
  expect(meal.id).toBeTruthy();
  expect(outbox()).toHaveLength(1);
  s.down = false;
  expect(await flushOutbox()).toBe(1);
  expect(s.calls.at(-1)).toMatchObject({ method: 'POST', url: '/api/v2/meal/', body: expect.objectContaining({ id: meal.id }) });
});

it('queues a check-in edit and a photo deletion offline', async () => {
  const s = server();
  await login('cliente1', '123456');
  s.down = true;
  await saveDailyCheck('2026-12-22', { id: 7, date: '2026-12-22', sleep_hours: null, sleep_quality: null, mood: null, stress: null, water_ml: 0, notes: '' }, { mood: 4 });
  await deletePhoto(9);
  expect(outbox().map((c) => `${c.method} ${c.collection}`)).toEqual(['PATCH daily-check', 'DELETE gallery']);
  // Let the background flush the second write triggered fail while down.
  await new Promise((r) => setTimeout(r, 0));
  s.down = false;
  expect(await flushOutbox()).toBe(2);
  expect(outbox()).toEqual([]);
});

it('searches kept ingredients by name without a connection', async () => {
  const s = server();
  await login('cliente1', '123456');
  // Prime the copy with both foods' details.
  await api('/api/v2/ingredientinfo/1/');
  await api('/api/v2/ingredientinfo/2/');
  s.down = true;
  const found = await searchIngredients('pollo');
  expect(found.map((f) => f.name)).toEqual(['Pollo']);
});
