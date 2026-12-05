import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const native = vi.hoisted(() => ({ value: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.value } }));

import { getAccess, hasSession, logout } from '../api/auth';
import {
  addPasskey,
  creationOptions,
  credentialJson,
  deviceName,
  forgetPasskeyServerCheck,
  loginWithPasskey,
  PasskeyCancelled,
  passkeysAvailable,
  PasswordNeeded,
  requestOptions,
} from '../api/passkeys';
import LoginPage from '../pages/LoginPage';
import { changePassword, PasswordChangedSignInAgain } from '../api/profile';
import { listPasskeys } from '../api/passkeys';
import PasskeysCard from '../components/PasskeysCard';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const bytes = (...b: number[]) => new Uint8Array(b).buffer;

/** What the browser hands back after the fingerprint. */
function assertion() {
  return {
    id: 'AQI',
    rawId: bytes(1, 2),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: { clientDataJSON: bytes(3), authenticatorData: bytes(4), signature: bytes(5), userHandle: bytes(6) },
    getClientExtensionResults: () => ({}),
  };
}

function attestation() {
  return {
    id: 'AQI',
    rawId: bytes(1, 2),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: { clientDataJSON: bytes(3), attestationObject: bytes(7), getTransports: () => ['internal'] },
    getClientExtensionResults: () => ({ credProps: { rk: true } }),
  };
}

const REQUEST = { publicKey: { challenge: 'AAEC', rpId: 'luigi.example.ts.net', userVerification: 'required', allowCredentials: [] } };
const CREATION = {
  publicKey: {
    challenge: 'AAEC',
    rp: { id: 'luigi.example.ts.net', name: 'CatTrainer' },
    user: { id: 'Mg', name: 'ana', displayName: 'ana' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    excludeCredentials: [{ id: 'AQI', type: 'public-key' }],
  },
};

let credentials: { get: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };

const CONFIG = { status: 200, data: { mfa: { supported_types: ['webauthn'], passkey_login_enabled: true } } };

beforeEach(() => {
  forgetPasskeyServerCheck();
  native.value = false;
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
  credentials = { get: vi.fn(async () => assertion()), create: vi.fn(async () => attestation()) };
  Object.defineProperty(navigator, 'credentials', { value: credentials, configurable: true });
});

afterEach(() => {
  logout();
  vi.unstubAllGlobals();
});

describe('passkeys', () => {
  it('are offered in browsers, not in the Android app', () => {
    expect(passkeysAvailable()).toBe(true);
    native.value = true;
    expect(passkeysAvailable()).toBe(false);
  });

  it('turn allauth JSON options into the bytes the browser wants', () => {
    const r = requestOptions(REQUEST);
    expect(new Uint8Array(r.challenge as ArrayBuffer)).toEqual(new Uint8Array([0, 1, 2]));
    const c = creationOptions(CREATION);
    expect(new Uint8Array(c.user.id as ArrayBuffer)).toEqual(new Uint8Array([50]));
    expect(new Uint8Array(c.excludeCredentials![0].id as ArrayBuffer)).toEqual(new Uint8Array([1, 2]));
  });

  it('send the credential back in base64url', () => {
    const j = credentialJson(assertion() as unknown as PublicKeyCredential);
    expect(j.rawId).toBe('AQI');
    expect(j.response).toEqual({ clientDataJSON: 'Aw', authenticatorData: 'BA', signature: 'BQ', userHandle: 'Bg' });
    const c = credentialJson(attestation() as unknown as PublicKeyCredential);
    expect(c.response).toEqual({ clientDataJSON: 'Aw', attestationObject: 'Bw', transports: ['internal'] });
    expect(c.clientExtensionResults).toEqual({ credProps: { rk: true } });
  });

  it('sign in with the fingerprint and keep the session', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json({ status: 200, data: { request_options: REQUEST }, meta: { session_token: 'st' } }))
        .mockResolvedValueOnce(json({ status: 200, meta: { access_token: 'acc', refresh_token: 'ref' } })),
    );
    await loginWithPasskey();
    expect(await getAccess()).toBe('acc');
    expect(hasSession()).toBe(true);
    const [url, init] = vi.mocked(fetch).mock.calls[1];
    expect(url).toBe('/allauth/app/v1/auth/webauthn/login');
    expect((init!.headers as Record<string, string>)['X-Session-Token']).toBe('st');
    expect(init!.credentials).toBe('omit');
    expect(JSON.parse(init!.body as string).credential.id).toBe('AQI');
    expect(credentials.get.mock.calls[0][0].publicKey.userVerification).toBe('required');
  });

  it('a closed fingerprint prompt is a quiet cancel', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ data: { request_options: REQUEST }, meta: { session_token: 'st' } })));
    credentials.get.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    await expect(loginWithPasskey()).rejects.toBeInstanceOf(PasskeyCancelled);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('a refused passkey tells to use the password', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json({ data: { request_options: REQUEST }, meta: { session_token: 'st' } }))
        .mockResolvedValueOnce(json({ status: 401, meta: { is_authenticated: false } }, 401)),
    );
    await expect(loginWithPasskey()).rejects.toThrow(/contraseña/);
    expect(hasSession()).toBe(false);
  });

  it('adding one asks for the password when allauth wants it', async () => {
    localStorage.setItem('gt.refresh', 'ref');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('tokens/refresh')
          ? json({ meta: { access_token: 'acc', refresh_token: 'ref2' } })
          : json({ status: 401, data: { flows: [{ id: 'reauthenticate' }] }, meta: { is_authenticated: true } }, 401),
      ),
    );
    await expect(addPasskey('iPhone')).rejects.toBeInstanceOf(PasswordNeeded);
    expect(credentials.create).not.toHaveBeenCalled();
  });

  it('adding one creates it on the device and sends it with its name', async () => {
    localStorage.setItem('gt.refresh', 'ref');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes('tokens/refresh')) return json({ meta: { access_token: 'acc', refresh_token: 'ref2' } });
        if (init?.method === 'POST') return json({ status: 200, data: { id: 3, type: 'webauthn' } });
        return json({ status: 200, data: { creation_options: CREATION } });
      }),
    );
    await addPasskey('iPhone');
    const post = vi.mocked(fetch).mock.calls.find(([, i]) => i?.method === 'POST' && !String(i.body).includes('refresh_token'));
    expect(JSON.parse(post![1]!.body as string)).toMatchObject({ name: 'iPhone', credential: { type: 'public-key' } });
    expect((post![1]!.headers as Record<string, string>).Authorization).toBe('Bearer acc');
  });

  it('a token whose session is gone (410) tries a refresh, then says to sign in again', async () => {
    localStorage.setItem('gt.refresh', 'ref');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('tokens/refresh') ? json({ status: 401 }, 401) : json({ status: 410, meta: { is_authenticated: false } }, 410),
      ),
    );
    await expect(listPasskeys()).rejects.toThrow(/vuelve a entrar/);
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('tokens/refresh'))).toBe(true);
  });

  it('name the device', () => {
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('iPhone');
    expect(deviceName('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('Android');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Ordenador Windows');
  });
});

