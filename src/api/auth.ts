/**
 * Sign-in against wger's allauth "app" API (JWT). The access token lives in
 * memory only; the refresh token is kept in localStorage so a reload stays
 * signed in. Tokens rotate on every refresh.
 */
const REFRESH_KEY = 'gt.refresh';

let accessToken: string | null = null;
let refreshing: Promise<string | null> | null = null;

export class AuthError extends Error {}

function readRefresh(): string | null {
  try {
    return localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

function writeRefresh(token: string | null) {
  try {
    if (token) localStorage.setItem(REFRESH_KEY, token);
    else localStorage.removeItem(REFRESH_KEY);
  } catch {
    // Private mode: stay signed in for this tab only.
  }
}

interface TokenPair {
  access_token?: string;
  refresh_token?: string;
}

function pickTokens(body: unknown): TokenPair {
  const b = body as { meta?: TokenPair; data?: TokenPair } | null;
  return {
    access_token: b?.meta?.access_token ?? b?.data?.access_token,
    refresh_token: b?.meta?.refresh_token ?? b?.data?.refresh_token,
  };
}

export async function login(username: string, password: string): Promise<void> {
  const field = username.includes('@') ? 'email' : 'username';
  const res = await fetch('/allauth/app/v1/auth/login', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ [field]: username, password }),
  });
  const body: unknown = await res.json().catch(() => null);
  const tokens = pickTokens(body);
  if (!res.ok || !tokens.access_token) {
    throw new AuthError('Usuario o contraseña incorrectos');
  }
  accessToken = tokens.access_token;
  writeRefresh(tokens.refresh_token ?? null);
}

export function logout() {
  accessToken = null;
  writeRefresh(null);
}

export function hasSession(): boolean {
  return accessToken !== null || readRefresh() !== null;
}

/** Get a new access token with the stored refresh token (one request at a time). */
export function refreshAccess(): Promise<string | null> {
  if (refreshing) return refreshing;
  const refresh = readRefresh();
  if (!refresh) return Promise.resolve(null);
  refreshing = (async () => {
    try {
      const res = await fetch('/allauth/app/v1/tokens/refresh', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (!res.ok) {
        logout();
        return null;
      }
      const tokens = pickTokens(await res.json());
      accessToken = tokens.access_token ?? null;
      if (tokens.refresh_token) writeRefresh(tokens.refresh_token);
      return accessToken;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function getAccess(): Promise<string | null> {
  return accessToken ?? refreshAccess();
}
