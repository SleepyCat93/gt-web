import { ApiError, api, type Page } from './client';

export interface Client {
  /** Assignment id */
  id: number;
  trainer: number;
  trainer_username: string;
  client: number;
  client_username: string;
  client_first_name: string;
  client_last_name: string;
  /** false until the client accepts the privacy terms; missing on servers without consent. */
  client_consented?: boolean;
}

export function clientName(c: Client): string {
  const full = `${c.client_first_name} ${c.client_last_name}`.trim();
  return full || c.client_username;
}

async function myUsername(): Promise<string> {
  return (await api<{ username: string }>('/api/v2/userprofile/')).username;
}

/**
 * The trainer's own clients, or null when the user is not a trainer.
 * A gym manager gets every assignment of the gym from the server, so keep
 * only the ones where the user is the trainer.
 */
export async function listMyClients(): Promise<Client[] | null> {
  let rows: Client[];
  try {
    rows = (await api<Page<Client>>('/api/v2/trainer-client/?limit=500')).results;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 403 || err.status === 404)) return null;
    throw err;
  }
  if (rows.every((c) => c.trainer_username === undefined)) return rows;
  const me = await myUsername();
  const mine = rows.filter((c) => c.trainer_username === me);
  if (mine.length) return mine;
  // Nobody assigned to me: a trainer still is one, a manager who trains nobody is not.
  const members = await listGymMembers();
  if (members === null) return mine;
  return members.find((m) => m.username === me)?.is_trainer ? mine : null;
}

// ---- Assigning clients (gym managers) ----------------------------------------

export interface GymMember {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  is_active: boolean;
  is_trainer: boolean;
  can_be_client: boolean;
}

export const memberName = (m: Pick<GymMember, 'first_name' | 'last_name' | 'username'>) =>
  `${m.first_name} ${m.last_name}`.trim() || m.username;

/** The gym's users, or null when the user is not a gym manager. */
export async function listGymMembers(): Promise<GymMember[] | null> {
  try {
    const page = await api<Page<GymMember>>('/api/v2/gym-member/?limit=500');
    return page.results;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 403 || err.status === 404)) return null;
    throw err;
  }
}

/** Every assignment a manager can see. */
export async function listAssignments(): Promise<Client[]> {
  const page = await api<Page<Client>>('/api/v2/trainer-client/?limit=500');
  return page.results;
}

export function assignClient(trainer: number, client: number): Promise<Client> {
  return api<Client>('/api/v2/trainer-client/', { method: 'POST', body: JSON.stringify({ trainer, client }) });
}

export function unassignClient(id: number): Promise<void> {
  return api<void>(`/api/v2/trainer-client/${id}/`, { method: 'DELETE' });
}
