import { afterEach, expect, it, vi } from 'vitest';
import { hasSession, logout, refreshAccess } from '../api/auth';
import { OfflineError } from '../api/net';

afterEach(() => {
  logout();
  vi.unstubAllGlobals();
});

it.each([
  [502, '<html>Bad Gateway</html>'],
  [503, '<html>Service Unavailable</html>'],
  [429, '<html>429 Too Many Requests</html>'],
])('a server that cannot answer (%i) keeps the session', async (status, body) => {
  localStorage.setItem('gt.refresh', 'ref');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));
  await expect(refreshAccess()).rejects.toBeInstanceOf(OfflineError);
  expect(hasSession()).toBe(true);
  expect(localStorage.getItem('gt.refresh')).toBe('ref');
});

it('a refused refresh token ends the session', async () => {
  localStorage.setItem('gt.refresh', 'ref');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 400, errors: [] }), { status: 400 })));
  expect(await refreshAccess()).toBeNull();
  expect(hasSession()).toBe(false);
});

it('after the restart, the same token works again', async () => {
  localStorage.setItem('gt.refresh', 'ref');
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response('<html>Bad Gateway</html>', { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ meta: { access_token: 'acc', refresh_token: 'ref2' } }), { status: 200 })),
  );
  await expect(refreshAccess()).rejects.toBeInstanceOf(OfflineError);
  expect(await refreshAccess()).toBe('acc');
  expect(localStorage.getItem('gt.refresh')).toBe('ref2');
});
