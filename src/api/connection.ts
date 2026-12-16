import { useSyncExternalStore } from 'react';
import { onOutboxChange, outbox } from './offline';

/**
 * Whether the server answered the last request, and how many changes wait to
 * be sent: what the «Sin señal» notice shows.
 */
let online = true;
/** A change the server refused for good while it waited in the queue. */
let refused: string | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function setConnection(ok: boolean): void {
  if (online === ok) return;
  online = ok;
  notify();
}

export function setRefused(message: string | null): void {
  if (refused === message) return;
  refused = message;
  notify();
}

export const isOnline = () => online;

export interface ConnectionState {
  online: boolean;
  /** Changes waiting, of any kind. */
  pending: number;
  sets: number;
  meals: number;
  /** Why a change saved without signal was lost, when one was. */
  refused: string | null;
}

let snapshot: ConnectionState = { online, pending: 0, sets: 0, meals: 0, refused };
function current(): ConnectionState {
  const list = outbox();
  const next = {
    online,
    pending: list.length,
    sets: list.filter((c) => c.collection === 'workoutlog').length,
    meals: list.filter((c) => c.collection === 'nutritiondiary').length,
    refused,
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
