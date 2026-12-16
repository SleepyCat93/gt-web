import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { beforeEach, expect, it } from 'vitest';

/*
 * public/sw.js runs in a sandbox with a fake CacheStorage that, like the real
 * one, lists its caches in creation order and answers match() from the first
 * cache that has the request. Every vm context is a run of the worker starting
 * afresh (a new version, or the browser restarting it), while the caches
 * survive between runs.
 */
const SOURCE = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');
const ORIGIN = 'https://app.test';

let store: Map<string, Map<string, Response>>;
let html: string;
let offline: boolean;
let storageBroken: boolean;
/** Storage that never answers (a very slow disk). */
let storageStalled: boolean;

const keyOf = (req: string | { url: string }) => (typeof req === 'string' ? new URL(req, ORIGIN).href : req.url);

const caches = {
  keys: async () => [...store.keys()],
  delete: async (name: string) => store.delete(name),
  match: async (req: string | { url: string }, opts: { cacheName?: string } = {}) => {
    const names = opts.cacheName ? [opts.cacheName] : [...store.keys()];
    for (const n of names) {
      const hit = store.get(n)?.get(keyOf(req));
      if (hit) return hit.clone();
    }
    return undefined;
  },
  open: async (name: string) => {
    if (storageBroken) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    if (storageStalled) await new Promise(() => undefined);
    if (!store.has(name)) store.set(name, new Map());
    const entries = store.get(name)!;
    return {
      add: async (url: string) => void entries.set(keyOf(url), new Response('')),
      put: async (req: string | { url: string }, res: Response) => void entries.set(keyOf(req), res),
    };
  },
};

