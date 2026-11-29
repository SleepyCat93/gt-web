import { ApiError, api, type Page } from './client';

export interface Client {
  /** Assignment id */
  id: number;
  client: number;
  client_username: string;
  client_first_name: string;
  client_last_name: string;
}

export function clientName(c: Client): string {
  const full = `${c.client_first_name} ${c.client_last_name}`.trim();
  return full || c.client_username;
}

/** The trainer's clients, or null when the user is not a trainer. */
export async function listMyClients(): Promise<Client[] | null> {
  try {
    const page = await api<Page<Client>>('/api/v2/trainer-client/?limit=200');
    return page.results;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 403 || err.status === 404)) return null;
    throw err;
  }
}
