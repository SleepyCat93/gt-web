import { logError } from '../lib/errorLog';
import { appHeaders, serverPath, serverUrl } from './server';
import { AuthError, getAccess, refreshAccess } from './auth';
import { getActingAs } from './acting';
import { netFetch, OfflineError, TIMEOUT_MS, UPLOAD_TIMEOUT_MS, VIDEO_UPLOAD_TIMEOUT_MS } from './net';
import {
  dropFirst,
  enqueue,
  isNotFound,
  NOT_FOUND,
  isKept,
  isQueued,
  markTried,
  outbox,
  overlay,
  parsePath,
  recall,
  remember,
  withId,
  type QueuedChange,
} from './offline';
import { setConnection, setRefused } from './connection';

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

/** Who a request is made as: the client a trainer works as, or null for oneself. */
const actingFor = (path: string, own: boolean): number | null =>
  own || OWN_PATHS.some((p) => path.startsWith(p)) ? null : (getActingAs()?.id ?? null);

/**
 * The client a request names in its own `X-Act-As-User` header. The offline
 * copy is kept under it, not under whoever the app works as: the two answers
 * to the same path differ, and mixing them shows one account's data in the
 * other's screens.
 */
const headerActing = (init: RequestInit): number | null => {
  const named = Object.entries(ownHeaders(init.headers)).find(([k]) => k.toLowerCase() === 'x-act-as-user');
  const n = named ? Number(named[1]) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * A request's own headers as a plain object, whatever form they came in: a
 * `Headers` or a list of pairs too, which spreading would silently empty.
 */
function ownHeaders(h: HeadersInit | undefined): Record<string, string> {
  if (!h) return {};
  const out: Record<string, string> = {};
  if (Array.isArray(h)) h.forEach(([k, v]) => (out[k] = v));
  else if (typeof (h as Headers).forEach === 'function' && typeof (h as Headers).get === 'function')
    (h as Headers).forEach((v, k) => (out[k] = v));
  else Object.assign(out, h);
  return out;
}

/**
 * `base` with the request's own headers laid over it. Header names ignore
 * case, so one of them replaces a base header of the same name in another
 * case; left side by side, fetch would join the two values into one.
 */
function withOwnHeaders(base: Record<string, string>, own: HeadersInit | undefined): Record<string, string> {
  const out = { ...base };
  for (const [k, v] of Object.entries(ownHeaders(own))) {
    for (const b of Object.keys(out)) if (b.toLowerCase() === k.toLowerCase()) delete out[b];
    out[k] = v;
  }
  return out;
}

/** With a copy to fall back on, a weak signal is given up on sooner. */
const KEPT_TIMEOUT_MS = 6_000;

/** A request to wger with the user's token, retrying once after a token refresh. */
async function send(
  path: string,
  init: RequestInit,
  own: boolean,
  json: boolean,
  opts: { acting?: number | null; ms?: number } = {},
): Promise<Response> {
  const actingId = opts.acting !== undefined ? opts.acting : actingFor(path, own);
  const acting = actingId === null ? null : { id: actingId };
  const ms =
    opts.ms ??
    (init.body instanceof FormData
      ? init.body.has('video')
        ? VIDEO_UPLOAD_TIMEOUT_MS
        : UPLOAD_TIMEOUT_MS
      : TIMEOUT_MS);
  const go = (token: string | null) =>
    netFetch(serverUrl(path), {
      ...init,
      // Never send wger's session cookie: with it DRF uses session auth and demands CSRF.
      credentials: 'omit',
      headers: withOwnHeaders(
        {
          Accept: 'application/json',
          ...appHeaders(),
          ...(json && init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(acting ? { 'X-Act-As-User': String(acting.id) } : {}),
        },
        init.headers,
      ),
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
  const method = (init.method ?? 'GET').toUpperCase();
  const acting = headerActing(init) ?? actingFor(path, own);
  if (method === 'GET' && isKept(path)) return keptGet<T>(path, init, own, acting);
  if ((method === 'POST' || method === 'PATCH' || method === 'DELETE') && isQueued(path, method) && typeof init.body !== 'object')
    return queuedWrite<T>(path, init, own, acting, method);
  const res = await send(path, init, own, true);
  setConnection(true);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** A GET whose answer is kept: without a connection, the kept copy answers. */
async function keptGet<T>(path: string, init: RequestInit, own: boolean, acting: number | null): Promise<T> {
  const copy = recall(acting, path);
  try {
    const res = await send(path, init, own, true, copy === undefined ? {} : { ms: KEPT_TIMEOUT_MS });
    const data = res.status === 204 ? undefined : await res.json();
    remember(acting, path, data);
    setConnection(true);
    return overlay(acting, path, data) as T;
  } catch (e) {
    // A module this server lacks (404) is remembered as missing too.
    if (e instanceof ApiError && e.status === 404) remember(acting, path, NOT_FOUND);
    // A kept copy also answers when the server is busy or down (429/5xx):
    // the user is not in a gym for that, but the data is the same. Not for
    // text searches: a failed search must stay visible, not hide behind
    // stale results (a lost connection still answers from the copy).
    const transient = e instanceof ApiError && (e.status === 429 || e.status >= 500) && !path.includes('__search');
    if (!(e instanceof OfflineError) && !transient) throw e;
    setConnection(false);
    if (copy === undefined) throw e;
    if (isNotFound(copy)) throw new ApiError(404, path, null);
    const data = overlay(acting, path, copy);
    if (data === undefined) throw new ApiError(404, path, null);
    return data as T;
  }
}

/**
 * Saving a set, a session or a diary entry. Without a connection (or while
 * earlier changes still wait) it joins the queue and answers as if saved.
 */
async function queuedWrite<T>(
  path: string,
  init: RequestInit,
  own: boolean,
  acting: number | null,
  method: 'POST' | 'PATCH' | 'DELETE',
): Promise<T> {
  const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  // The three UUID collections carry a client-made id on every attempt, so a
  // retry after a dropped connection reuses it and cannot duplicate. The
  // structural collections get one only when the change is actually queued:
  // online writes go out exactly as the caller built them.
  const uuidCollection = ['workoutsession', 'workoutlog', 'nutritiondiary'].includes(parsePath(path)?.collection ?? '');
  const attemptBody = method === 'POST' && uuidCollection ? withId(body) : body;
  const queuedBody = () => (method === 'POST' && !uuidCollection ? withId(body) : attemptBody);
  if (outbox().length || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    // Known offline: queue at once instead of waiting for the attempt to time out.
    const result = enqueue(acting, path, method, queuedBody());
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConnection(false);
    } else {
      void flushOutbox();
    }
    return result as T;
  }
  try {
    const res = await send(path, { ...init, body: method === 'DELETE' ? undefined : JSON.stringify(attemptBody) }, own, true);
    setConnection(true);
    return (res.status === 204 ? undefined : await res.json()) as T;
  } catch (e) {
    // Only a lost connection queues the change. A 429/5xx must still throw:
    // multi-step saves (import a diet, create a saved meal) roll back on
    // failure, and a silently queued half-save would break that.
    if (!(e instanceof OfflineError)) throw e;
    setConnection(false);
    const result = enqueue(acting, path, method, queuedBody());
    // It may have reached the server before the connection dropped.
    const last = outbox().at(-1);
    if (last && method === 'POST') markTried(last.n);
    return result as T;
  }
}

const pathOf = (c: QueuedChange) =>
  c.method === 'POST' ? `/api/v2/${c.collection}/` : `/api/v2/${c.collection}/${encodeURIComponent(c.id)}/`;

let flushing: Promise<number> | null = null;
let afterSend: (() => void) | null = null;

/**
 * Send the queue whenever there may be a connection again: when the phone
 * says so, when the app comes back to the screen, and every 20 seconds while
 * something waits. `onSent` refreshes what is on screen.
 */
export function startOutboxSync(onSent: () => void): () => void {
  afterSend = onSent;
  const onVisible = () => {
    if (document.visibilityState === 'visible') run();
  };
  const run = () => {
    if (outbox().length) void flushOutbox();
  };
  window.addEventListener('online', run);
  document.addEventListener('visibilitychange', onVisible);
  const timer = window.setInterval(run, 20_000);
  run();
  // main.tsx starts this once for the whole app; the cleanup keeps it safe
  // if it is ever mounted from a component instead.
  return () => {
    window.removeEventListener('online', run);
    document.removeEventListener('visibilitychange', onVisible);
    window.clearInterval(timer);
    if (afterSend === onSent) afterSend = null;
  };
}

/**
 * Send the queue, oldest first. Stops at the first change the server cannot
 * take now (no connection, the server down); a change it refuses for good
 * is dropped. Returns how many went out.
 */
export function flushOutbox(): Promise<number> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    try {
      for (let c = outbox()[0]; c; c = outbox()[0]) {
        markTried(c.n);
        try {
          await send(
            pathOf(c),
            { method: c.method, body: c.method === 'DELETE' ? undefined : JSON.stringify(c.body) },
            false,
            true,
            { acting: c.acting },
          );
          setConnection(true);
        } catch (e) {
          if (e instanceof OfflineError) {
            setConnection(false);
            break;
          }
          if (!(e instanceof ApiError) || e.status >= 500 || e.status === 429) break;
          const already = c.method === 'POST' && e.status === 400 && !!e.body && typeof e.body === 'object' && 'id' in e.body;
          const gone = c.method !== 'POST' && e.status === 404;
          if (!already && !gone) {
            logError(new Error(`No se pudo enviar un cambio guardado sin conexión (${e.status} en ${c.collection})`));
            // It will never go out: say so instead of letting it vanish.
            setRefused('El servidor rechazó un cambio guardado sin conexión y no se ha guardado.');
          }
        }
        dropFirst(c.n);
        sent++;
      }
    } finally {
      flushing = null;
    }
    if (sent) afterSend?.();
    return sent;
  })();
  return flushing;
}

/** A form upload (files): the browser sets its own Content-Type. */
export async function apiForm<T>(path: string, form: FormData, method = 'POST'): Promise<T> {
  const res = await send(path, { method, body: form }, false, false);
  setConnection(true);
  return (await res.json()) as T;
}

/** A file behind the user's token, such as a private photo. */
export async function apiBlob(path: string): Promise<Blob> {
  const res = await send(path, {}, false, false);
  setConnection(true);
  return await res.blob();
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
export function instantRange(from: string, to: string, field = 'datetime'): string {
  const at = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);
    return encodeURIComponent(new Date(y, m - 1, d).toISOString());
  };
  return `${field}__gte=${at(from)}&${field}__lt=${at(to)}`;
}

/**
 * Query string for one local day of log entries. Never `__date=<day>`: wger
 * resolves that in the zone of the user's profile (the server's when none was
 * set), so food logged at 21:00 in Caracas counted for the next day in Madrid
 * and vanished from the day it was added to.
 */
export function dayInstantRange(day: string, field = 'datetime'): string {
  const [y, m, d] = day.split('-').map(Number);
  const next = new Date(y, m - 1, d + 1);
  const to = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
  return instantRange(day, to, field);
}
