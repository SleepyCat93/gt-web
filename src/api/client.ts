import { logError } from '../lib/errorLog';
import { appHeaders, serverPath, serverUrl } from './server';
import { AuthError, getAccess, refreshAccess } from './auth';
import { getActingAs } from './acting';
import { jsonOf, netFetch, OfflineError, TIMEOUT_MS, UPLOAD_TIMEOUT_MS, VIDEO_UPLOAD_TIMEOUT_MS } from './net';
import {
  applyToCopies,
  copyTime,
  dropFirst,
  enqueue,
  FORBIDDEN,
  hasCopies,
  isForbidden,
  isNotFound,
  NOT_FOUND,
  isKept,
  isQueued,
  layOver,
  markTried,
  offlineEpoch,
  outbox,
  overlay,
  parsePath,
  recall,
  remember,
  withId,
  type QueuedChange,
} from './offline';
import { setRefused } from './connection';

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
  const body = (await jsonOf(res.clone()).catch(() => null)) as { code?: string } | null;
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

/*
 * A weak signal is worse than none: requests leave and no answer comes, for
 * many seconds. So with something kept to show, nobody waits for the network
 * longer than GRACE_MS; the kept copy is shown and the answer, when it does
 * arrive, replaces it (see onLateAnswer). And while the connection is known
 * not to be `brisk` (also when the app has just been opened, before anything
 * is known) the copy is shown at once.
 */
const GRACE_MS = 1_200;
/** The wait when the copy may be behind what was just saved, or is only part of the answer. */
const KEPT_TIMEOUT_MS = 6_000;
/** Without a brisk connection, an answer this recent is not asked for again. */
const FRESH_MS = 30_000;
/** How long after a save an older copy is not trusted. */
const JUST_SAVED_MS = 60_000;
/** Sending what waits: repeating it is safe, so it is given longer than a screen would. */
const FLUSH_TIMEOUT_MS = 20_000;

/** The last answers came quickly. */
let brisk = false;
/** Orders requests and saves, to tell which answers were asked for before a save. */
let step = 0;
/** The last save sent directly, not through the queue. */
let lastSave = { step: 0, at: 0 };

