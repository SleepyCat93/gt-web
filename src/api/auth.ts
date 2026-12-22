import { appHeaders, serverUrl } from './server';
import { jsonOf, netFetch, OfflineError } from './net';
/**
 * Sign-in against wger's allauth "app" API (JWT). The access token lives in
 * memory only; the refresh token is kept so a reload stays signed in: in the
 * Android Keystore in the app (see loadSession), in localStorage on the web.
 * Tokens rotate on every refresh.
 */
import { setActingAs } from './acting';
import { forgetOffline } from './offline';
import { isChallenge, solveChallenge } from '../lib/altcha';
import { secureToken, secureStoreAvailable } from '../lib/secureToken';

const REFRESH_KEY = 'gt.refresh';

let accessToken: string | null = null;
let refreshing: Promise<string | null> | null = null;
/** Bumped on every logout, so a refresh in flight knows it lost the race. */
let sessionEpoch = 0;

export class AuthError extends Error {}

/** The account needs the code just sent to its email (trainers). */
export class CodeRequiredError extends AuthError {}

/**
 * The refresh token as the app keeps it in the Keystore, mirrored in memory so
 * reads stay synchronous. `undefined` means the secure store is not in use
 * (web, tests, or it failed): then localStorage is the store.
 */
let secureRefresh: string | null | undefined;
let secureWrites: Promise<unknown> = Promise.resolve();

/**
 * Load the session before the app starts. In the Android app it reads the
 * token from the Keystore and moves an older one out of localStorage (1.6 and
 * before kept it there in plain text).
 */
export async function loadSession(): Promise<void> {
  if (!secureStoreAvailable()) return;
  try {
    let { value } = await secureToken().get({ key: REFRESH_KEY });
    const legacy = localStorage.getItem(REFRESH_KEY);
    if (legacy) {
      if (!value) {
        await secureToken().set({ key: REFRESH_KEY, value: legacy });
        value = legacy;
      }
      localStorage.removeItem(REFRESH_KEY);
    }
    secureRefresh = value ?? null;
  } catch {
    // Keystore not usable on this phone: keep the old behaviour.
    secureRefresh = undefined;
  }
}

/** Wait for pending Keystore writes (tests, and before the app is closed). */
export function sessionSaved(): Promise<unknown> {
  return secureWrites;
}

