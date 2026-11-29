import { login, logout, hasSession } from '../api/auth';
import { api } from '../api/client';
import { ensureDiary, MEAL_NAMES } from '../api/nutrition';
import { fakeFetch, page } from './fakeWger';

beforeEach(() => {
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('auth', () => {
  it('logs in by username and sends the bearer token', async () => {
    const calls = fakeFetch((url) => {
      if (url.pathname === '/allauth/app/v1/auth/login')
        return { body: { meta: { access_token: 'A1', refresh_token: 'R1' } } };
      if (url.pathname === '/api/v2/ping/') return { body: { ok: true } };
    });
    await login('cliente1', '123456');
    expect(calls[0].body).toEqual({ username: 'cliente1', password: '123456' });
    expect(hasSession()).toBe(true);
    await api('/api/v2/ping/');
    expect(calls[1].auth).toBe('Bearer A1');
  });

  it('logs in by email', async () => {
    const calls = fakeFetch(() => ({ body: { meta: { access_token: 'A', refresh_token: 'R' } } }));
    await login('a@b.es', 'x');
    expect(calls[0].body).toEqual({ email: 'a@b.es', password: 'x' });
  });

  it('rejects wrong credentials', async () => {
    fakeFetch(() => ({ status: 400, body: { errors: [] } }));
    await expect(login('x', 'y')).rejects.toThrow('Usuario o contraseña incorrectos');
    expect(hasSession()).toBe(false);
  });

  it('refreshes once on 401 and retries with the rotated token', async () => {
    let first = true;
    const calls = fakeFetch((url, init) => {
      if (url.pathname === '/allauth/app/v1/auth/login')
        return { body: { meta: { access_token: 'OLD', refresh_token: 'R1' } } };
      if (url.pathname === '/allauth/app/v1/tokens/refresh')
        return { body: { data: { access_token: 'NEW', refresh_token: 'R2' } } };
      const auth = (init.headers as Record<string, string>).Authorization;
      if (first && auth === 'Bearer OLD') {
        first = false;
        return { status: 401 };
      }
      return { body: { ok: auth } };
    });
    await login('u', 'p');
    expect(await api('/api/v2/thing/')).toEqual({ ok: 'Bearer NEW' });
    expect(calls.find((c) => c.url === '/allauth/app/v1/tokens/refresh')?.body).toEqual({ refresh_token: 'R1' });
    expect(localStorage.getItem('gt.refresh')).toBe('R2');
  });
});

describe('ensureDiary', () => {
  it('creates the hidden plan and the four meals the first time', async () => {
    let nextMeal = 10;
    const calls = fakeFetch((url, init) => {
      if (url.pathname === '/api/v2/nutritionplan/' && !init.method) return { body: page([]) };
      if (url.pathname === '/api/v2/nutritionplan/') return { body: { id: 7, description: 'Diario GT', only_logging: true } };
      if (url.pathname === '/api/v2/meal/' && !init.method) return { body: page([]) };
      if (url.pathname === '/api/v2/meal/') {
        const b = JSON.parse(String(init.body));
        return { body: { id: nextMeal++, ...b } };
      }
    });
    const diary = await ensureDiary();
    expect(diary.planId).toBe(7);
    expect(diary.meals.map((m) => m.name)).toEqual([...MEAL_NAMES]);
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/nutritionplan/')?.body).toEqual({
      description: 'Diario GT',
      only_logging: true,
    });
  });

  it('reuses an existing plan and meals', async () => {
    const calls = fakeFetch((url) => {
      if (url.pathname === '/api/v2/nutritionplan/')
        return { body: page([{ id: 3, description: 'Otro', only_logging: false }, { id: 7, description: 'Diario GT', only_logging: true }]) };
      if (url.pathname === '/api/v2/meal/')
        return { body: page(MEAL_NAMES.map((name, i) => ({ id: i + 1, plan: 7, order: i + 1, name }))) };
    });
    const diary = await ensureDiary();
    expect(diary.planId).toBe(7);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});
