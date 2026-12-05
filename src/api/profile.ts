import { appHeaders, serverUrl } from './server';
import { api, ApiError } from './client';
import { getAccess, login } from './auth';
import { netFetch } from './net';

/** The fields of wger's user profile that Ajustes shows. */
export interface Profile {
  username: string;
  email: string;
  birthdate: string | null;
  /** cm, 140–230 in wger. */
  height: number | null;
  /** '1' man, '2' woman. */
  gender: '1' | '2' | null;
  /** IANA name; empty means the server's zone. */
  time_zone: string;
}

export type ProfileChanges = Partial<Pick<Profile, 'birthdate' | 'height' | 'gender' | 'time_zone'>>;

/** wger keeps exactly one profile per user at this address (no id). */
export function getProfile(): Promise<Profile> {
  return api<Profile>('/api/v2/userprofile/');
}

export function updateProfile(changes: ProfileChanges): Promise<Profile> {
  return api<Profile>('/api/v2/userprofile/', { method: 'PATCH', body: JSON.stringify(changes) });
}

/** Zones of the people GT works with; the current value is added if it is another one. */
export const TIME_ZONES = [
  { id: 'Europe/Madrid', label: 'España (península y Baleares)' },
  { id: 'Atlantic/Canary', label: 'Canarias' },
  { id: 'America/Caracas', label: 'Venezuela' },
  { id: 'America/Bogota', label: 'Colombia' },
  { id: 'America/Mexico_City', label: 'México (centro)' },
  { id: 'America/Argentina/Buenos_Aires', label: 'Argentina' },
];

export class PasswordError extends Error {}

/** The password changed, but this device has to sign in again with it. */
export class PasswordChangedSignInAgain extends Error {
  constructor() {
    super('Contraseña cambiada. Vuelve a entrar con la nueva.');
  }
}

/**
 * Change the password through wger's allauth app API, with the same access
 * token the rest of the app uses. Never sent while working as a client.
 */
export async function changePassword(username: string, current: string, next: string): Promise<void> {
  const token = await getAccess();
  const res = await netFetch(serverUrl('/allauth/app/v1/account/password/change'), {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'Accept-Language': 'es', ...appHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ current_password: current, new_password: next }),
  });
  if (res.ok) {
    // wger ends the other sessions, this one's refresh token included: sign in
    // again with the new password so the app keeps working. When that sign-in
    // needs more (the email code of trainers and admins), the password is
    // changed all the same: send them to the login screen to finish there.
    try {
      await login(username, next);
    } catch {
      throw new PasswordChangedSignInAgain();
    }
    return;
  }
  const body = (await res.json().catch(() => null)) as { errors?: { message?: string; param?: string }[] } | null;
  const errors = body?.errors ?? [];
  if (res.status === 400 && errors.some((e) => e.param === 'current_password')) throw new PasswordError('La contraseña actual no es correcta.');
  const messages = errors.map((e) => e.message).filter(Boolean);
  if (res.status === 400 && messages.length) throw new PasswordError(`No se aceptó la nueva contraseña: ${messages.join(' ')}`);
  if (res.status === 401 || res.status === 410)
    throw new PasswordError('Tu sesión ha caducado. Cierra sesión, vuelve a entrar y repite el cambio.');
  if (res.status === 429) throw new PasswordError('Demasiados intentos. Espera unos minutos y vuelve a probar.');
  throw new ApiError(res.status, '/allauth/app/v1/account/password/change', body);
}

/** Steps and cardio goals, and whether the trainer works with macros (GT's wger). */
export interface ClientGoal {
  steps_per_day: number | null;
  cardio_minutes_week: number | null;
  /** Water per day, ml; absent on servers before it. */
  water_ml_day?: number | null;
  /** null until the trainer decides. */
  use_macros: boolean | null;
}

/** null when the server has no goals endpoint (plain wger). */
export async function getClientGoal(): Promise<ClientGoal | null> {
  try {
    return await api<ClientGoal>('/api/v2/client-goal/');
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export function updateClientGoal(changes: Partial<ClientGoal>): Promise<ClientGoal> {
  return api<ClientGoal>('/api/v2/client-goal/', { method: 'PATCH', body: JSON.stringify(changes) });
}