/** A cache as an older run (or version) of the worker left it. */
function seed(name: string, files: Record<string, string> = {}) {
  store.set(name, new Map(Object.entries(files).map(([u, body]) => [keyOf(u), new Response(body)])));
}

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Start a run of the worker; returns a way to fire its events. */
function startWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] = fn),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  };
  const fetch = async () => {
    if (offline) throw new TypeError('Failed to fetch');
    return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } });
  };
  vm.runInContext(SOURCE, vm.createContext({ self, caches, fetch, Response, URL, Promise, console }));

  async function lifecycle(type: 'install' | 'activate') {
    let done: Promise<unknown> = Promise.resolve();
    listeners[type]({ waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  }
  /** The answer, once the work the worker keeps doing after it (waitUntil) is done too. */
  async function request(url: string, mode: string): Promise<Response> {
    const { answered, behind } = fire(url, mode);
    const res = await answered;
    await settle();
    await Promise.all(behind);
    return res;
  }
  function fire(url: string, mode: string) {
    let answered: Promise<Response> = Promise.resolve(Response.error());
    const behind: Promise<unknown>[] = [];
    listeners.fetch({
      request: { method: 'GET', url: `${ORIGIN}${url}`, mode },
      respondWith: (p: Promise<Response>) => (answered = p),
      waitUntil: (p: Promise<unknown>) => behind.push(p),
    });
    return { answered, behind };
  }
  /** A page load of the build whose entry bundle is `entry` (without it: the same page as before). */
  function load(entry?: string) {
    if (entry) html = `<!doctype html><script type="module" src="/assets/${entry}.js"></script>`;
    return request('/', 'navigate');
  }
  /** A page load's answer alone, without waiting for what is done behind it. */
  function answerOf(entry: string) {
    html = `<!doctype html><script type="module" src="/assets/${entry}.js"></script>`;
    return fire('/', 'navigate').answered;
  }
  return {
    install: () => lifecycle('install'),
    activate: () => lifecycle('activate'),
    load,
    answerOf,
    asset: (url: string) => request(url, 'no-cors'),
  };
}

beforeEach(() => {
  store = new Map();
  html = '';
  offline = false;
  storageBroken = false;
  storageStalled = false;
});

it('un despliegue nuevo conserva la caché de la versión anterior para las pestañas que siguen abiertas', async () => {
  const sw = startWorker();
  await sw.install();
  await sw.activate();
  await sw.load('index-AAA');
  await sw.load('index-BBB');
  expect([...store.keys()]).toEqual(expect.arrayContaining(['cattrainer-shell-index-AAA.js', 'cattrainer-shell-index-BBB.js']));
});

it('las cachés no se acumulan de despliegue en despliegue: quedan la versión actual y la anterior', async () => {
  const sw = startWorker();
  await sw.install();
  await sw.activate();
  await sw.load('index-AAA');
  await sw.load('index-BBB');
  await sw.load('index-CCC');
  expect([...store.keys()]).toEqual(['cattrainer-shell-index-BBB.js', 'cattrainer-shell-index-CCC.js']);
});

it('activar una versión nueva del service worker no borra la caché de la versión en uso', async () => {
  const old = startWorker();
  await old.install();
  await old.activate();
  await old.load('index-AAA');

  const next = startWorker();
  await next.install();
  await next.activate();
  expect([...store.keys()]).toContain('cattrainer-shell-index-AAA.js');
});

it('tras reiniciarse, guarda los archivos en la caché de la versión en uso y no en una nueva que luego se borra', async () => {
  const first = startWorker();
  await first.install();
  await first.activate();
  await first.load('index-AAA');
  await first.load('index-BBB');

  // The browser restarts the worker; a file of the live build is fetched before any page load.
  const restarted = startWorker();
  await restarted.asset('/assets/chunk-BBB.js');
  await restarted.load('index-CCC');
  expect([...store.keys()]).toEqual(['cattrainer-shell-index-BBB.js', 'cattrainer-shell-index-CCC.js']);
  expect(store.get('cattrainer-shell-index-BBB.js')!.has(`${ORIGIN}/assets/chunk-BBB.js`)).toBe(true);
});

it('al llegar la primera versión con rotación, conserva la caché de la versión anterior (v1)', async () => {
  seed('cattrainer-shell-v1', { '/': 'página v1', '/assets/index-OLD.js': 'js v1' });
  const sw = startWorker();
  await sw.install();
  await sw.activate();
  await sw.load('index-AAA');
  expect([...store.keys()]).toEqual(['cattrainer-shell-v1', 'cattrainer-shell-index-AAA.js']);
});

it('sin conexión muestra la página de la versión en uso, no la de una versión anterior', async () => {
  seed('cattrainer-shell-index-AAA.js', { '/': 'página AAA' });
  seed('cattrainer-shell-index-BBB.js', { '/': 'página BBB' });
  offline = true;
  const sw = startWorker();
  expect(await (await sw.load()).text()).toBe('página BBB');
});

it('si no puede guardar la copia, devuelve igualmente la página que llegó por la red', async () => {
  seed('cattrainer-shell-index-AAA.js', { '/': 'página guardada' });
  storageBroken = true;
  const sw = startWorker();
  const res = await sw.load('index-BBB');
  expect(res.status).toBe(200);
  expect(await res.text()).toContain('/assets/index-BBB.js');
});

it('sin conexión y sin página en la caché en uso, muestra la versión más reciente que la tenga, no la más antigua', async () => {
  seed('cattrainer-shell-v1', { '/': 'página v1' });
  seed('cattrainer-shell-index-AAA.js', { '/': 'página AAA' });
  seed('cattrainer-shell-index-BBB.js', {});
  offline = true;
  const sw = startWorker();
  expect(await (await sw.load()).text()).toBe('página AAA');
});

it('la página se muestra sin esperar a que se guarde su copia', async () => {
  storageStalled = true;
  const sw = startWorker();
  const shown = await Promise.race([
    sw.answerOf('index-AAA').then(() => 'mostrada'),
    new Promise((r) => setTimeout(() => r('esperando a la caché'), 200)),
  ]);
  expect(shown).toBe('mostrada');
});

it('instalar una versión nueva no pisa la página guardada de la versión anterior', async () => {
  seed('cattrainer-shell-index-AAA.js', { '/': 'página AAA' });
  html = '<!doctype html><script type="module" src="/assets/index-BBB.js"></script>';
  const sw = startWorker();
  await sw.install();
  expect(await store.get('cattrainer-shell-index-AAA.js')!.get(`${ORIGIN}/`)!.text()).toBe('página AAA');
  expect(await store.get('cattrainer-shell-index-BBB.js')!.get(`${ORIGIN}/`)!.text()).toContain('/assets/index-BBB.js');
});
