import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { beforeEach, expect, it } from 'vitest';

/*
 * public/sw.js runs in a sandbox with a fake CacheStorage that, like the real
 * one, lists its caches in creation order. Every vm context is a service
 * worker script starting afresh (a new version, or the browser restarting it),
 * while the caches survive between them.
 */
const SOURCE = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');
const ORIGIN = 'https://app.test';

let store: Map<string, Map<string, Response>>;
let html: string;

const caches = {
  keys: async () => [...store.keys()],
  delete: async (name: string) => store.delete(name),
  match: async () => undefined,
  open: async (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const entries = store.get(name)!;
    return {
      add: async (url: string) => void entries.set(url, new Response('')),
      put: async (req: string | Request, res: Response) => void entries.set(typeof req === 'string' ? req : req.url, res),
    };
  },
};

/** Start a service worker script; returns a way to fire its events. */
function startWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] = fn),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  };
  const fetch = async () => new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } });
  vm.runInContext(SOURCE, vm.createContext({ self, caches, fetch, Response, URL, Promise, console }));

  async function lifecycle(type: 'install' | 'activate') {
    let done: Promise<unknown> = Promise.resolve();
    listeners[type]({ waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
  }
  /** A page load of the build whose entry bundle is `entry`. */
  async function load(entry: string) {
    html = `<!doctype html><script type="module" src="/assets/${entry}.js"></script>`;
    let answered: Promise<unknown> = Promise.resolve();
    listeners.fetch({
      request: { method: 'GET', url: `${ORIGIN}/`, mode: 'navigate' },
      respondWith: (p: Promise<unknown>) => (answered = p),
    });
    await answered;
  }
  return { install: () => lifecycle('install'), activate: () => lifecycle('activate'), load };
}

beforeEach(() => {
  store = new Map();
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
