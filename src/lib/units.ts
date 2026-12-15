import { useSyncExternalStore } from 'react';

/**
 * Units of training sets, following wger's own tables: weight units
 * (1 kg, 2 lb) and repetition units (1 repetitions, 3 seconds, 4 minutes…).
 * Every set saved carries its unit, so kg and lb never mix in the data.
 */

export type WeightUnit = 'kg' | 'lb';

export const WEIGHT_UNIT_ID: Record<WeightUnit, number> = { kg: 1, lb: 2 };
export const REP_UNIT = { repetitions: 1, seconds: 3, minutes: 4 } as const;

const LB_PER_KG = 2.20462;

/** The unit of a wger weight unit id; anything that is not lb counts as kg. */
export const weightUnitOf = (id: number | null | undefined): WeightUnit => (id === WEIGHT_UNIT_ID.lb ? 'lb' : 'kg');

/** A weight in another unit, rounded to what a gym can load (0.5 of either). */
export function convertWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return value;
  return Math.round((to === 'lb' ? value * LB_PER_KG : value / LB_PER_KG) * 2) / 2;
}

/** Exercises usually held for time; «Por tiempo» starts ticked for them outside a plan. */
const HELD = /plancha|plank|isom[eé]tric|wall ?sit|sentadilla (en|contra la) pared|hollow|dead ?hang|colgad|superman|puente lateral|side bridge|l-sit/i;
export const usuallyTimed = (name: string) => HELD.test(name);

/** Sets measured in time (plank, wall sit…) instead of repetitions. */
export const isTimed = (unit: number | null | undefined) => unit === REP_UNIT.seconds || unit === REP_UNIT.minutes;

/** A timed value in seconds. */
export const toSeconds = (value: number, unit: number | null | undefined) =>
  unit === REP_UNIT.minutes ? value * 60 : value;

/** "45 s", "1:30 min" */
export function duration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
}

// ---- The unit this device shows and saves training weights in ----------------

const KEY = 'gt.weightUnit';
const listeners = new Set<() => void>();
let cached: WeightUnit | undefined;

export function getWeightUnit(): WeightUnit {
  if (cached === undefined) {
    try {
      cached = localStorage.getItem(KEY) === 'lb' ? 'lb' : 'kg';
    } catch {
      cached = 'kg';
    }
  }
  return cached;
}

export function setWeightUnit(unit: WeightUnit): void {
  cached = unit;
  try {
    localStorage.setItem(KEY, unit);
  } catch {
    // Private mode: it still works until the page reloads.
  }
  listeners.forEach((l) => l());
}

export function subscribeWeightUnit(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Another tab changing the unit updates this one too. The storage event only
// fires in the other tabs, never in the one that made the change.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    cached = e.newValue === 'lb' ? 'lb' : 'kg';
    listeners.forEach((l) => l());
  });

/** Forget the cached choice (tests clear localStorage between runs). */
export function resetWeightUnitCache(): void {
  cached = undefined;
}

export function useWeightUnit(): WeightUnit {
  return useSyncExternalStore(subscribeWeightUnit, getWeightUnit);
}
