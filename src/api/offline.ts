/**
 * Training and eating without signal (gyms often have none).
 *
 * Two parts, both on this device only and wiped when signing out:
 *
 *  - A copy of what the server last answered for the workout and the diet
 *    (routines, exercises, sets, sessions, diets, foods and the food diary).
 *    Without a connection those answers come from here. A list never asked
 *    for (today's sets on a new day) is put together from the items of every
 *    copy of that list, filtered as the server would.
 *  - One queue of sets, sessions, diary entries and structural changes
 *    (plans, meals, routine edits…) saved without a connection. New items
 *    in the UUID collections carry an id made here, so the same item sent
 *    twice (the answer was lost) is refused by wger with a 400 on `id` and
 *    nothing is duplicated. The queue goes out by itself, in order, when the
 *    server answers again. Until then every list shows its items as saved.
 *
 * Medication, lab results, body measurements and the cycle are never kept
 * here, nor the progress photos themselves (only their list).
 */
import { dayString } from '../lib/date';
import { forgetMedia } from '../lib/keptMedia';

/** Collections whose answers are kept for use without a connection. */
const KEPT = new Set([
  // What the app needs to start and to know who is who.
  'userprofile',
  'consent',
  'processor-agreement',
  'trainer-client',
  'my-trainers',
  'gym-member',
  'language',
  'client-goal',
  // The workout.
  'routine',
  'day',
  'slot',
  'slot-entry',
  'exerciseinfo',
  'exercise',
  'my-exercise',
  'exercisecategory',
  'equipment',
  'muscle',
  'workoutlog',
  'workoutsession',
  // The diet and the food diary.
  'nutritionplan',
  'meal',
  'mealitem',
  'nutritiondiary',
  'ingredient',
  'ingredientinfo',
  'my-food',
  'meal-share',
  'shared-meal',
  'weightunit',
  'ingredientweightunit',
  // Health: the check-in history and the photo list (images stay on the server).
  'daily-check',
  'gallery',
]);

/**
 * Collections whose changes wait in the queue when there is no connection.
 * New items in these carry a UUID made here (wger 2.8), so sending the same
 * one twice is refused with a 400 on `id` instead of duplicated. The rest of
 * the structural collections (routine, day, slot, my-food…) only queue edits
 * and deletions of items the server already made, whose ids are numeric and
 * must not be invented here.
 */
const QUEUED = new Set(['workoutsession', 'workoutlog', 'nutritiondiary', 'nutritionplan', 'meal', 'mealitem']);
const QUEUED_EXISTING = new Set([...QUEUED, 'routine', 'day', 'slot', 'slot-entry', 'my-food', 'client-goal', 'daily-check', 'gallery']);
/** Personal records whose list can be made up from kept items when none was kept. */
const SYNTHESIZE = new Set(['workoutsession', 'workoutlog', 'nutritiondiary']);

const PREFIX = 'gt.off:';
const OUTBOX = 'gt.outbox';
/** When everything needed without a connection was last downloaded (offlinePack.ts). */
export const PACKED = 'gt.offpack';
/** Characters kept at most (localStorage holds about 5 million). */
const MAX_CHARS = 3_000_000;

type Item = Record<string, unknown> & { id?: unknown };
interface Paged {
  count: number;
  next: string | null;
  previous?: string | null;
  results: Item[];
}

export interface QueuedChange {
  /** Order of arrival, to send them as they were made. */
  n: number;
  method: 'POST' | 'PATCH' | 'DELETE';
  collection: string;
  /** The item's id: made here for a new one. */
  id: string;
  body: Item;
  /** Who it was done as (a trainer working as the client), or null. */
  acting: number | null;
  /** Sent at least once with no answer: it may already be on the server. */
  tried?: boolean;
}

// ---- Parsing paths ------------------------------------------------------------

interface Parsed {
  collection: string;
  /** The id of /api/v2/<collection>/<id>/, if that is all there is. */
  id: string | null;
  /** Anything else after the collection (routine/86/date-sequence-gym/). */
  rest: string;
  params: URLSearchParams;
}

export function parsePath(path: string): Parsed | null {
  const [p, q = ''] = path.split('?');
  const m = p.match(/^\/api\/v2\/([a-z0-9_-]+)\/(.*)$/);
  if (!m) return null;
  const parts = m[2].split('/').filter(Boolean);
  return {
    collection: m[1],
    id: parts.length === 1 ? decodeURIComponent(parts[0]) : null,
    rest: parts.join('/'),
    params: new URLSearchParams(q),
  };
}

