import { login, logout, hasSession } from '../api/auth';
import { setActingAs } from '../api/acting';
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
    // calls[0] asks for the login challenge (404 here: the check is off).
    expect(calls[0].url).toBe('/api/v2/login-challenge/');
    expect(calls[1].body).toEqual({ username: 'cliente1', password: '123456' });
    expect(hasSession()).toBe(true);
    await api('/api/v2/ping/');
    expect(calls[2].auth).toBe('Bearer A1');
  });

  it("never sends cookies, so wger's web session cannot trigger CSRF", async () => {
    fakeFetch(() => ({ body: { meta: { access_token: 'A', refresh_token: 'R' } } }));
    await login('u', 'p');
    await api('/api/v2/x/');
    for (const call of vi.mocked(fetch).mock.calls) expect(call[1]?.credentials).toBe('omit');
  });

  it('sends the app key on every request only when the APK is built with one', async () => {
    fakeFetch(() => ({ body: { meta: { access_token: 'A', refresh_token: 'R' } } }));
    await login('u', 'p');
    await api('/api/v2/x/');
    for (const call of vi.mocked(fetch).mock.calls)
      expect((call[1]?.headers as Record<string, string>)['X-GT-App']).toBeUndefined();

    vi.stubEnv('VITE_APP_KEY', 'k1');
    try {
      logout();
      fakeFetch(() => ({ body: { meta: { access_token: 'A', refresh_token: 'R' } } }));
      await login('u', 'p');
      await api('/api/v2/x/');
      const sent = vi.mocked(fetch).mock.calls;
      expect(sent).toHaveLength(3);
      for (const call of sent) expect((call[1]?.headers as Record<string, string>)['X-GT-App']).toBe('k1');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('logs in by email', async () => {
    const calls = fakeFetch(() => ({ body: { meta: { access_token: 'A', refresh_token: 'R' } } }));
    await login('a@b.es', 'x');
    expect(calls[1].body).toEqual({ email: 'a@b.es', password: 'x' });
  });

  it('solves the login challenge and sends the solution with the login', async () => {
    const salt = 's?expires=9999999999';
    const digest = async (t: string) =>
      Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
    const challenge = { algorithm: 'SHA-256', challenge: await digest(`${salt}7`), maxnumber: 50, salt, signature: 'sig' };
    fakeFetch((url) => {
      if (url.pathname === '/api/v2/login-challenge/') return { body: challenge };
      return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    });
    await login('u', 'p');
    const sent = vi.mocked(fetch).mock.calls[1][1]?.headers as Record<string, string>;
    expect(JSON.parse(atob(sent['X-Altcha'])).number).toBe(7);
  });

  it('tells a lockout and a server error apart from a wrong password', async () => {
    fakeFetch(() => ({ status: 429, body: {} }));
    await expect(login('x', 'y')).rejects.toThrow('Demasiados intentos');
    fakeFetch(() => ({ status: 502, body: {} }));
    await expect(login('x', 'y')).rejects.toThrow('No se puede conectar con el servidor');
  });

  it('tells the lockouts of django-axes, allauth and the gateway as too many attempts', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Account locked: too many login attempts.', { status: 429 })));
    await expect(login('x', 'y')).rejects.toThrow('Demasiados intentos');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>429 Too Many Requests</html>', { status: 429 })));
    await expect(login('x', 'y')).rejects.toThrow('Demasiados intentos');
    fakeFetch(() => ({ status: 400, body: { status: 400, errors: [{ code: 'too_many_login_attempts' }] } }));
    await expect(login('x', 'y')).rejects.toThrow('Demasiados intentos');
  });

  it('treats a non-JSON (proxy) error page as no connection', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Bad Gateway</html>', { status: 400 })));
    await expect(login('x', 'y')).rejects.toThrow('No se puede conectar con el servidor');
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

  it('refreshes when wger says the token expired (403 token_not_valid)', async () => {
    let first = true;
    fakeFetch((url, init) => {
      if (url.pathname === '/allauth/app/v1/auth/login')
        return { body: { meta: { access_token: 'OLD', refresh_token: 'R1' } } };
      if (url.pathname === '/allauth/app/v1/tokens/refresh')
        return { body: { data: { access_token: 'NEW', refresh_token: 'R2' } } };
      const auth = (init.headers as Record<string, string>).Authorization;
      if (first && auth === 'Bearer OLD') {
        first = false;
        return { status: 403, body: { detail: 'Given token not valid for any token type', code: 'token_not_valid' } };
      }
      return { body: { ok: auth } };
    });
    await login('u', 'p');
    expect(await api('/api/v2/thing/')).toEqual({ ok: 'Bearer NEW' });
  });

  it('does not refresh on a plain 403', async () => {
    const calls = fakeFetch((url) => {
      if (url.pathname === '/allauth/app/v1/auth/login')
        return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
      return { status: 403, body: { detail: 'You do not have permission' } };
    });
    await login('u', 'p');
    await expect(api('/api/v2/thing/')).rejects.toMatchObject({ status: 403 });
    expect(calls.some((c) => c.url.includes('tokens/refresh'))).toBe(false);
  });
});

describe('ensureDiary', () => {
  it('creates the hidden plan and the four meals the first time', async () => {
    let nextMeal = 10;
    const newId = () => `meal-${nextMeal++}`;
    const calls = fakeFetch((url, init) => {
      if (url.pathname === '/api/v2/nutritionplan/' && !init.method) return { body: page([]) };
      if (url.pathname === '/api/v2/nutritionplan/') return { body: { id: 'plan-uuid', description: 'Diario GT', only_logging: true } };
      if (url.pathname === '/api/v2/meal/' && !init.method) return { body: page([]) };
      if (url.pathname === '/api/v2/meal/') {
        const b = JSON.parse(String(init.body));
        return { body: { id: newId(), ...b } };
      }
    });
    const diary = await ensureDiary();
    expect(diary.planId).toBe('plan-uuid');
    expect(diary.meals.map((m) => m.name)).toEqual([...MEAL_NAMES]);
    // wger's meal API takes a time, not an order.
    expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/v2/meal/').map((c) => c.body)).toEqual([
      { plan: 'plan-uuid', name: 'Desayuno', time: '08:00' },
      { plan: 'plan-uuid', name: 'Comida', time: '14:00' },
      { plan: 'plan-uuid', name: 'Merienda', time: '18:00' },
      { plan: 'plan-uuid', name: 'Cena', time: '21:00' },
    ]);
    expect(calls.find((c) => c.method === 'POST' && c.url === '/api/v2/nutritionplan/')?.body).toEqual({
      description: 'Diario GT',
      only_logging: true,
    });
  });

  it('reuses an existing plan and meals', async () => {
    const calls = fakeFetch((url) => {
      if (url.pathname === '/api/v2/nutritionplan/')
        return { body: page([{ id: 'p3', description: 'Otro', only_logging: false }, { id: 'p7', description: 'Diario GT', only_logging: true }]) };
      if (url.pathname === '/api/v2/meal/')
        return { body: page(MEAL_NAMES.map((name, i) => ({ id: `m${i}`, plan: 'p7', name, time: null }))) };
    });
    const diary = await ensureDiary();
    expect(diary.planId).toBe('p7');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});

describe('email code for trainers', () => {
  it('asks for the code, then sends it with the next login', async () => {
    let n = 0;
    const calls = fakeFetch((url) => {
      if (url.pathname !== '/allauth/app/v1/auth/login') return undefined;
      n += 1;
      if (n === 1) return { status: 400, body: { errors: [{ code: 'email_code_required' }] } };
      return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    });
    const { CodeRequiredError } = await import('../api/auth');
    await expect(login('coach', 'pw')).rejects.toBeInstanceOf(CodeRequiredError);
    await login('coach', 'pw', '123456');
    const sent = vi.mocked(fetch).mock.calls.at(-1)?.[1]?.headers as Record<string, string>;
    expect(sent['X-Login-Code']).toBe('123456');
    expect(calls.at(-1)?.body).toEqual({ username: 'coach', password: 'pw' });
  });

  it('explains a wrong code', async () => {
    fakeFetch(() => ({ status: 400, body: { errors: [{ code: 'email_code_invalid' }] } }));
    await expect(login('coach', 'pw', '000000')).rejects.toThrow('Código incorrecto');
  });
});

describe('acting as a client', () => {
  it('sends the client a request names in a Headers object, not the selected one', async () => {
    const calls = fakeFetch((url) => {
      if (url.pathname === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
      if (url.pathname === '/api/v2/weightentry/') return { body: page([]) };
    });
    await login('entrenador', 'x');
    setActingAs({ id: 3, name: 'Ana' });
    try {
      await api('/api/v2/weightentry/', { headers: new Headers({ 'X-Act-As-User': '7' }) });
    } finally {
      setActingAs(null);
    }
    const sent = vi.mocked(fetch).mock.calls.at(-1)![1]!.headers as Record<string, string>;
    expect(calls.at(-1)!.url).toBe('/api/v2/weightentry/');
    // One value only, whatever the case of its name: never «3, 7».
    expect(Object.entries(sent).filter(([k]) => k.toLowerCase() === 'x-act-as-user').map(([, v]) => v)).toEqual(['7']);
  });
});
