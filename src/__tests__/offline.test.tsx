import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import App from '../App';
import { login, logout } from '../api/auth';
import { netFetch, OfflineError, retryUnlessOffline, TIMEOUT_MS } from '../api/net';
import { ApiError } from '../api/client';
import { MEAL_NAMES } from '../api/nutrition';
import { fakeFetch, page } from './fakeWger';

beforeEach(() => {
  logout();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('gives up after 15 seconds without an answer', async () => {
  vi.useFakeTimers();
  // A server that never answers, like a tailnet address with Tailscale off.
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    ),
  );
  const done = netFetch('https://server.test/api/v2/consent/').catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
  let settled = false;
  void done.then(() => (settled = true));
  await Promise.resolve();
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await done).toBeInstanceOf(OfflineError);
});

it('turns a failed fetch into OfflineError', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
  await expect(netFetch('https://server.test/')).rejects.toBeInstanceOf(OfflineError);
});

it('retries server errors once but never when offline', () => {
  expect(retryUnlessOffline(0, new OfflineError())).toBe(false);
  expect(retryUnlessOffline(0, new ApiError(500, '/x', null))).toBe(true);
  expect(retryUnlessOffline(1, new ApiError(500, '/x', null))).toBe(false);
});

it('shows «Sin conexión» with the sleepy cat instead of loading for ever, and Reintentar gets in', async () => {
  let online = true;
  fakeFetch((url) => {
    const p = url.pathname;
    if (p === '/allauth/app/v1/auth/login') return { body: { meta: { access_token: 'A', refresh_token: 'R' } } };
    if (p === '/api/v2/consent/') return { body: { required_version: '2026-12', accepted_version: '2026-12', accepted: null } };
    if (p === '/api/v2/userprofile/') return { body: { username: 'c1', email: '', birthdate: null, height: null, gender: null, time_zone: 'Europe/Madrid' } };
    if (p === '/api/v2/nutritionplan/') return { body: page([{ id: 'diary', description: 'Diario GT', only_logging: true, goal_energy: null }]) };
    if (p === '/api/v2/meal/') return { body: page(MEAL_NAMES.map((name, i) => ({ id: `m${i}`, plan: 'diary', name, time: null }))) };
    if (p.startsWith('/api/v2/')) return { body: page([]) };
  });
  await login('cliente1', '123456');
  const working = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string, init?: RequestInit) => (online ? working(input, init) : Promise.reject(new TypeError('Failed to fetch')))),
  );
  online = false;

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Sin conexión');
  expect(alert.querySelector('svg.sleepy-cat')).not.toBeNull();

  online = true;
  await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByRole('region', { name: 'Desayuno' })).toBeInTheDocument();
});