export const isKept = (path: string) => {
  const p = parsePath(path);
  return !!p && KEPT.has(p.collection);
};

export function isQueued(path: string, method: string): boolean {
  const p = parsePath(path);
  if (!p) return false;
  if (method === 'POST') return p.rest === '' && QUEUED.has(p.collection);
  return (method === 'PATCH' || method === 'DELETE') && p.id !== null && QUEUED_EXISTING.has(p.collection);
}

// ---- Storage --------------------------------------------------------------------

const storage = (): Storage | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};

const keyOf = (acting: number | null, path: string) => `${PREFIX}${acting ?? ''}|${path}`;

function ownKeys(): string[] {
  const s = storage();
  if (!s) return [];
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(PREFIX)) out.push(k);
  }
  return out;
}

/**
 * Copies the workout and the diet cannot open without. They are written once
 * and seldom again, so by age alone they would be the first to go; day-by-day
 * lists, which can be put together from other copies, go before them.
 */
const ESSENTIAL = new Set(['userprofile', 'consent', 'processor-agreement', 'language', 'routine', 'exerciseinfo', 'nutritionplan', 'meal', 'mealitem', 'ingredientinfo']);
const ESSENTIAL_BONUS_MS = 60 * 86_400_000;

/** Make room: forget the copies written longest ago. */
function evict(need: number) {
  const s = storage();
  if (!s) return;
  const entries = ownKeys().map((k) => {
    const v = s.getItem(k) ?? '';
    const essential = ESSENTIAL.has(parsePath(k.slice(k.indexOf('|') + 1))?.collection ?? '');
    const t = (Number(v.slice(0, v.indexOf('|'))) || 0) + (essential ? ESSENTIAL_BONUS_MS : 0);
    return { k, t, size: v.length + k.length };
  });
  let total = entries.reduce((a, e) => a + e.size, 0);
  entries.sort((a, b) => a.t - b.t);
  for (const e of entries) {
    if (total + need <= MAX_CHARS) break;
    s.removeItem(e.k);
    total -= e.size;
  }
}

/** Kept in place of an answer when the server said 404. */
export const NOT_FOUND = { __notFound: true } as const;
export const isNotFound = (d: unknown) => !!d && typeof d === 'object' && (d as { __notFound?: boolean }).__notFound === true;
/** Kept in place of an answer when the server said 403: «not a trainer», «not gym staff». */
export const FORBIDDEN = { __forbidden: true } as const;
export const isForbidden = (d: unknown) => !!d && typeof d === 'object' && (d as { __forbidden?: boolean }).__forbidden === true;

/** When the copy of exactly this path was written (ms), or null without one. */
export function copyTime(acting: number | null, path: string): number | null {
  const v = storage()?.getItem(keyOf(acting, path));
  return v ? Number(v.slice(0, v.indexOf('|'))) || 0 : null;
}

/** Whether any answer of this path's collection is kept, so a list put together from them means something. */
export function hasCopies(acting: number | null, path: string): boolean {
  const collection = parsePath(path)?.collection;
  return ownKeys().some((k) => k.startsWith(`${PREFIX}${acting ?? ''}|/api/v2/${collection}/`));
}

/** Keep the server's answer to a GET. */
export function remember(acting: number | null, path: string, data: unknown): void {
  const s = storage();
  if (!s || !isKept(path) || data === undefined) return;
  const value = `${Date.now()}|${JSON.stringify(data)}`;
  const k = keyOf(acting, path);
  try {
    evict(value.length + k.length);
    s.setItem(k, value);
  } catch {
    try {
      evict(MAX_CHARS);
      s.setItem(k, value);
    } catch {
      // Full even so: this answer is not kept.
    }
  }
}

function read(key: string): unknown {
  const v = storage()?.getItem(key);
  if (!v) return undefined;
  try {
    return JSON.parse(v.slice(v.indexOf('|') + 1));
  } catch {
    return undefined;
  }
}

/**
 * Like read, without parsing again a copy that has not changed: one workout
 * asks for the same lists once per exercise. Only for reading items, never to
 * hand out (the caller could change it).
 */
const parsed = new Map<string, { raw: string; data: unknown }>();
function readShared(key: string): unknown {
  const raw = storage()?.getItem(key);
  if (!raw) {
    parsed.delete(key);
    return undefined;
  }
  const hit = parsed.get(key);
  if (hit && hit.raw === raw) return hit.data;
  const data = read(key);
  parsed.set(key, { raw, data });
  return data;
}

