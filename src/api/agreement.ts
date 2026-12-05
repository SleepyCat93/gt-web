import { api, ApiError } from './client';
import { appHeaders, serverUrl } from './server';
import { netFetch } from './net';

/** The data processing agreement a trainer signs with the holder (GDPR art. 28). */
export interface AgreementState {
  /** null: the server asks this user for none (not a trainer, or not configured). */
  required_version: string | null;
  accepted_version: string | null;
  accepted: string | null;
}

/** null on servers without the agreement module. Always the user's own, never a client's. */
export async function getAgreement(): Promise<AgreementState | null> {
  try {
    return await api<AgreementState>('/api/v2/processor-agreement/');
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export function needsAgreement(a: AgreementState | null | undefined): boolean {
  return !!a?.required_version && a.accepted_version !== a.required_version;
}

export function acceptAgreement(version: string): Promise<AgreementState> {
  return api<AgreementState>('/api/v2/processor-agreement/', { method: 'POST', body: JSON.stringify({ version }) });
}

/** A trainer of the signed-in client: the controller of their data. */
export interface MyTrainer {
  username: string;
  first_name: string;
  last_name: string;
  email: string;
}

/** The client's own trainers; [] on servers without the endpoint. */
export async function getMyTrainers(): Promise<MyTrainer[]> {
  try {
    const rows = await api<MyTrainer[]>('/api/v2/my-trainers/');
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return [];
    throw err;
  }
}

export function trainerName(t: MyTrainer): string {
  return [t.first_name, t.last_name].filter(Boolean).join(' ') || t.username;
}

/** Where to get the running server's source code (AGPL section 13). */
export interface ServerSource {
  url: string;
  commit: string | null;
  code_url: string;
}

/** Public, so the login screen can link to it too; null when the server does not say. */
export async function getServerSource(): Promise<ServerSource | null> {
  const res = await netFetch(serverUrl('/api/v2/source/'), { credentials: 'omit', headers: { Accept: 'application/json', ...appHeaders() } });
  if (!res.ok) return null;
  return (await res.json()) as ServerSource;
}
