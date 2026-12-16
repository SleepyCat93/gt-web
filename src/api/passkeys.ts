import { Capacitor } from '@capacitor/core';
import { appHeaders, serverUrl } from './server';
import { netFetch } from './net';
import { acceptTokens, AuthError, challengeHeader, getAccess, refreshAccess } from './auth';
import { forgetPasskeyHere, markPasskeyHere } from '../lib/passkeyHints';

/**
 * Passkeys (WebAuthn) through wger's allauth "app" API: sign in with the
 * fingerprint, face or PIN of this device instead of the password and, for
 * trainers, instead of the email code. The fingerprint never leaves the
 * device; the server keeps only the passkey's public key.
 *
 * A passkey belongs to the host name (its RP ID), so it works on every port
 * of luigi.…ts.net. Not in the Android app: Android only lets an app use a
 * site's passkeys when the site publishes /.well-known/assetlinks.json on
 * port 443, which is the private tailnet here.
 */

const LOGIN = '/allauth/app/v1/auth/webauthn/login';
const PASSKEYS = '/allauth/app/v1/account/authenticators/webauthn';
const AUTHENTICATORS = '/allauth/app/v1/account/authenticators';
const REAUTHENTICATE = '/allauth/app/v1/auth/reauthenticate';

export function passkeysAvailable(): boolean {
  return (
    !Capacitor.isNativePlatform() &&
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.get === 'function'
  );
}

let serverCheck: Promise<boolean> | null = null;

/**
 * Whether this address lets passkeys through: the public gateway keeps
 * allauth's routes closed (404) until passkeys are opened there, and then the
 * button and the Ajustes card stay hidden. Asked once per page load.
 */
export function passkeysOnServer(): Promise<boolean> {
  if (!passkeysAvailable()) return Promise.resolve(false);
  serverCheck ??= netFetch(serverUrl('/allauth/app/v1/config'), {
    credentials: 'omit',
    headers: { Accept: 'application/json', ...appHeaders() },
  })
    .then(async (res) => {
      if (!res.ok) return false;
      const body = (await readJson(res)) as { data?: { mfa?: { passkey_login_enabled?: boolean } } } | null;
      return body?.data?.mfa?.passkey_login_enabled === true;
    })
    .catch(() => {
      serverCheck = null;
      return false;
    });
  return serverCheck;
}

/** Tests: ask the server again. */
export function forgetPasskeyServerCheck() {
  serverCheck = null;
}

/** The user closed the fingerprint/face prompt or it timed out: say nothing loud. */
export class PasskeyCancelled extends Error {
  constructor() {
    super('Cancelado.');
  }
}

/** Adding or removing a passkey needs the password again (allauth asks for it). */
export class PasswordNeeded extends Error {
  constructor() {
    super('Escribe tu contraseña para continuar.');
  }
}

export class PasskeyError extends Error {
  constructor(
    message: string,
    /** The HTTP status behind it, when the server answered with one. */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'PasskeyError';
  }
}

/** This device already holds a passkey for the account (the server listed it). */
export class PasskeyAlreadyHere extends PasskeyError {
  constructor() {
    super('Este dispositivo ya tiene una passkey para tu cuenta.');
  }
}

// --- base64url <-> bytes (WebAuthn's JSON form) ---------------------------