const isPaged = (d: unknown): d is Paged => !!d && typeof d === 'object' && Array.isArray((d as Paged).results);

/** Every item of a collection in any kept list or detail, by id. */
function itemsOf(acting: number | null, collection: string): Map<string, Item> {
  const out = new Map<string, Item>();
  const head = `${PREFIX}${acting ?? ''}|/api/v2/${collection}/`;
  for (const k of ownKeys()) {
    if (!k.startsWith(head)) continue;
    const p = parsePath(k.slice(k.indexOf('|') + 1));
    if (!p || p.collection !== collection || (p.rest !== '' && p.id === null)) continue;
    const d = readShared(k);
    if (isNotFound(d) || isForbidden(d)) continue;
    const items = isPaged(d) ? d.results : p.id !== null && d && typeof d === 'object' ? [d as Item] : [];
    for (const it of items) if (it.id !== undefined) out.set(String(it.id), it);
  }
  return out;
}

// ---- Answering a list as the server would -----------------------------------------

const PAGING = new Set(['limit', 'offset', 'ordering', 'format']);

const idOf = (v: unknown): string => {
  if (v && typeof v === 'object' && 'id' in v) return String((v as { id: unknown }).id);
  return v === null || v === undefined ? '' : String(v);
};

const localDay = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : dayString(d);
};

/** Compare an item's value with a filter's, as dates when they are dates. */
function compare(value: unknown, filter: string): number | null {
  if (value === null || value === undefined) return null;
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(filter);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    if (isDay) {
      const d = localDay(value);
      return d === null ? null : d < filter ? -1 : d > filter ? 1 : 0;
    }
    const a = Date.parse(value);
    const b = Date.parse(filter);
    if (Number.isNaN(a) || Number.isNaN(b)) return null;
    return Math.sign(a - b);
  }
  const a = Number(idOf(value));
  const b = Number(filter);
  if (Number.isFinite(a) && Number.isFinite(b)) return Math.sign(a - b);
  const sa = idOf(value);
  return sa < filter ? -1 : sa > filter ? 1 : 0;
}

/**
 * Does an item pass a list's filters? null when a filter cannot be answered
 * here (a text search, a field the items do not carry).
 */
export function matches(item: Item, params: URLSearchParams): boolean | null {
  for (const [name, value] of params) {
    if (PAGING.has(name)) continue;
    const [field, op] = name.split('__');
    if (!(field in item)) return null;
    const v = item[field];
    switch (op) {
      case undefined:
      case 'exact':
        if (idOf(v) !== value && !(value === 'null' && (v === null || v === undefined))) return false;
        break;
      case 'date':
        if (localDay(v) !== value) return false;
        break;
      case 'lt':
      case 'lte':
      case 'gt':
      case 'gte': {
        const c = compare(v, value);
        if (c === null) return false;
        if (op === 'lt' && c >= 0) return false;
        if (op === 'lte' && c > 0) return false;
        if (op === 'gt' && c <= 0) return false;
        if (op === 'gte' && c < 0) return false;
        break;
      }
      case 'in':
        if (!value.split(',').includes(idOf(v))) return false;
        break;
      case 'isnull':
        if ((v === null || v === undefined) !== (value === 'true' || value === 'True')) return false;
        break;
      default:
        return null;
    }
  }
  return true;
}

function order(items: Item[], ordering: string | null): Item[] {
  if (!ordering) return items;
  const keys = ordering.split(',').map((k) => (k.startsWith('-') ? { f: k.slice(1), d: -1 } : { f: k, d: 1 }));
  return [...items].sort((a, b) => {
    for (const { f, d } of keys) {
      const x = a[f] as string | number | null;
      const y = b[f] as string | number | null;
      if (x === y) continue;
      if (x === null || x === undefined) return -d;
      if (y === null || y === undefined) return d;
      return (x < y ? -1 : 1) * d;
    }
    return 0;
  });
}

function page(items: Item[], params: URLSearchParams): Paged {
  const sorted = order(items, params.get('ordering'));
  const offset = Number(params.get('offset') ?? 0) || 0;
  const limit = Number(params.get('limit') ?? 0) || sorted.length;
  return { count: sorted.length, next: null, previous: null, results: sorted.slice(offset, offset + limit) };
}

/**
 * The kept answer to a GET, or one put together from the kept items of the
 * same list. undefined when there is nothing to answer with.
 */
