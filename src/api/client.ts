import { appHeaders, serverPath, serverUrl } from './server';
import { AuthError, getAccess, refreshAccess } from './auth';
import { getActingAs } from './acting';
import { netFetch, TIMEOUT_MS, UPLOAD_TIMEOUT_MS, VIDEO_UPLOAD_TIMEOUT_MS } from './net';

/** Requests that are always the trainer's own, never the client's. */
const OWN_PATHS = ['/api/v2/trainer-client/', '/api/v2/consent/', '/api/v2/processor-agreement/', '/api/v2/account-delete/'];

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

/**
 * True when wger refused the access token. It answers 401 without one, but
 * 403 with code "token_not_valid" when it has expired (it lasts 5 minutes).
 */
async function tokenRejected(res: Response): Promise<boolean> {
  if (res.status === 401) return true;
  if (res.status !== 403) return false;
  const body = (await res.clone().json().catch(() => null)) as { code?: string } | null;
  return body?.code === 'token_not_valid';
}

/** A request to wger with the user's token, retrying once after a token refresh. */
async function send(path: string, init: RequestInit, own: boolean, json: boolean): Promise<Response> {
  const acting = own || OWN_PATHS.some((p) => path.startsWith(p)) ? null : getActingAs();
  const ms =
    init.body instanceof FormData
      ? init.body.has('video')
        ? VIDEO_UPLOAD_TIMEOUT_MS
        : UPLOAD_TIMEOUT_MS
      : TIMEOUT_MS;
  const go = (token: string | null) =>
    netFetch(serverUrl(path), {
      ...init,
      // Never send wger's session cookie: with it DRF uses session auth and demands CSRF.
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        ...appHeaders(),
        ...(json && init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(acting ? { 'X-Act-As-User': String(acting.id) } : {}),
        ...init.headers,
      },
    }, ms);

  let res = await go(await getAccess());
  if (await tokenRejected(res)) {
    const fresh = await refreshAccess();
    if (!fresh) throw new AuthError('Sesión caducada');
    res = await go(fresh);
  }
  if (await tokenRejected(res)) throw new AuthError('Sesión caducada');
  if (!res.ok) throw new ApiError(res.status, path, await res.json().catch(() => null));
  return res;
}

/**
 * JSON request to the wger REST API, retrying once after a token refresh.
 * `own` sends it as the signed-in user even while working as a client.
 */
export async function api<T>(path: string, init: RequestInit = {}, own = false): Promise<T> {
  const res = await send(path, init, own, true);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** A form upload (files): the browser sets its own Content-Type. */
export async function apiForm<T>(path: string, form: FormData, method = 'POST'): Promise<T> {
  return (await (await send(path, { method, body: form }, false, false)).json()) as T;
}

/** A file behind the user's token, such as a private photo. */
export async function apiBlob(path: string): Promise<Blob> {
  return (await send(path, {}, false, false)).blob();
}

/** GET every page of a list, following wger's `next` links (at most `max` pages). */
export async function apiAll<T>(path: string, max = 20): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = path;
  for (let i = 0; next && i < max; i++) {
    const page: Page<T> = await api<Page<T>>(next);
    out.push(...page.results);
    next = page.next ? serverPath(page.next) : null;
  }
  return out;
}

/**
 * Query string for log entries from local day `from` (inclusive) to `to`
 * (exclusive). wger's nutrition diary accepts datetime__gte/__lt but silently
 * ignores datetime__date__gte/__lt, so the bounds are local midnights as instants.
 */
export function instantRange(from: string, to: string): string {
  const at = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);
    return encodeURIComponent(new Date(y, m - 1, d).toISOString());
  };
  return `datetime__gte=${at(from)}&datetime__lt=${at(to)}`;
}
