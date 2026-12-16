import { afterEach, describe, expect, it, vi } from 'vitest';
import { acceptTokens, hasSession, logout, refreshAccess } from '../api/auth';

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

  it('signing out while a token refresh is in flight also ends the session the refresh rotated', async () => {
    let answer!: (r: Response) => void;
    const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
      /\/tokens\/refresh$/.test(url) ? new Promise<Response>((r) => (answer = r)) : Promise.resolve(new Response(null, { status: 401 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    acceptTokens({ meta: { access_token: 'acc', refresh_token: 'ref' } });
    const refreshed = refreshAccess();
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    logout();
    // The server answers the refresh after the sign-out, with a new pair.
    answer(new Response(JSON.stringify({ meta: { access_token: 'acc2', refresh_token: 'ref2' } }), { status: 200 }));
    expect(await refreshed).toBeNull();
    expect(hasSession()).toBe(false);
    expect(localStorage.getItem('gt.refresh')).toBeNull();
    await vi.waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([, init]) =>
            init?.method === 'DELETE' &&
            (init.headers as Record<string, string>).Authorization === 'Bearer acc2',
        ),
      ).toBe(true),
    );
  });

  it('a refresh from before signing out does not answer for the session signed in after', async () => {
    const answers: ((r: Response) => void)[] = [];
    const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
      /\/tokens\/refresh$/.test(url) ? new Promise<Response>((r) => answers.push(r)) : Promise.resolve(new Response(null, { status: 401 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const tokens = (access: string, refresh: string) => new Response(JSON.stringify({ meta: { access_token: access, refresh_token: refresh } }), { status: 200 });
    acceptTokens({ meta: { access_token: 'acc', refresh_token: 'ref' } });
    const old = refreshAccess();
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    logout();
    // Someone signs in again before the old refresh has an answer.
    acceptTokens({ meta: { access_token: 'acc3', refresh_token: 'ref3' } });
    const fresh = refreshAccess();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[0](tokens('acc2', 'ref2'));
    answers[1](tokens('acc4', 'ref4'));
    expect(await old).toBeNull();
    expect(await fresh).toBe('acc4');
    expect(localStorage.getItem('gt.refresh')).toBe('ref4');
  });

  it('the server refusing a refresh from before signing out does not sign out the session signed in after', async () => {
    let answer!: (r: Response) => void;
    const fetchMock = vi.fn((url: string, _init?: RequestInit) =>
      /\/tokens\/refresh$/.test(url) ? new Promise<Response>((r) => (answer = r)) : Promise.resolve(new Response(null, { status: 401 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    acceptTokens({ meta: { access_token: 'acc', refresh_token: 'ref' } });
    const old = refreshAccess();
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    logout();
    acceptTokens({ meta: { access_token: 'acc3', refresh_token: 'ref3' } });
    // The old token was revoked by the sign-out: the server refuses it.
    answer(new Response('{}', { status: 400 }));
    expect(await old).toBeNull();
    expect(hasSession()).toBe(true);
    expect(localStorage.getItem('gt.refresh')).toBe('ref3');
  });

  it('a session the server already ended is not deleted again', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    acceptTokens({ meta: { access_token: 'acc', refresh_token: 'ref' } });
    logout({ revoke: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
