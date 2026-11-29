/**
 * A trainer working on one of their clients' accounts.
 *
 * While set, every API request carries X-Act-As-User and wger answers as the
 * client (see wger.gym.acting in the server fork). Kept in localStorage so a
 * reload stays on the same client.
 */
export interface ActingAs {
  id: number;
  name: string;
}

const KEY = 'gt.actAs';
const listeners = new Set<() => void>();
let cached: ActingAs | null | undefined;

function read(): ActingAs | null {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as ActingAs) : null;
    return v && typeof v.id === 'number' ? v : null;
  } catch {
    return null;
  }
}

export function getActingAs(): ActingAs | null {
  if (cached === undefined) cached = read();
  return cached;
}

export function setActingAs(value: ActingAs | null): void {
  cached = value;
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: it still works until the page reloads.
  }
  listeners.forEach((l) => l());
}

export function subscribeActingAs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
