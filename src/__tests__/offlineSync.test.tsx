import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import App from '../App';
import OfflineNotice from '../components/OfflineNotice';
import { login, logout } from '../api/auth';
import { api, flushOutbox, startOutboxSync, type Page } from '../api/client';
import { OfflineError } from '../api/net';
import { enqueue, matches, outbox, overlay, recall } from '../api/offline';
import type { PlannedSet, RoutineDay, WorkoutLog } from '../api/training';
import { addDays, dayString, logInstant } from '../lib/date';
import { page } from './fakeWger';

const today = dayString();

/**
 * A wger that keeps what it is sent, with the ids the app gives, and refuses
 * an id it already has, as wger does. `down` cuts the connection.
 */
function server() {
  const state = {
    down: false,
    /** One bar of signal: requests leave and no answer comes. */
    hang: false,
    logs: [] as Record<string, unknown>[],
    sessions: [] as Record<string, unknown>[],
    diary: [] as Record<string, unknown>[],
    calls: [] as { method: string; url: string; body?: Record<string, unknown> }[],
  };
  const routine = { id: 86, name: 'Rutina GT', description: '', created: '', start: addDays(today, -6), end: addDays(today, 50), fit_in_week: true };
  const set = (exercise: number, entry: number): PlannedSet => ({
    slot_entry_id: entry,
    exercise,
    weight: '40',
    max_weight: null,
    repetitions: '8',
    max_repetitions: null,
    rir: null,
    rest: '60',
    text_repr_short: '',
    comment: '',
  });
  const day: RoutineDay = {
    iteration: 1,
    date: today,
    label: null,
    day: { id: 1, name: 'Torso', description: '', is_rest: false },
    slots: [{ comment: '', is_superset: false, exercises: [73], sets: [set(73, 543), set(73, 543)] }],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = new URL(input, 'http://gt.test');
      const method = init.method ?? 'GET';
      const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      if (state.down) throw new TypeError('Failed to fetch');
      if (state.hang)
        await new Promise((_r, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
      state.calls.push({ method, url: url.pathname + url.search, body });
      const json = (b: unknown, status = 200) =>
        new Response(status === 204 ? null : JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
      const p = url.pathname;
      if (p === '/allauth/app/v1/auth/login') return json({ meta: { access_token: 'A', refresh_token: 'R' } });
      if (p === '/api/v2/consent/') return json({ required_version: '2026-12', accepted_version: '2026-12', accepted: '2026-12-01T10:00:00Z' });
      if (p === '/api/v2/language/') return json(page([{ id: 4, short_name: 'es' }]));
      if (p === '/api/v2/routine/') return json(page([routine]));
      if (p === '/api/v2/routine/86/date-sequence-gym/') return json([day]);
      if (p === '/api/v2/exerciseinfo/73/')
        return json({ id: 73, category: { id: 11, name: 'Chest' }, equipment: [], images: [], translations: [{ language: 4, name: 'Press de Banca' }] });
      const m = p.match(/^\/api\/v2\/(workoutlog|workoutsession|nutritiondiary)\/(?:([^/]+)\/)?$/);
      if (m) {
        const rows = m[1] === 'workoutlog' ? state.logs : m[1] === 'workoutsession' ? state.sessions : state.diary;
        if (method === 'POST') {
          if (rows.some((r) => r.id === body!.id)) return json({ id: ['Ya existe un objeto con este id.'] }, 400);
          const row = { datetime_end: null, ...body! };
          rows.push(row);
          return json(row, 201);
        }
        const i = rows.findIndex((r) => r.id === m[2]);
        if (method === 'PATCH') {
          if (i < 0) return json({ detail: 'No encontrado.' }, 404);
          rows[i] = { ...rows[i], ...body };
          return json(rows[i]);
        }
        if (method === 'DELETE') {
          if (i < 0) return json({ detail: 'No encontrado.' }, 404);
          rows.splice(i, 1);
          return json(null, 204);
        }
        const keep = rows.filter((r) => matches(r, url.searchParams) !== false);
        return json(page(keep));
      }
      return json({ detail: 'not found' }, 404);
    }),
  );
  return state;
}

beforeEach(() => {
  logout();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

it('answers from the copy without a connection, also a list never asked for', async () => {
  const s = server();
  await login('cliente1', '123456');
  s.logs.push(
    { id: 'a', exercise: 73, routine: 86, date: '2026-12-01T18:00:00Z', weight: '40', repetitions: '8' },
    { id: 'b', exercise: 10, routine: 86, date: '2026-12-02T18:00:00Z', weight: '20', repetitions: '10' },
  );
  await api('/api/v2/workoutlog/?routine=86&ordering=-date&limit=500');
  s.down = true;

  // The same list, word for word.
  expect((await api<Page<WorkoutLog>>('/api/v2/workoutlog/?routine=86&ordering=-date&limit=500')).results.map((l) => l.id)).toEqual(['a', 'b']);
  // Another filter: put together from the kept sets, as the server would.
  const before = encodeURIComponent('2026-12-02T00:00:00Z');
  expect((await api<Page<WorkoutLog>>(`/api/v2/workoutlog/?exercise=73&date__lt=${before}&ordering=-date&limit=30`)).results.map((l) => l.id)).toEqual(['a']);
  // Nothing kept for it: the error stays.
  await expect(api('/api/v2/measurement/')).rejects.toBeInstanceOf(OfflineError);
  // A text search cannot be answered here.
  expect(recall(null, '/api/v2/exerciseinfo/?name__search=press')).toBeUndefined();
});

it('queues sets without a connection, shows them as saved, and sends them once when it is back', async () => {
  const s = server();
  await login('cliente1', '123456');
  s.down = true;

  const session = await api<{ id: string }>('/api/v2/workoutsession/', {
    method: 'POST',
    body: JSON.stringify({ routine: 86, day: 1, datetime_start: new Date().toISOString() }),
  });
  const date = logInstant(today, '18:00');
  const first = await api<WorkoutLog>('/api/v2/workoutlog/', {
    method: 'POST',
    body: JSON.stringify({ routine: 86, exercise: 73, session: session.id, repetitions: 8, weight: 40, date }),
  });
  const second = await api<WorkoutLog>('/api/v2/workoutlog/', {
    method: 'POST',
    body: JSON.stringify({ routine: 86, exercise: 73, session: session.id, repetitions: 8, weight: 40, date }),
  });
  // Changed and then deleted before it ever went out.
  await api(`/api/v2/workoutlog/${first.id}/`, { method: 'PATCH', body: JSON.stringify({ weight: 42.5 }) });
  await api(`/api/v2/workoutlog/${second.id}/`, { method: 'DELETE' });
  expect(outbox().map((c) => `${c.method} ${c.collection}`)).toEqual(['POST workoutsession', 'POST workoutlog']);

  // The day's sets show it, with the change, before anything is sent.
  const day = await api<Page<WorkoutLog>>(`/api/v2/workoutlog/?routine=86&date__date=${today}&ordering=date&limit=300`);
  expect(day.results.map((l) => [l.id, l.weight])).toEqual([[first.id, 42.5]]);

  s.down = false;
  expect(await flushOutbox()).toBe(2);
  expect(outbox()).toEqual([]);
  expect(s.sessions.map((x) => x.id)).toEqual([session.id]);
  expect(s.logs).toEqual([expect.objectContaining({ id: first.id, session: session.id, weight: 42.5 })]);
});

it('never duplicates a set whose answer was lost', async () => {
  const s = server();
  await login('cliente1', '123456');
  const body = { id: 'c0ffee00-0000-4000-8000-000000000001', routine: 86, exercise: 73, repetitions: 8, weight: 40, date: logInstant(today, '18:00') };
  // It reached the server, but the answer never came back.
  s.logs.push(body);
  s.down = true;
  await api('/api/v2/workoutlog/', { method: 'POST', body: JSON.stringify(body) });
  expect(outbox()).toHaveLength(1);

  s.down = false;
  await flushOutbox();
  expect(outbox()).toEqual([]);
  expect(s.logs).toHaveLength(1);
});

it('keeps later changes in order behind the ones waiting', async () => {
  const s = server();
  await login('cliente1', '123456');
  s.down = true;
  const a = await api<{ id: string }>('/api/v2/nutritiondiary/', {
    method: 'POST',
    body: JSON.stringify({ plan: 5, ingredient: 1, amount: 100, datetime: new Date().toISOString() }),
  });
  s.down = false;
  // The connection is back, but this one waits behind the first.
  const b = await api<{ id: string }>('/api/v2/nutritiondiary/', {
    method: 'POST',
    body: JSON.stringify({ plan: 5, ingredient: 2, amount: 50, datetime: new Date().toISOString() }),
  });
  await waitFor(() => expect(outbox()).toEqual([]));
  expect(s.diary.map((x) => x.id)).toEqual([a.id, b.id]);
});

it('an item a queued edit moved out of a list comes back when a later queued edit moves it in again', () => {
  localStorage.clear();
  const entry = { id: 'x1', plan: 'p1', meal: 'm1', ingredient: 60, amount: '75', datetime: '' };
  enqueue(null, '/api/v2/nutritiondiary/x1/', 'PATCH', { meal: 'm2' });
  enqueue(null, '/api/v2/nutritiondiary/x1/', 'PATCH', { meal: 'm1' });
  const list = overlay(null, '/api/v2/nutritiondiary/?meal=m1', page([entry])) as Page<typeof entry>;
  expect(list.results).toEqual([{ ...entry, meal: 'm1' }]);
  expect(list.count).toBe(1);
  // While it is out, it is out.
  localStorage.clear();
  enqueue(null, '/api/v2/nutritiondiary/x1/', 'PATCH', { meal: 'm2' });
  expect((overlay(null, '/api/v2/nutritiondiary/?meal=m1', page([entry])) as Page<typeof entry>).results).toEqual([]);
  localStorage.clear();
});

it('a queued edit to the sorting field puts the item back in order', () => {
  localStorage.clear();
  const a = { id: 'a', plan: 'p1', meal: 'm1', ingredient: 60, amount: '75', datetime: '2026-12-15T08:00:00Z' };
  const b = { id: 'b', plan: 'p1', meal: 'm1', ingredient: 61, amount: '50', datetime: '2026-12-15T09:00:00Z' };
  // The first item is moved to the evening: it now goes after the second.
  enqueue(null, '/api/v2/nutritiondiary/a/', 'PATCH', { datetime: '2026-12-15T20:00:00Z' });
  const list = overlay(null, '/api/v2/nutritiondiary/?ordering=datetime', page([a, b])) as Page<typeof a>;
  expect(list.results.map((x) => x.id)).toEqual(['b', 'a']);
  localStorage.clear();
});

it('wipes the copy and the queue when signing out', async () => {
  const s = server();
  await login('cliente1', '123456');
  await api('/api/v2/routine/');
  s.down = true;
  await api('/api/v2/nutritiondiary/', { method: 'POST', body: JSON.stringify({ plan: 5, ingredient: 1, amount: 1, datetime: new Date().toISOString() }) });
  expect(Object.keys(localStorage).some((k) => k.startsWith('gt.off:'))).toBe(true);
  logout();
  expect(Object.keys(localStorage).filter((k) => k.startsWith('gt.off:') || k === 'gt.outbox')).toEqual([]);
});

it('trains without signal: the workout opens from the copy and a set ticked waits to be sent', async () => {
  const s = server();
  await login('cliente1', '123456');
  const user = userEvent.setup();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/ejercicios/entreno']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // Opened once with signal, so the copy is there.
  await screen.findByRole('region', { name: 'Press de Banca' });
  view.unmount();
  qc.clear();

  // In the gym, without signal.
  s.down = true;
  const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc2}>
      <MemoryRouter initialEntries={['/ejercicios/entreno']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const card = await screen.findByRole('region', { name: 'Press de Banca' });
  await user.click(within(card).getByRole('button', { name: 'Hecha serie 1 de Press de Banca' }));
  // The check and the rest timer are on screen at once, before any answer.
  expect(screen.getByRole('region', { name: 'Descanso' })).toBeInTheDocument();
  await waitFor(() => expect(within(card).getByRole('button', { name: 'Desmarcar serie 1 de Press de Banca' })).toBeInTheDocument());
  expect(outbox().map((c) => c.collection)).toEqual(['workoutsession', 'workoutlog']);
  expect(s.logs).toEqual([]);
  // The person is never told: it goes out by itself.
  expect(document.querySelector('.offline-strip')).toBeNull();
  expect(screen.queryByText(/sin señal|pendiente|enviar/i)).not.toBeInTheDocument();

  // Signal again: it goes out by itself.
  s.down = false;
  window.dispatchEvent(new Event('online'));
  await flushOutbox();
  await waitFor(() => expect(s.logs).toHaveLength(1));
  expect(s.logs[0]).toMatchObject({ exercise: 73, slot_entry: 543, weight: 40, repetitions: 8 });
  expect(within(card).getByRole('button', { name: 'Desmarcar serie 1 de Press de Banca' })).toBeInTheDocument();
});

it('with one bar of signal the copy answers instead of waiting', async () => {
  const s = server();
  await login('cliente1', '123456');
  const path = '/api/v2/workoutlog/?routine=86&ordering=-date&limit=500';
  s.logs.push({ id: 'a', exercise: 73, routine: 86, date: '2026-12-01T18:00:00Z' });
  await api(path);

  s.hang = true;
  const from = Date.now();
  expect((await api<Page<WorkoutLog>>(path)).results.map((l) => l.id)).toEqual(['a']);
  expect(Date.now() - from).toBeLessThan(2_000);
});

it('a set does not wait for a server that does not answer, and goes out as soon as the connection is back', async () => {
  const s = server();
  await login('cliente1', '123456');
  const stop = startOutboxSync(() => undefined);
  await api('/api/v2/workoutlog/?routine=86&ordering=-date&limit=500');
  s.hang = true;
  const from = Date.now();
  const log = await api<WorkoutLog>('/api/v2/workoutlog/', { method: 'POST', body: JSON.stringify({ routine: 86, exercise: 73, repetitions: 8, weight: 40 }) });
  expect(Date.now() - from).toBeLessThan(2_000);
  expect(outbox()).toHaveLength(1);

  // The request left hanging is not waited for: another one is made.
  s.hang = false;
  window.dispatchEvent(new Event('online'));
  await waitFor(() => expect(outbox()).toEqual([]));
  expect(s.logs.map((l) => l.id)).toEqual([log.id]);
  stop();
});

it('tells the person only about a set the server refuses for good', async () => {
  const s = server();
  await login('cliente1', '123456');
  s.down = true;
  await api('/api/v2/workoutlog/', { method: 'POST', body: JSON.stringify({ routine: 86, exercise: 73, repetitions: 8, weight: 40 }) });
  s.down = false;
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (u: string, i: RequestInit = {}) =>
    i.method === 'POST' ? new Response(JSON.stringify({ weight: ['No válido'] }), { status: 400 }) : real(u, i)));
  render(<OfflineNotice />);
  expect(screen.queryByRole('button', { name: 'Entendido' })).toBeNull();
  await flushOutbox();
  await userEvent.click(await screen.findByRole('button', { name: 'Entendido' }));
  expect(screen.queryByRole('button', { name: 'Entendido' })).toBeNull();
  expect(outbox()).toEqual([]);
});