function readRefresh(): string | null {
  if (secureRefresh !== undefined) return secureRefresh;
  try {
    return localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

function writeRefresh(token: string | null) {
  if (secureRefresh !== undefined) {
    secureRefresh = token;
    // In order, so a rotated token never ends up under an older one.
    secureWrites = secureWrites
      .then(() => (token ? secureToken().set({ key: REFRESH_KEY, value: token }) : secureToken().remove({ key: REFRESH_KEY })))
      .catch(() => undefined);
    return;
  }
  try {
    if (token) localStorage.setItem(REFRESH_KEY, token);
    else localStorage.removeItem(REFRESH_KEY);
  } catch {
    // Private mode: stay signed in for this tab only.
  }
}

interface TokenPair {
  access_token?: string;
  refresh_token?: string;
}

function pickTokens(body: unknown): TokenPair {
  const b = body as { meta?: TokenPair; data?: TokenPair } | null;
  return {
    access_token: b?.meta?.access_token ?? b?.data?.access_token,
    refresh_token: b?.meta?.refresh_token ?? b?.data?.refresh_token,
  };
}

/** What to tell the user for a failed sign-in, by HTTP status. */
export function loginErrorMessage(status: number, body: unknown): string {
  const tooMany = 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
  // Lockouts come as plain text (django-axes) or HTML (the gateway's rate limit).
  if (status === 429) return tooMany;
  // A proxy error page (HTML) means wger itself was not reached.
  if (body === null || status === 502 || status === 503 || status === 504)
    return 'No se puede conectar con el servidor. Inténtalo más tarde.';
  // allauth's own limit per user answers 400 with this code.
  const errors = (body as { errors?: { code?: string }[] } | null)?.errors;
  if (errors?.some((e) => e.code === 'too_many_login_attempts')) return tooMany;
  if (errors?.some((e) => e.code === 'email_code_invalid')) return 'Código incorrecto o caducado. Pide uno nuevo.';
  if (errors?.some((e) => e.code === 'email_code_limit')) return 'Demasiados códigos enviados. Espera una hora.';
  if (errors?.some((e) => e.code === 'login_challenge_failed'))
    return 'No se pudo completar la comprobación de seguridad. Vuelve a intentarlo.';
  if (status === 400 || status === 401) return 'Usuario o contraseña incorrectos';
  if (status === 403) return tooMany;
  return `Error inesperado (código ${status}).`;
}

/**
 * The solved login challenge, or nothing when the server has the check off
 * (404) or cannot be asked: then the login itself tells what went wrong.
 */
export async function challengeHeader(): Promise<Record<string, string>> {
  try {
    const res = await netFetch(serverUrl('/api/v2/login-challenge/'), {
      credentials: 'omit',
      headers: { Accept: 'application/json', ...appHeaders() },
    });
    if (!res.ok) return {};
    const challenge: unknown = await res.json().catch(() => null);
    if (!isChallenge(challenge)) return {};
    const solution = await solveChallenge(challenge);
    return solution ? { 'X-Altcha': solution } : {};
  } catch {
    return {};
  }
}

export async function login(username: string, password: string, code?: string): Promise<void> {
  const field = username.includes('@') ? 'email' : 'username';
  const proof = await challengeHeader();
  const res = await netFetch(serverUrl('/allauth/app/v1/auth/login'), {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', ...appHeaders(), ...proof, ...(code ? { 'X-Login-Code': code } : {}) },
    body: JSON.stringify({ [field]: username, password }),
  });
  const body: unknown = await res.json().catch(() => null);
  const tokens = pickTokens(body);
  const errors = (body as { errors?: { code?: string }[] } | null)?.errors;
  if (res.status === 400 && errors?.some((e) => e.code === 'email_code_required'))
    throw new CodeRequiredError('Te hemos enviado un código a tu correo.');
  if (!res.ok || !tokens.access_token) throw new AuthError(loginErrorMessage(res.status, body));
  acceptTokens(body);
}

/**
 * Start the session from a sign-in answer that carries tokens (password or
 * passkey). False when it carries none.
 */
export function acceptTokens(body: unknown): boolean {
  const tokens = pickTokens(body);
  if (!tokens.access_token) return false;
  accessToken = tokens.access_token;
  writeRefresh(tokens.refresh_token ?? null);
  return true;
}

const sessionListeners = new Set<() => void>();

/** Called when the session ends (sign-out or a refresh the server refused). */
export function subscribeSession(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

// Another tab signing out removes the refresh token: follow it.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key === REFRESH_KEY && !e.newValue && accessToken !== null) logout({ revoke: false });
  });

/**
 * Phone-wide settings that belong to whoever is signed in: Health Connect sync
 * would otherwise send this phone's steps and sleep to the next account.
 */
// What belongs to the account, not to the device: the next person who signs
// in on this phone must not see or continue it. The workout in progress is
// kept under the account's own sign-in (owner null), so it would show up as
// the next account's; the picked routines and the error log name its pages.
const PER_ACCOUNT_KEYS = [
  'gt.healthConnect',
  'gt.appLock',
  'gt.appLockOffered',
  'gt.workout',
  'gt.routine',
  'gt:errors',
];

/**
 * End the session on the server too (allauth deletes it, so every refresh
 * token of this sign-in stops working at once): a token copied from this
 * device is useless after «Cerrar sesión». Best effort, in the background:
 * without network the local sign-out still happens.
 */
function revokeOnServer(access: string | null, refresh: string | null): void {
  if (!access && !refresh) return;
  void (async () => {
    try {
      let token = access;
      if (!token && refresh) {
        const res = await netFetch(serverUrl('/allauth/app/v1/tokens/refresh'), {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json', ...appHeaders() },
          body: JSON.stringify({ refresh_token: refresh }),
        });
        if (!res.ok) return;
        token = pickTokens(await res.json()).access_token ?? null;
      }
      if (!token) return;
      await netFetch(serverUrl('/allauth/app/v1/auth/session'), {
        method: 'DELETE',
        credentials: 'omit',
        keepalive: true,
        headers: { Authorization: `Bearer ${token}`, ...appHeaders() },
      });
    } catch {
      // No network or server down: the tokens still expire on their own.
    }
  })();
}

/**
 * Sign out on this device and, unless the server already ended the session
 * (`revoke: false`), on the server.
 */
export function logout({ revoke = true }: { revoke?: boolean } = {}) {
  if (revoke) revokeOnServer(accessToken, readRefresh());
  // Any refresh still in flight must not bring the session back to life,
  // nor answer for the next session: a sign-in right after must start its own.
  sessionEpoch++;
  refreshing = null;
  accessToken = null;
  writeRefresh(null);
  try {
    PER_ACCOUNT_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Private mode: nothing was stored.
  }
  setActingAs(null);
  // The copy for use without a connection holds workouts and diet: it goes too.
  forgetOffline();
  // Medication reminders name the account's medicines and doses: none stay
  // scheduled for whoever picks up the phone next. Loaded lazily, it pulls in
  // the native plugin.
  void import('./reminders').then((r) => r.forgetReminders()).catch(() => undefined);
  void import('./webPush').then((w) => w.forgetWebPush()).catch(() => undefined);
  sessionListeners.forEach((l) => l());
}

export function hasSession(): boolean {
  return accessToken !== null || readRefresh() !== null;
}

/** The refresh token itself was refused, so signing in again is the only way on. */
export function refreshRefused(status: number): boolean {
  return status === 400 || status === 401 || status === 403;
}

/** Get a new access token with the stored refresh token (one request at a time). */
export function refreshAccess(): Promise<string | null> {
  if (refreshing) return refreshing;
  const refresh = readRefresh();
  if (!refresh) {
    // Signed out elsewhere (another tab, cleared site data): end it here too.
    if (accessToken !== null || sessionListeners.size) logout({ revoke: false });
    return Promise.resolve(null);
  }
  const epoch = sessionEpoch;
  refreshing = (async () => {
    try {
      const res = await netFetch(serverUrl('/allauth/app/v1/tokens/refresh'), {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json', ...appHeaders() },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (!res.ok) {
        // Only the server's own «no» to this token ends the session (allauth
        // answers 400, or 401/403). A restart (502/503/504), a rate limit
        // (429) or a proxy page is a server that cannot answer right now:
        // keep the token and try again later, as with no network.
        if (refreshRefused(res.status)) {
          // A «no» to the token of a session that already ended says nothing
          // about the one signed in since: only the session it was for ends.
          if (epoch === sessionEpoch) logout({ revoke: false });
          return null;
        }
        throw new OfflineError();
      }
      const tokens = pickTokens(await jsonOf(res));
      // Signed out while the request was in flight: the new tokens belong to
      // nobody here, and assigning them would keep the app «signed in». But
      // the server already rotated the pair, and logout's revoke may have
      // raced this very exchange: revoke the rotated tokens so no copy of
      // the old session survives server-side.
      if (epoch !== sessionEpoch) {
        void revokeOnServer(tokens.access_token ?? null, tokens.refresh_token ?? null);
        return null;
      }
      accessToken = tokens.access_token ?? null;
      if (tokens.refresh_token) writeRefresh(tokens.refresh_token);
      return accessToken;
    } finally {
      // After a sign-out, «refreshing» belongs to the next session (logout
      // cleared it, and a newer refresh may have taken its place).
      if (epoch === sessionEpoch) refreshing = null;
    }
  })();
  return refreshing;
}

export async function getAccess(): Promise<string | null> {
  return accessToken ?? refreshAccess();
}
