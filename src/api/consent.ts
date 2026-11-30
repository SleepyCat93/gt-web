import { api, ApiError } from './client';
import { logout } from './auth';

/** The privacy terms the server asks for and the last ones the user accepted. */
export interface ConsentState {
  /** null: the server asks for none. */
  required_version: string | null;
  accepted_version: string | null;
  accepted: string | null;
}

/** null on servers without the consent module (plain wger). Always the user's own, never a client's. */
export async function getConsent(): Promise<ConsentState | null> {
  try {
    return await api<ConsentState>('/api/v2/consent/');
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export function needsConsent(c: ConsentState | null | undefined): boolean {
  return !!c?.required_version && c.accepted_version !== c.required_version;
}

export function acceptConsent(version: string): Promise<ConsentState> {
  return api<ConsentState>('/api/v2/consent/', { method: 'POST', body: JSON.stringify({ version }) });
}

export class WrongPassword extends Error {}

/** Delete the own account and all its data, then end the session. */
export async function deleteAccount(password: string): Promise<void> {
  try {
    await api<void>('/api/v2/account-delete/', { method: 'POST', body: JSON.stringify({ password }) });
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) throw new WrongPassword('La contraseña no es correcta.');
    throw err;
  }
  logout();
}
