import { useSyncExternalStore } from 'react';
import { onOutboxChange, outbox } from './offline';

/**
 * Whether the server answered the last request, and how many changes wait to
 * be sent: what the «Sin señal» notice shows.
 */
let online = true;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function setConnection(ok: boolean): void {
  if (online === ok) return;
  online = ok;
  notify();
}

export const isOnline = () => online;

export interface ConnectionState {
  online: boolean;
  /** Changes waiting, of any kind. */
  pending: number;
  sets: number;
  meals: number;
}

let snapshot: ConnectionState = { online, pending: 0, sets: 0, meals: 0 };
function current(): ConnectionState {
  const list = outbox();
  const next = {
    online,
    pending: list.length,
    sets: list.filter((c) => c.collection === 'workoutlog').length,
    meals: list.filter((c) => c.collection === 'nutritiondiary').length,
  };
  if ((Object.keys(next) as (keyof ConnectionState)[]).some((k) => next[k] !== snapshot[k])) snapshot = next;
  return snapshot;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  const off = onOutboxChange(l);
  return () => {
    listeners.delete(l);
    off();
  };
}

export function useConnection(): ConnectionState {
  return useSyncExternalStore(subscribe, current, current);
}