function fromB64url(value: string): ArrayBuffer {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function toB64url(buf: ArrayBuffer | ArrayBufferView | null | undefined): string | undefined {
  if (!buf) return undefined;
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface JsonDescriptor {
  id: string;
  type: string;
  transports?: string[];
}

type JsonOptions = Record<string, unknown> & {
  challenge: string;
  user?: { id: string; name: string; displayName: string };
  allowCredentials?: JsonDescriptor[];
  excludeCredentials?: JsonDescriptor[];
};

function descriptors(list: JsonDescriptor[] | undefined): PublicKeyCredentialDescriptor[] | undefined {
  return list?.map((d) => ({ ...d, id: fromB64url(d.id) }) as PublicKeyCredentialDescriptor);
}

/** allauth answers {publicKey: {...}} in WebAuthn's JSON form; the browser wants bytes. */
export function requestOptions(json: { publicKey?: JsonOptions } & Partial<JsonOptions>): PublicKeyCredentialRequestOptions {
  const o = (json.publicKey ?? json) as JsonOptions;
  return { ...o, challenge: fromB64url(o.challenge), allowCredentials: descriptors(o.allowCredentials) } as PublicKeyCredentialRequestOptions;
}

export function creationOptions(json: { publicKey?: JsonOptions } & Partial<JsonOptions>): PublicKeyCredentialCreationOptions {
  const o = (json.publicKey ?? json) as JsonOptions;
  return {
    ...o,
    challenge: fromB64url(o.challenge),
    user: { ...o.user!, id: fromB64url(o.user!.id) },
    excludeCredentials: descriptors(o.excludeCredentials),
  } as PublicKeyCredentialCreationOptions;
}

/** The credential the browser made or used, in the JSON form allauth reads. */
export function credentialJson(cred: PublicKeyCredential): Record<string, unknown> {
  const r = cred.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse;
  const response: Record<string, unknown> = { clientDataJSON: toB64url(r.clientDataJSON) };
  if ('attestationObject' in r && r.attestationObject) {
    response.attestationObject = toB64url(r.attestationObject);
    response.transports = typeof r.getTransports === 'function' ? r.getTransports() : [];
  } else {
    response.authenticatorData = toB64url(r.authenticatorData);
    response.signature = toB64url(r.signature);
    response.userHandle = toB64url(r.userHandle);
  }
  return {
    id: cred.id,
    rawId: toB64url(cred.rawId),
    type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    response,
    clientExtensionResults: cred.getClientExtensionResults?.() ?? {},
  };
}

/** Run the browser's prompt; a closed prompt becomes PasskeyCancelled. */
async function prompt<T>(run: () => Promise<T | null>): Promise<T> {
  try {
    const out = await run();
    if (!out) throw new PasskeyCancelled();
    return out;
  } catch (err) {
    if (err instanceof PasskeyCancelled) throw err;
    const name = (err as { name?: string } | null)?.name;
    if (name === 'NotAllowedError' || name === 'AbortError') throw new PasskeyCancelled();
    if (name === 'InvalidStateError') {
      markPasskeyHere();
      throw new PasskeyAlreadyHere();
    }
    throw new PasskeyError('Este navegador no ha podido usar la passkey.');
  }
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  return (await res.json().catch(() => null)) as Record<string, unknown> | null;
}

// --- Sign in -------------------------------------------------------------

/**
 * The browser can offer the passkey in the «Usuario» field's suggestions
 * (WebAuthn conditional mediation): Safari 16+, Chrome 108+, Edge, Firefox 119+.
 */
export async function passkeyAutofillAvailable(): Promise<boolean> {
  if (!passkeysAvailable()) return false;
  const pkc = window.PublicKeyCredential as unknown as { isConditionalMediationAvailable?: () => Promise<boolean> };
  if (typeof pkc.isConditionalMediationAvailable !== 'function') return false;
  return pkc.isConditionalMediationAvailable().catch(() => false);
}

export interface PasskeyLoginOptions {
  /** Wait quietly for the user to pick the passkey in the field's suggestions. */
  autofill?: boolean;
  signal?: AbortSignal;
}

/**
 * Sign in with a passkey of this device (or a phone nearby, by QR). No user
 * name: the passkey says whose it is (a discoverable credential).
 */
export async function loginWithPasskey({ autofill = false, signal }: PasskeyLoginOptions = {}): Promise<void> {
  const headers = { Accept: 'application/json', ...appHeaders() };
  const start = await netFetch(serverUrl(LOGIN), { credentials: 'omit', headers, signal });
  const startBody = await readJson(start);
  const options = (startBody?.data as { request_options?: { publicKey?: JsonOptions } } | undefined)?.request_options;
  const session = (startBody?.meta as { session_token?: string } | undefined)?.session_token;
  if (!start.ok || !options || !session) throw new AuthError('No se puede entrar con passkey ahora. Usa tu contraseña.');

  const cred = await prompt(
    () =>
      navigator.credentials.get({
        publicKey: requestOptions(options),
        ...(autofill ? { mediation: 'conditional' as CredentialMediationRequirement } : {}),
        ...(signal ? { signal } : {}),
      }) as Promise<PublicKeyCredential | null>,
  );

  const res = await netFetch(serverUrl(LOGIN), {
    method: 'POST',
    credentials: 'omit',
    headers: { ...headers, 'Content-Type': 'application/json', 'X-Session-Token': session },
    body: JSON.stringify({ credential: credentialJson(cred) }),
  });
  const body = await readJson(res);
  if (res.status === 429) throw new AuthError('Demasiados intentos. Espera unos minutos y vuelve a probar.');
  if (!res.ok || !acceptTokens(body)) {
    // Most often the passkey was removed in Ajustes: stop putting it first here.
    forgetPasskeyHere();
    throw new AuthError('No se ha podido entrar con esa passkey. Usa tu contraseña o crea una nueva en Ajustes.');
  }
  markPasskeyHere();
}

// --- Manage (Ajustes) ----------------------------------------------------

/** A request to allauth's account API with the user's token. */
async function account(path: string, init: RequestInit = {}): Promise<Record<string, unknown> | null> {
  const go = (token: string | null) =>
    netFetch(serverUrl(path), {
      ...init,
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        ...appHeaders(),
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  let res = await go(await getAccess());
  let body = await readJson(res);
  const signedIn = () => (body?.meta as { is_authenticated?: boolean } | undefined)?.is_authenticated;
  // 410: the server no longer has the session behind this token (signed out
  // elsewhere, password changed): a refresh tells whether it can go on.
  if (res.status === 410 || (res.status === 401 && !signedIn())) {
    const fresh = await refreshAccess();
    if (!fresh) throw new AuthError('Tu sesión ha caducado. Cierra sesión y vuelve a entrar.');
    res = await go(fresh);
    body = await readJson(res);
  }
  // Signed in, but allauth wants the password again before touching passkeys.
  if (res.status === 401 && signedIn()) throw new PasswordNeeded();
  if (res.status === 401 || res.status === 410) throw new AuthError('Tu sesión ha caducado. Cierra sesión y vuelve a entrar.');
  if (res.status === 429) throw new PasskeyError('Demasiados intentos. Espera unos minutos y vuelve a probar.', 429);
  if (!res.ok) {
    const message = (body?.errors as { message?: string }[] | undefined)?.[0]?.message;
    throw new PasskeyError(message ?? `El servidor no lo ha aceptado (código ${res.status}).`, res.status);
  }
  return body;
}

export interface Passkey {
  id: number;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export async function listPasskeys(): Promise<Passkey[]> {
  const body = await account(AUTHENTICATORS);
  const list = (body?.data ?? []) as { id: number; type: string; name?: string; created_at: number; last_used_at: number | null }[];
  return list
    .filter((a) => a.type === 'webauthn')
    .map((a) => ({ id: a.id, name: a.name ?? 'Passkey', createdAt: a.created_at, lastUsedAt: a.last_used_at }));
}

/**
 * Confirm the password (allauth's reauthentication, valid a few minutes). It
 * goes through the same checks as the login, so it carries the solved ALTCHA.
 */
export async function confirmPassword(password: string): Promise<void> {
  try {
    const proof = await challengeHeader();
    await account(REAUTHENTICATE, { method: 'POST', headers: proof, body: JSON.stringify({ password }) });
  } catch (err) {
    // Only allauth's «no» to the password (400) becomes «Contraseña
    // incorrecta.»: a rate limit or a server failure keeps its own message
    // instead of blaming the password.
    if (err instanceof PasskeyError && (err.status === undefined || err.status === 400))
      throw new PasskeyError('Contraseña incorrecta.');
    if (err instanceof PasswordNeeded) throw new PasskeyError('Contraseña incorrecta.');
    throw err;
  }
}

let reauthInFlight: Promise<void> | null = null;

/**
 * Right after a password sign-in: confirm the password in the background, so
 * the passkey offer that follows can create one without asking for it again.
 * Best effort; addPasskey waits for it.
 */
export function confirmPasswordInBackground(password: string) {
  const run = confirmPassword(password)
    .catch(() => undefined)
    .finally(() => {
      if (reauthInFlight === run) reauthInFlight = null;
    });
  reauthInFlight = run;
}

/** A name that tells the user's devices apart in the list. */
export function deviceName(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent): string {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Ordenador Windows';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Ordenador Linux';
  return 'Mi dispositivo';
}

/** Create a passkey on this device. Throws PasswordNeeded first if allauth wants it. */
export async function addPasskey(name = deviceName()): Promise<void> {
  if (reauthInFlight) await reauthInFlight;
  const start = await account(`${PASSKEYS}?passwordless`);
  const options = (start?.data as { creation_options?: { publicKey?: JsonOptions } } | undefined)?.creation_options;
  if (!options) throw new PasskeyError('El servidor no ha dado los datos para crear la passkey.');
  const cred = await prompt(
    () => navigator.credentials.create({ publicKey: creationOptions(options) }) as Promise<PublicKeyCredential | null>,
  );
  await account(PASSKEYS, { method: 'POST', body: JSON.stringify({ name: name.slice(0, 100), credential: credentialJson(cred) }) });
  markPasskeyHere();
}

export async function removePasskey(id: number): Promise<void> {
  await account(PASSKEYS, { method: 'DELETE', body: JSON.stringify({ authenticators: [id] }) });
}
