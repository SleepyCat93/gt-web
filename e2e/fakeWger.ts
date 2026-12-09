import type { Page, Request } from '@playwright/test';

/** One answer of the fake server. */
export interface Reply {
  status?: number;
  body?: unknown;
}

export interface Call {
  method: string;
  path: string;
  auth?: string;
  actAs?: string;
}

export const page = <T>(results: T[]) => ({ count: results.length, next: null, results });

export interface FakeOptions {
  /** The signed-in user's profile. */
  username?: string;
  /** Clients assigned to this user (makes them a trainer). */
  clients?: { id: number; client: number; client_username: string; client_name?: string }[];
  /** Extra answers, tried before the defaults. */
  extra?: (path: string, req: Request) => Reply | undefined;
}

/**
 * A tiny in-browser wger: every /api/ and /allauth/ request of the page is
 * answered here, and recorded in the returned list.
 */
export async function fakeWger(p: Page, opts: FakeOptions = {}): Promise<Call[]> {
  const username = opts.username ?? 'cliente1';
  const calls: Call[] = [];
  await p.addInitScript((name) => {
    // Already welcomed: the tests start on the app itself.
    localStorage.setItem(`gt.welcomed.${name}`, '1');
  }, username);

  const answer = (path: string, req: Request): Reply => {
    const method = req.method();
    const extra = opts.extra?.(path, req);
    if (extra) return extra;
    if (path === '/allauth/app/v1/auth/login' && method === 'POST')
      return { body: { status: 200, meta: { access_token: 'ACCESS', refresh_token: 'REFRESH' } } };
    if (path === '/allauth/app/v1/tokens/refresh')
      return { body: { status: 200, data: { access_token: 'ACCESS2', refresh_token: 'REFRESH2' } } };
    if (path === '/allauth/app/v1/auth/session' && method === 'DELETE') return { status: 401, body: { status: 401 } };
    if (path === '/api/v2/userprofile/')
      return { body: { username, email: `${username}@example.test`, birthdate: null, height: null, gender: null, time_zone: 'Europe/Madrid' } };
    if (path === '/api/v2/language/') return { body: page([{ id: 4, short_name: 'es' }]) };
    if (path === '/api/v2/trainer-client/') return opts.clients ? { body: page(opts.clients) } : { status: 403, body: {} };
    if (path === '/api/v2/gym-member/') return { status: 403, body: {} };
    if (path === '/api/v2/nutritionplan/')
      return { body: page([{ id: 1, description: 'Diario GT', only_logging: true }]) };
    if (method === 'GET') return { body: page([]) };
    return { status: 404, body: { detail: 'not found' } };
  };

  await p.route(/\/(api|allauth)\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const headers = req.headers();
    calls.push({ method: req.method(), path: url.pathname, auth: headers.authorization, actAs: headers['x-act-as-user'] });
    const reply = answer(url.pathname, req);
    await route.fulfill({
      status: reply.status ?? 200,
      contentType: 'application/json',
      body: reply.status === 204 ? '' : JSON.stringify(reply.body ?? {}),
    });
  });
  return calls;
}

/** Sign in through the login form. */
export async function signIn(p: Page, username = 'cliente1') {
  await p.goto('/login');
  await p.getByLabel('Usuario o email').fill(username);
  await p.getByLabel('Contraseña').fill('una-contraseña-larga');
  await p.getByRole('button', { name: 'Entrar' }).click();
  await p.waitForURL((url) => url.pathname === '/');
}

/** Open a section from the menu (a drawer on phones, always shown on computers). */
export async function openSection(p: Page, name: string) {
  // Below 1024 px the menu is a drawer behind ☰.
  if ((p.viewportSize()?.width ?? 0) < 1024) await p.getByRole('button', { name: 'Abrir menú' }).click();
  await p.getByRole('complementary', { name: 'Menú' }).getByRole('link', { name }).click();
}