describe('screens', () => {
  it('the login offers the fingerprint in browsers only', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(CONFIG)));
    const { unmount } = render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('button', { name: 'Entrar con huella o cara' })).toBeTruthy();
    unmount();
    native.value = true;
    forgetPasskeyServerCheck();
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: 'Entrar con huella o cara' })).toBeNull();
  });

  it('the login hides it where the gateway keeps passkeys closed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>404</html>', { status: 404 })));
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('button', { name: 'Entrar con huella o cara' })).toBeNull();
  });

  it('Ajustes asks for the password, then creates the passkey', async () => {
    localStorage.setItem('gt.refresh', 'ref');
    let confirmed = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes('tokens/refresh')) return json({ meta: { access_token: 'acc', refresh_token: 'ref2' } });
        if (url.includes('login-challenge')) return json({}, 404);
        if (url.endsWith('/config')) return json(CONFIG);
        if (url.endsWith('/account/authenticators')) return json({ status: 200, data: [] });
        if (url.includes('reauthenticate')) {
          confirmed = JSON.parse(init!.body as string).password === 'secreto';
          return confirmed ? json({ status: 200, meta: { is_authenticated: true } }) : json({ status: 400 }, 400);
        }
        if (!confirmed) return json({ status: 401, meta: { is_authenticated: true } }, 401);
        if (init?.method === 'POST') return json({ status: 200, data: { id: 3 } });
        return json({ status: 200, data: { creation_options: CREATION } });
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PasskeysCard />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Crear passkey en este dispositivo' }));
    fireEvent.change(await screen.findByLabelText('Confirma tu contraseña'), { target: { value: 'secreto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    // Safari opens the fingerprint prompt only right after a tap: one more.
    fireEvent.click(await screen.findByRole('button', { name: 'Usar mi huella o cara' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(credentials.create).toHaveBeenCalled());
    expect(await screen.findByRole('status')).toBeTruthy();
  });
});

describe('password change', () => {
  it('when signing in again needs the email code, says the password did change', async () => {
    localStorage.setItem('gt.refresh', 'ref');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('tokens/refresh')) return json({ meta: { access_token: 'acc', refresh_token: 'ref2' } });
        if (url.includes('password/change')) return json({ status: 200 });
        if (url.includes('login-challenge')) return json({}, 404);
        return json({ status: 400, errors: [{ code: 'email_code_required' }] }, 400);
      }),
    );
    await expect(changePassword('LiloySalem', 'antigua-larga', 'nueva-muy-larga')).rejects.toBeInstanceOf(
      PasswordChangedSignInAgain,
    );
  });
});