export function recall(acting: number | null, path: string): unknown {
  if (!isKept(path)) return undefined;
  const exact = read(keyOf(acting, path));
  if (exact !== undefined) return exact;
  const p = parsePath(path)!;
  if (p.id !== null) return itemsOf(acting, p.collection).get(p.id);
  if (p.rest !== '') return undefined;
  // A text search over kept foods: the server's `name__search` cannot be
  // answered by `matches`, but kept ingredient items carry their names.
  if (p.collection === 'ingredientinfo' && p.params.has('name__search')) {
    const term = p.params.get('name__search')!.trim().toLowerCase();
    if (!term) return undefined;
    const kept = [...itemsOf(acting, p.collection).values()];
    if (!kept.length) return undefined;
    const found = kept.filter((it) =>
      (it.translations as { name?: unknown }[] | undefined)?.some((t) => typeof t.name === 'string' && t.name.toLowerCase().includes(term)),
    );
    return page(found, p.params);
  }
  const items: Item[] = [];
  for (const it of itemsOf(acting, p.collection).values()) {
    const ok = matches(it, p.params);
    if (ok === null) return undefined;
    if (ok) items.push(it);
  }
  // Only lists of the sets, sessions and diary are safe to make up when none
  // was kept: their items are the person's own records, all kept as they are
  // seen. Structural lists need an actual kept answer, or an empty page
  // would hide that the connection is gone.
  if (!items.length && !SYNTHESIZE.has(p.collection)) return undefined;
  return page(items, p.params);
}

// ---- The queue -----------------------------------------------------------------------

const listeners = new Set<() => void>();
export const onOutboxChange = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const changed = () => listeners.forEach((l) => l());

export function outbox(): QueuedChange[] {
  try {
    return JSON.parse(storage()?.getItem(OUTBOX) ?? '[]') as QueuedChange[];
  } catch {
    return [];
  }
}

function saveOutbox(list: QueuedChange[]) {
  const s = storage();
  if (!s) return;
  if (list.length) {
    const value = JSON.stringify(list);
    try {
      s.setItem(OUTBOX, value);
    } catch {
      // Full: what the person did comes before any copy of what the server has.
      evict(MAX_CHARS);
      s.setItem(OUTBOX, value);
    }
  } else s.removeItem(OUTBOX);
  changed();
}

