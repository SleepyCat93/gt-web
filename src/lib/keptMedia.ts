import { Capacitor, CapacitorHttp } from '@capacitor/core';

/**
 * The pictures of the exercises in the routine, kept on the device so they
 * also show without a connection. Only pictures of the public exercise
 * catalogue: never progress photos. Videos are left out, they weigh too much.
 */
const CACHE = 'cattrainer-media';
/** A picture heavier than this is not worth the space or the data. */
const MAX_BYTES = 3_000_000;

const store = (): CacheStorage | null => (typeof caches === 'undefined' ? null : caches);

/** Object URLs already made for kept pictures, one per picture while the app is open. */
const urls = new Map<string, string>();
let wipes = 0;

/** Whether this device can keep pictures at all (private mode and tests cannot). */
export const canKeepMedia = () => store() !== null;

/**
 * Download a picture. The Android app is on another origin than the server,
 * whose /media/ sends no CORS headers: there the native side downloads it.
 */
async function download(url: string): Promise<Blob | null> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({ url, responseType: 'blob', connectTimeout: 15_000, readTimeout: 30_000 });
    if (res.status !== 200 || typeof res.data !== 'string') return null;
    const type = Object.entries(res.headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? 'image/jpeg';
    const bytes = Uint8Array.from(atob(res.data.replace(/\s/g, '')), (c) => c.charCodeAt(0));
    return new Blob([bytes], { type });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const res = await fetch(url, { credentials: 'omit', signal: ctrl.signal });
    return res.ok ? await res.blob() : null;
  } finally {
    clearTimeout(timer);
  }
}

/** Keep these pictures, and only these. One that fails is left for the next time. */
export async function keepMedia(wanted: string[]): Promise<void> {
  const s = store();
  if (!s) return;
  const epoch = wipes;
  const cache = await s.open(CACHE);
  // As the cache names them: whole addresses.
  const want = new Set(wanted.map((u) => new URL(u, window.location.href).href));
  const have = new Set<string>();
  for (const req of await cache.keys()) {
    if (want.has(req.url)) have.add(req.url);
    else await cache.delete(req);
  }
  for (const url of want) {
    if (have.has(url)) continue;
    try {
      const blob = await download(url);
      // Signed out meanwhile: nothing more is kept.
      if (epoch !== wipes) return;
      if (blob && blob.type.startsWith('image/') && blob.size <= MAX_BYTES)
        await cache.put(url, new Response(blob, { headers: { 'Content-Type': blob.type } }));
    } catch {
      // No connection, or no room: the picture still shows from the network.
    }
  }
}

/** A local address for a kept picture, or null when it is not kept. */
export async function keptMediaUrl(url: string): Promise<string | null> {
  const known = urls.get(url);
  if (known) return known;
  try {
    const hit = await store()?.match(url, { cacheName: CACHE });
    if (!hit) return null;
    const made = URL.createObjectURL(await hit.blob());
    urls.set(url, made);
    return made;
  } catch {
    return null;
  }
}

/** On signing out, the pictures go as well. */
export function forgetMedia(): void {
  wipes++;
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls.clear();
  void store()?.delete(CACHE).catch(() => undefined);
}
