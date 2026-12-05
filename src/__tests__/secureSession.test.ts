import { fakeFetch } from './fakeWger';

// The Android app's Keystore plugin, played by an in-memory map.
const store = new Map<string, string>();
const available = { value: true };
vi.mock('../lib/secureToken', () => ({
  secureStoreAvailable: () => available.value,
  secureToken: () => ({
    get: async ({ key }: { key: string }) => ({ value: store.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => void store.set(key, value),
    remove: async ({ key }: { key: string }) => void store.delete(key),
  }),
}));

async function freshAuth() {
  vi.resetModules();
  return import('../api/auth');
}

beforeEach(() => {
  store.clear();
  localStorage.clear();
  available.value = true;
});
afterEach(() => vi.unstubAllGlobals());

describe('session token in the Android Keystore', () => {
  it('keeps the refresh token in the secure store, not in localStorage', async () => {
    const auth = await freshAuth();
    await auth.loadSession();
    fakeFetch(() => ({ body: { meta: { access_token: 'A1', refresh_token: 'R1' } } }));
    await auth.login('cliente1', 'x');
    await auth.sessionSaved();
    expect(store.get('gt.refresh')).toBe('R1');
    expect(localStorage.getItem('gt.refresh')).toBeNull();
  });

  it('stays signed in after a restart and stores the rotated token', async () => {
    store.set('gt.refresh', 'R1');
    const auth = await freshAuth();
    await auth.loadSession();
    expect(auth.hasSession()).toBe(true);
    fakeFetch(() => ({ body: { meta: { access_token: 'A2', refresh_token: 'R2' } } }));
    expect(await auth.getAccess()).toBe('A2');
    await auth.sessionSaved();
    expect(store.get('gt.refresh')).toBe('R2');
  });

  it('moves the token of an older version out of localStorage', async () => {
    localStorage.setItem('gt.refresh', 'OLD');
    const auth = await freshAuth();
    await auth.loadSession();
    expect(auth.hasSession()).toBe(true);
    expect(store.get('gt.refresh')).toBe('OLD');
    expect(localStorage.getItem('gt.refresh')).toBeNull();
  });

  it('forgets the token on logout', async () => {
    store.set('gt.refresh', 'R1');
    const auth = await freshAuth();
    await auth.loadSession();
    auth.logout();
    await auth.sessionSaved();
    expect(auth.hasSession()).toBe(false);
    expect(store.has('gt.refresh')).toBe(false);
  });

  it('uses localStorage on the web', async () => {
    available.value = false;
    const auth = await freshAuth();
    await auth.loadSession();
    fakeFetch(() => ({ body: { meta: { access_token: 'A1', refresh_token: 'R1' } } }));
    await auth.login('u', 'p');
    expect(localStorage.getItem('gt.refresh')).toBe('R1');
    expect(store.size).toBe(0);
  });
});