/** A random id for items created offline: a UUID v4 from the CSPRNG when there is one. */
export const newId = (): string => {
  // Typed structurally: `in` narrowing on the global Crypto makes TS give up.
  const c = (typeof crypto === 'undefined' ? undefined : crypto) as
    | { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array }
    | undefined;
  if (c?.randomUUID) return c.randomUUID();
  if (c?.getRandomValues) {
    const b = new Uint8Array(16);
    c.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; // version 4
    b[8] = (b[8] & 0x3f) | 0x80; // variant
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  // No Web Crypto at all (very old environments): Math.random is the last resort.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
};

/** A new item's body with the id it will keep on the server. */
export function withId(body: Item): Item {
  return body.id ? body : { ...body, id: newId() };
}

/**
 * Put a change in the queue. A change to an item still waiting to be created
 * goes into that creation; deleting it takes it out of the queue altogether.
 * Returns what the item looks like now (undefined once deleted).
 */
export function enqueue(acting: number | null, path: string, method: 'POST' | 'PATCH' | 'DELETE', body: Item): Item | undefined {
  const p = parsePath(path)!;
  const id = method === 'POST' ? String(body.id) : p.id!;
  const list = outbox();
  const created = list.find((c) => c.method === 'POST' && c.collection === p.collection && c.id === id && !c.tried);
  let result: Item | undefined;
  if (created && method === 'PATCH') {
    created.body = { ...created.body, ...body, id };
    result = created.body;
  } else if (created && method === 'DELETE') {
    saveOutbox(list.filter((c) => !(c.collection === p.collection && c.id === id)));
    return undefined;
  } else {
    // Never a number used before, not even by a change already sent.
    const n = list.reduce((a, c) => Math.max(a, c.n), Date.now()) + 1;
    list.push({ n, method, collection: p.collection, id, body: method === 'DELETE' ? {} : body, acting });
    result = method === 'DELETE' ? undefined : { ...(currentItem(acting, p.collection, id) ?? {}), ...body, id };
  }
  saveOutbox(list);
  return result;
}

/** The item as it stands: the kept copy (if any) with the changes that wait. */
function currentItem(acting: number | null, collection: string, id: string): Item | undefined {
  let item = itemsOf(acting, collection).get(id);
  for (const c of outbox())
    if (c.collection === collection && c.acting === acting && c.id === id && c.method !== 'DELETE') item = { ...item, ...c.body };
  return item;
}

/** The queue's changes laid over an answer from the server or from the copy. */
export function overlay(acting: number | null, path: string, data: unknown): unknown {
  const p = parsePath(path);
  return p && QUEUED_EXISTING.has(p.collection) ? layOver(acting, path, data, outbox()) : data;
}

/** Changes laid, in order, over an answer to a GET. */
export function layOver(acting: number | null, path: string, data: unknown, changes: Omit<QueuedChange, 'n'>[]): unknown {
  const p = parsePath(path);
  if (!p) return data;
  const mine = changes.filter((c) => c.collection === p.collection && c.acting === acting);
  if (!mine.length) return data;
  if (p.id !== null && data && typeof data === 'object' && !isPaged(data)) {
    let item = data as Item;
    for (const c of mine.filter((c) => c.id === p.id)) {
      if (c.method === 'DELETE') return undefined;
      item = { ...item, ...c.body };
    }
    return item;
  }
  if (!isPaged(data) || p.rest !== '') return data;
  const byId = new Map(data.results.map((it) => [String(it.id), it]));
  // Items the queue took out of the list's filter. They stay in byId while
  // the queue is laid over, so a later change can bring them back in, and
  // leave the page only at the end.
  const out = new Set<string>();
  const extra: Item[] = [];
  for (const c of mine) {
    const had = byId.get(c.id);
    if (c.method === 'DELETE') {
      byId.delete(c.id);
      out.delete(c.id);
    } else if (had) {
      const merged = { ...had, ...c.body };
      byId.set(c.id, merged);
      // The patch can take the item out of the list's filter; then it leaves
      // the page instead of lingering with fields the server would not show.
      if (matches(merged, p.params) === false) out.add(c.id);
      else out.delete(c.id);
    } else if (c.method === 'POST' && matches(c.body, p.params)) {
      byId.set(c.id, c.body);
      extra.push(c.body);
    }
  }
  const results = [...byId.entries()].filter(([id]) => !out.has(id)).map(([, it]) => it);
  return {
    ...data,
    count: data.count + results.length - data.results.length,
    // Created items and edits alike can change the order the list asks for.
    results: order(results, p.params.get('ordering')),
  };
}

/**
 * A change the server has taken goes into the kept copies too: until each
 * list is asked for again, they would otherwise show it undone.
 */
export function applyToCopies(change: Omit<QueuedChange, 'n'>): void {
  const s = storage();
  if (!s) return;
  const head = `${PREFIX}${change.acting ?? ''}|/api/v2/${change.collection}/`;
  for (const k of ownKeys()) {
    if (!k.startsWith(head)) continue;
    const path = k.slice(k.indexOf('|') + 1);
    const data = read(k);
    if (data === undefined || isNotFound(data) || isForbidden(data)) continue;
    const next = layOver(change.acting, path, data, [change]);
    if (next === data) continue;
    try {
      const raw = s.getItem(k)!;
      if (next === undefined) s.setItem(k, `${Date.now()}|${JSON.stringify(NOT_FOUND)}`);
      else s.setItem(k, `${raw.slice(0, raw.indexOf('|'))}|${JSON.stringify(next)}`);
    } catch {
      // No room: a missing copy is better than a wrong one.
      s.removeItem(k);
    }
  }
}

let wipes = 0;
/** Changes with every sign-out: an answer asked for before it must not be kept after. */
export const offlineEpoch = () => wipes;

/** Wipe the copy and the queue: on signing out, nothing stays on the device. */
export function forgetOffline(): void {
  wipes++;
  parsed.clear();
  forgetMedia();
  const s = storage();
  if (!s) return;
  ownKeys().forEach((k) => s.removeItem(k));
  s.removeItem(OUTBOX);
  s.removeItem(PACKED);
  changed();
}

/** Take the first change out of the queue (sent, or refused for good). */
export function dropFirst(n: number): void {
  saveOutbox(outbox().filter((c) => c.n !== n));
}

export function markTried(n: number): void {
  const list = outbox();
  const c = list.find((x) => x.n === n);
  if (c && !c.tried) {
    c.tried = true;
    saveOutbox(list);
  }
}

/**
 * Before signing out: changes still waiting would be lost, so ask first.
 * True to go on.
 */
export function confirmSignOut(): boolean {
  const n = outbox().length;
  if (!n) return true;
  return window.confirm(
    `Hay ${n === 1 ? '1 cambio' : `${n} cambios`} (series o comidas) sin enviar todavía. Si cierras la sesión ahora se perderán. ¿Cerrar la sesión igualmente?`,
  );
}