const LATE = Symbol('late');
/** What `p` gives, or LATE after `ms`. */
async function within<T>(p: Promise<T>, ms: number): Promise<T | typeof LATE> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<typeof LATE>((r) => (timer = setTimeout(() => r(LATE), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

const offline = () => typeof navigator !== 'undefined' && !navigator.onLine;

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
  if (!res.ok) throw new ApiError(res.status, path, await jsonOf(res).catch(() => null));
  // A Wi-Fi's own sign-in page answering in the server's place.
  if (res.headers.get('Content-Type')?.startsWith('text/html')) throw new OfflineError();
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
  const data = res.status === 204 ? undefined : await jsonOf(res);
  if (method !== 'GET') {
    saved();
    // These answer a save with what a GET would: the copy is up to date at once.
    if (SINGLETONS.has(path)) remember(acting, path, data);
  }
  return data as T;
}

const SINGLETONS = new Set(['/api/v2/consent/', '/api/v2/processor-agreement/', '/api/v2/userprofile/', '/api/v2/client-goal/']);

const saved = () => {
  lastSave = { step: ++step, at: Date.now() };
};

/** Requests on their way, shared by whoever asks for the same thing meanwhile. */
const running = new Map<string, { step: number; answer: Promise<unknown> }>();
/** The last answer of each path in this run of the app. */
const answered = new Map<string, { step: number; at: number }>();
/** Queued changes the server took, with when: answers asked for before may lack them. */
let sent: { step: number; change: Omit<QueuedChange, 'n'> }[] = [];

/** Ask the server and keep its answer. Rejects as `send` does. */
function refresh(path: string, init: RequestInit, own: boolean, acting: number | null): Promise<unknown> {
  const epoch = offlineEpoch();
  const key = `${epoch}|${acting}|${path}`;
  const now = running.get(key);
  if (now && now.step >= Math.max(lastSave.step, sent.at(-1)?.step ?? 0)) return now.answer;
  const mine = ++step;
  const ask = async () => {
    const from = Date.now();
    /** Not after a sign-out, nor over the answer to a later request. */
    const keep = (data: unknown) => {
      if (epoch !== offlineEpoch() || (answered.get(key)?.step ?? 0) > mine) return;
      remember(acting, path, data);
      answered.set(key, { step: mine, at: Date.now() });
    };
    try {
      const res = await send(path, init, own, true);
      let data = res.status === 204 ? undefined : await jsonOf(res);
      brisk = Date.now() - from <= GRACE_MS;
      data = layOver(acting, path, data, sent.filter((s) => s.step > mine).map((s) => s.change));
      keep(data);
      // The server answers: what waits can go now.
      if (outbox().length) sendNow(STALLED_MS);
      return data;
    } catch (e) {
      if (e instanceof OfflineError) brisk = false;
      // A module this server lacks (404) is remembered as missing too, and so
      // is one that is not for this account (403), never over real data.
      if (e instanceof ApiError && e.status === 404) keep(NOT_FOUND);
      const had = recall(acting, path);
      if (e instanceof ApiError && e.status === 403 && (had === undefined || isForbidden(had))) keep(FORBIDDEN);
      throw e;
    } finally {
      if (running.get(key)?.step === mine) running.delete(key);
    }
  };
  const answer = ask();
  running.set(key, { step: mine, answer });
  return answer;
}

let lateAnswer: (() => void) | null = null;
/** Called when the server's answer arrives after its copy was shown, and is not the same. */
export function onLateAnswer(l: (() => void) | null): void {
  lateAnswer = l;
}

const content = (d: unknown) => JSON.stringify((d as { results?: unknown } | undefined)?.results ?? d);

/** A GET whose answer is kept: the copy answers when the server is slow or away. */
async function keptGet<T>(path: string, init: RequestInit, own: boolean, acting: number | null): Promise<T> {
  const copy = recall(acting, path);
  if (copy === undefined) return overlay(acting, path, await refresh(path, init, own, acting)) as T;
  const fromCopy = () => {
    const kept = recall(acting, path) ?? copy;
    if (isNotFound(kept)) throw new ApiError(404, path, null);
    if (isForbidden(kept)) throw new ApiError(403, path, null);
    const data = overlay(acting, path, kept);
    if (data === undefined) throw new ApiError(404, path, null);
    return data as T;
  };

  const last = answered.get(`${offlineEpoch()}|${acting}|${path}`);
  const behind = lastSave.step > (last?.step ?? 0) && Date.now() - lastSave.at < JUST_SAVED_MS;
  if (!brisk && last && !behind && Date.now() - last.at < FRESH_MS) return fromCopy();

  // A search among kept foods, or a list with nothing kept to build it from,
  // is not an answer to settle for while there may be a real one.
  const partial = copyTime(acting, path) === null && (path.includes('__search') || !hasCopies(acting, path));
  const wait = offline() ? 0 : behind || partial ? KEPT_TIMEOUT_MS : brisk ? GRACE_MS : 0;
  const answer = refresh(path, init, own, acting);
  try {
    const data = wait ? await within(answer, wait) : LATE;
    if (data !== LATE) return overlay(acting, path, data) as T;
  } catch (e) {
    // A kept copy also answers when the server is busy or down (429/5xx):
    // the user is not in a gym for that, but the data is the same. Not for
    // text searches: a failed search must stay visible, not hide behind
    // stale results (a lost connection still answers from the copy).
    const transient = e instanceof ApiError && (e.status === 429 || e.status >= 500) && !path.includes('__search');
    if (!(e instanceof OfflineError) && !transient) throw e;
    return fromCopy();
  }
  if (wait) brisk = false;
  const shown = content(copy);
  answer.then(
    (data) => {
      if (content(data) !== shown) lateAnswer?.();
    },
    (e: unknown) => {
      // Gone, or no longer allowed: the screen must stop showing it.
      if (e instanceof ApiError && (e.status === 404 || e.status === 403) && !isNotFound(copy) && !isForbidden(copy)) lateAnswer?.();
    },
  );
  return fromCopy();
}

/**
 * A GET that only the server can answer (what is on its way still shows).
 * For «create it if it is not there»: a copy may not know that it is.
 */
export async function apiFresh<T>(path: string): Promise<T> {
  const acting = actingFor(path, false);
  return overlay(acting, path, await refresh(path, {}, false, acting)) as T;
}

/** The person's own records. They carry an id made here, so sending one twice is safe. */
const RECORDS = new Set(['workoutsession', 'workoutlog', 'nutritiondiary']);

/**
 * Saving a set, a session or a diary entry: it goes in the queue first, so it
 * is safe whatever happens next, and the queue goes out at once. With a brisk
 * connection the server's answer is waited for a moment, to give its version
 * or its refusal; otherwise it counts as saved and is sent when it can be.
 */
async function queuedWrite<T>(
  path: string,
  init: RequestInit,
  own: boolean,
  acting: number | null,
  method: 'POST' | 'PATCH' | 'DELETE',
): Promise<T> {
  const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  const { collection, id } = parsePath(path)!;
  if (!RECORDS.has(collection)) return structuralWrite<T>(path, init, own, acting, method, body);

  const item = method === 'POST' ? withId(body) : body;
  const result = enqueue(acting, path, method, item);
  const waiting = outbox().filter((c) => c.collection === collection && c.id === String(method === 'POST' ? item.id : id));
  const change = waiting.at(-1);
  // Deleted before it was ever sent: there is nothing to tell the server.
  if (!change) return result as T;
  if (!brisk || offline()) {
    void flushOutbox();
    return result as T;
  }
  const outcome = new Promise<unknown>((resolve, reject) => waiters.set(change.n, { resolve, reject }));
  void flushOutbox();
  try {
    const answer = await within(outcome, GRACE_MS);
    if (answer === LATE) brisk = false;
    return (answer === LATE || answer === STILL_WAITING ? result : answer) as T;
  } finally {
    waiters.delete(change.n);
  }
}

/** Plans, meals, routine edits…: sent as they are, and queued only when there is no connection. */
async function structuralWrite<T>(
  path: string,
  init: RequestInit,
  own: boolean,
  acting: number | null,
  method: 'POST' | 'PATCH' | 'DELETE',
  body: Record<string, unknown>,
): Promise<T> {
  const queue = () => enqueue(acting, path, method, method === 'POST' ? withId(body) : body) as T;
  // What was done before goes first; with a connection that takes a moment.
  if (outbox().length && !offline()) await within(flushOutbox(), KEPT_TIMEOUT_MS);
  if (outbox().length || offline()) {
    // Known offline: queue at once instead of waiting for the attempt to time out.
    const result = queue();
    if (!offline()) void flushOutbox();
    return result;
  }
  try {
    const res = await send(path, { ...init, body: method === 'DELETE' ? undefined : JSON.stringify(body) }, own, true);
    const data = (res.status === 204 ? undefined : await jsonOf(res)) as Record<string, unknown> | undefined;
    const { collection, id } = parsePath(path)!;
    applyToCopies({ method, collection, id: String(id ?? data?.id), body: { ...body, ...data }, acting });
    saved();
    return data as T;
  } catch (e) {
    // Only a lost connection queues the change. A 429/5xx must still throw:
    // multi-step saves (import a diet, create a saved meal) roll back on
    // failure, and a silently queued half-save would break that.
    if (!(e instanceof OfflineError)) throw e;
    brisk = false;
    const result = queue();
    // It may have reached the server before the connection dropped.
    const last = outbox().at(-1);
    if (last && method === 'POST') markTried(last.n);
    return result;
  }
}

const pathOf = (c: QueuedChange) =>
  c.method === 'POST' ? `/api/v2/${c.collection}/` : `/api/v2/${c.collection}/${encodeURIComponent(c.id)}/`;

let flushing: Promise<number> | null = null;
/** The request of the queue on its way, and since when. */
let attempt: { ctrl: AbortController; at: number } | null = null;
/** With the server answering other things, a request waiting longer than this is lost. */
const STALLED_MS = 3_000;

/**
 * Send the queue with the connection there is now. A request left from before
 * (another antenna, the gym's Wi-Fi) would never be answered, and what waits
 * would wait for it to time out: one older than `olderThan` is made again.
 */
function sendNow(olderThan: number): void {
  const old = attempt;
  void flushOutbox();
  if (old && Date.now() - old.at >= olderThan) old.ctrl.abort();
}

/** Asked to send while already at it: if this attempt fails, one more is made. */
let again = false;
let afterSend: ((collections: Set<string>) => void) | null = null;

/** Whoever waits for a queued change to be sent, by its number. */
const waiters = new Map<number, { resolve: (answer: unknown) => void; reject: (e: unknown) => void }>();
const STILL_WAITING = Symbol('still waiting');

/**
 * Send the queue whenever there may be a connection again: when the phone
 * says so, when the app comes back to the screen or leaves it, when the server
 * answers anything (see refresh), and every 20 seconds while something waits.
 * `onSent` refreshes what is on screen, given what kinds of things were sent.
 */
export function startOutboxSync(onSent: (collections: Set<string>) => void): () => void {
  afterSend = onSent;
  const run = () => {
    if (outbox().length) void flushOutbox();
  };
  const back = () => {
    if (outbox().length) sendNow(0);
  };
  window.addEventListener('online', back);
  document.addEventListener('visibilitychange', run);
  const timer = window.setInterval(run, 20_000);
  run();
  // main.tsx starts this once for the whole app; the cleanup keeps it safe
  // if it is ever mounted from a component instead.
  return () => {
    window.removeEventListener('online', back);
    document.removeEventListener('visibilitychange', run);
    window.clearInterval(timer);
    if (afterSend === onSent) afterSend = null;
  };
}

/** The change a server error (5xx) last stopped the queue at, to report it once. */
let stuckAt = 0;

/**
 * Send the queue, oldest first. Stops at the first change the server cannot
 * take now (no connection, the server down); a change it refuses for good
 * is dropped. Returns how many went out.
 */
export function flushOutbox(): Promise<number> {
  if (flushing) {
    again = true;
    return flushing;
  }
  again = false;
  flushing = (async () => {
    let count = 0;
    /** Sent with nobody waiting for the answer: the screen has to be told. */
    const unseen = new Set<string>();
    try {
      for (let c = outbox()[0]; c; c = outbox()[0]) {
        const epoch = offlineEpoch();
        markTried(c.n);
        let answer: unknown;
        const ctrl = new AbortController();
        attempt = { ctrl, at: Date.now() };
        try {
          const res = await send(
            pathOf(c),
            { method: c.method, body: c.method === 'DELETE' ? undefined : JSON.stringify(c.body), signal: ctrl.signal },
            false,
            true,
            { acting: c.acting, ms: FLUSH_TIMEOUT_MS },
          );
          answer = res.status === 204 ? undefined : await jsonOf(res);
        } catch (e) {
          if (e instanceof OfflineError || ctrl.signal.aborted) {
            brisk = false;
            if (!again || offline()) break;
            again = false;
            continue;
          }
          if (!(e instanceof ApiError) || e.status >= 500 || e.status === 429) {
            // Nobody sees the queue: leave a trace for problem reports.
            if (e instanceof ApiError && e.status >= 500 && stuckAt !== c.n) {
              stuckAt = c.n;
              logError(new Error(`Un cambio espera: el servidor falla al guardarlo (${e.status} en ${c.collection})`));
            }
            break;
          }
          const already = c.method === 'POST' && e.status === 400 && !!e.body && typeof e.body === 'object' && 'id' in e.body;
          const gone = c.method !== 'POST' && e.status === 404;
          if (!already && !gone) {
            if (epoch !== offlineEpoch()) break;
            dropFirst(c.n);
            count++;
            const waiter = waiters.get(c.n);
            if (waiter) waiter.reject(e);
            else {
              unseen.add(c.collection);
              logError(new Error(`No se pudo enviar un cambio guardado sin conexión (${e.status} en ${c.collection})`));
              // It will never go out: say so instead of letting it vanish.
              setRefused('El servidor no ha aceptado algo que apuntaste sin conexión y no se ha guardado. Revísalo y vuelve a apuntarlo.');
            }
            continue;
          }
        }
        // Signed out meanwhile: the copies and the queue are not this account's any more.
        if (epoch !== offlineEpoch()) break;
        const now = answer && typeof answer === 'object' ? (answer as Record<string, unknown>) : {};
        const change = { method: c.method, collection: c.collection, id: String(now.id ?? c.id), body: { ...c.body, ...now }, acting: c.acting };
        applyToCopies(change);
        sent = [...sent, { step: ++step, change }].slice(-200);
        dropFirst(c.n);
        count++;
        const waiter = waiters.get(c.n);
        if (waiter) waiter.resolve(c.method === 'DELETE' ? undefined : (answer ?? c.body));
        else unseen.add(c.collection);
      }
    } finally {
      flushing = null;
      attempt = null;
      waiters.forEach((w) => w.resolve(STILL_WAITING));
    }
    if (unseen.size) afterSend?.(unseen);
    return count;
  })();
  return flushing;
}

/** A form upload (files): the browser sets its own Content-Type. */
export async function apiForm<T>(path: string, form: FormData, method = 'POST'): Promise<T> {
  const res = await send(path, { method, body: form }, false, false);
  const data = (await jsonOf(res)) as T;
  saved();
  return data;
}

/** A file behind the user's token, such as a private photo. */
export async function apiBlob(path: string): Promise<Blob> {
  const res = await send(path, {}, false, false);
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
