import { useSyncExternalStore } from 'react';

/**
 * What the person does goes out by itself, without a word. The one thing they
 * are told about is a change the server refused for good while it waited: it
 * is not saved, and only they can do it again.
 */
let refused: string | null = null;
const listeners = new Set<() => void>();

export function setRefused(message: string | null): void {
  if (refused === message) return;
  refused = message;
  listeners.forEach((l) => l());
}

const current = () => refused;
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useRefused(): string | null {
  return useSyncExternalStore(subscribe, current, current);
}
