import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { login, logout } from '../api/auth';
import { OfflineError } from '../api/net';
import { recall } from '../api/offline';
import { packForOffline } from '../api/offlinePack';
import { addDays, dayString } from '../lib/date';
import { page } from './fakeWger';

const today = dayString();
let down = false;
let pictures: Map<string, Response>;

beforeEach(async () => {
  logout();
  localStorage.clear();
  down = false;
  pictures = new Map();
  vi.stubGlobal('caches', {
    open: async () => ({
      keys: async () => [...pictures.keys()].map((url) => ({ url })),
      put: async (url: string, res: Response) => void pictures.set(url, res),
      delete: async (r: { url: string }) => pictures.delete(r.url),
    }),
    match: async (url: string) => pictures.get(url)?.clone(),
    delete: async () => (pictures.clear(), true),
  });
  const set = { slot_entry_id: 543, exercise: 73, weight: '40', repetitions: '8', rest: '60' };
  const answers: Record<string, unknown> = {
    '/allauth/app/v1/auth/login': { meta: { access_token: 'A', refresh_token: 'R' } },
    '/api/v2/language/': page([{ id: 4, short_name: 'es' }]),
    '/api/v2/routine/': page([{ id: 86, name: 'Fuerza', description: '', created: '', start: addDays(today, -6), end: addDays(today, 50), fit_in_week: true }]),
    '/api/v2/routine/86/date-sequence-gym/': [
      { iteration: 1, date: today, label: null, day: { id: 1, name: 'Pierna', description: '', is_rest: false }, slots: [{ comment: '', is_superset: false, exercises: [73], sets: [set] }] },
    ],
    '/api/v2/exerciseinfo/73/': {
      id: 73, category: { id: 9, name: 'Legs' }, equipment: [], translations: [{ language: 4, name: 'Prensa' }],
      images: [{ id: 1, image: 'https://gt.test/media/exercise-images/73/1.png', is_main: true }],
    },
    '/api/v2/workoutlog/': page([{ id: 'a', exercise: 73, routine: 86, date: '2026-12-01T18:00:00Z' }]),
    '/api/v2/workoutsession/': page([]),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (down) throw new TypeError('Failed to fetch');
      const path = new URL(input, 'http://gt.test').pathname;
      if (path.startsWith('/media/')) {
        const picture = new Response('png');
        return Object.assign(picture, { blob: async () => new Blob(['png'], { type: 'image/png' }) });
      }
      const body = answers[path];
      return new Response(JSON.stringify(body ?? { detail: 'no' }), { status: body ? 200 : 404, headers: { 'Content-Type': 'application/json' } });
    }),
  );
  await login('cliente1', '123456');
});
afterEach(() => vi.unstubAllGlobals());

it('keeps the routine, its exercises, their pictures and the past sets before any of it is opened', async () => {
  await packForOffline();
  expect(recall(null, '/api/v2/routine/86/date-sequence-gym/')).toHaveLength(1);
  expect(recall(null, '/api/v2/exerciseinfo/73/')).toMatchObject({ id: 73 });
  expect(recall(null, '/api/v2/workoutlog/?ordering=-date&limit=500')).toMatchObject({ results: [{ id: 'a' }] });
  expect([...pictures.keys()]).toEqual(['https://gt.test/media/exercise-images/73/1.png']);
});

it('signing out wipes it all, pictures included', async () => {
  await packForOffline();
  logout();
  expect(Object.keys(localStorage).filter((k) => k.startsWith('gt.off'))).toEqual([]);
  expect(pictures.size).toBe(0);
});

it('gives up when there is no connection, to try again later', async () => {
  down = true;
  await expect(packForOffline()).rejects.toBeInstanceOf(OfflineError);
});
