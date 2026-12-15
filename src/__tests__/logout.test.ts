import { afterEach, describe, expect, it, vi } from 'vitest';
import { acceptTokens, hasSession, logout } from '../api/auth';

it("forgets this phone's Health Connect sync on sign-out, so the next account does not get its data", () => {
  localStorage.setItem('gt.healthConnect', JSON.stringify({ on: true, last: null }));
  localStorage.setItem('gt.weightUnit', 'kg');
  logout();
  expect(localStorage.getItem('gt.healthConnect')).toBeNull();
  expect(localStorage.getItem('gt.weightUnit')).toBe('kg');
});

it('forgets the workout in progress, the picked routines and the error log on sign-out', () => {
  localStorage.setItem('gt.workout', JSON.stringify({ owner: null, routineId: 3, day: '2026-12-15' }));
  localStorage.setItem('gt.routine', JSON.stringify({ '': 3 }));
  localStorage.setItem('gt:errors', JSON.stringify([{ at: 'x', page: '/clientes/7', message: 'm' }]));
  localStorage.setItem('gt.restSound', 'on');
  logout();
  expect(localStorage.getItem('gt.workout')).toBeNull();
  expect(localStorage.getItem('gt.routine')).toBeNull();
  expect(localStorage.getItem('gt:errors')).toBeNull();
  // Settings of the device stay
  expect(localStorage.getItem('gt.restSound')).toBe('on');
});

describe('signing out ends the session on the server', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('deletes the server session with the access token', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    acceptTokens({ meta: { access_token: 'acc', refresh_token: 'ref' } });
    logout();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/allauth\/app\/v1\/auth\/session$/);
    expect(init.method).toBe('DELETE');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer acc');
    expect(hasSession()).toBe(false);
  });

  it('after a reload (refresh token only) it gets an access token first', async () => {
    localStorage.setItem('gt.refresh', 'ref');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ meta: { access_token: 'acc2' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    logout();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(init.method).toBe('DELETE');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer acc2');
  });

  it('without network it still signs out here', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    acceptTokens({ meta: { access_token: 'acc', refresh_token: 'ref' } });
    logout();
    expect(hasSession()).toBe(false);
  });

  it('a session the server already ended is not deleted again', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    acceptTokens({ meta: { access_token: 'acc', refresh_token: 'ref' } });
    logout({ revoke: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
