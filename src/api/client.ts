import { AuthError, getAccess, refreshAccess } from './auth';

/** A non-2xx answer from wger, with its status and JSON body when there is one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    path: string,
    readonly body: unknown,
  ) {
    super(`Error ${status} en ${path}`);
  }
}

export interface Page<T> {
  count: number;
  next: string | null;
  results: T[];
}

/** JSON request to the wger REST API, retrying once after a token refresh. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = (token: string | null) =>
    fetch(path, {
      ...init,
      // Never send wger's session cookie: with it DRF uses session auth and demands CSRF.
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });

  let res = await send(await getAccess());
  if (res.status === 401) {
    const fresh = await refreshAccess();
    if (!fresh) throw new AuthError('Sesión caducada');
    res = await send(fresh);
  }
  if (res.status === 401) throw new AuthError('Sesión caducada');
  if (!res.ok) throw new ApiError(res.status, path, await res.json().catch(() => null));
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
