import type { WorkoutLog } from '../api/training';
import { oneRepMax } from './progress';
import { isTimed, type WeightUnit } from './units';
import { logWeight, num } from './workout';

export interface Best {
  /** Heaviest weight lifted. */
  weight: number | null;
  /** Best estimated 1RM (1 to 12 repetitions). */
  oneRm: number | null;
}

/** The best of some sets, warm-ups and timed sets left out. */
export function bestOf(logs: WorkoutLog[], unit: WeightUnit): Best {
  let weight: number | null = null;
  let oneRm: number | null = null;
  for (const l of logs) {
    if (isTimed(l.repetitions_unit)) continue;
    const w = logWeight(l, unit);
    const r = num(l.repetitions);
    if (w === null || w <= 0 || r === null || r <= 0) continue;
    weight = Math.max(weight ?? 0, w);
    const e = oneRepMax(w, r);
    if (e !== null) oneRm = Math.max(oneRm ?? 0, e);
  }
  return { weight, oneRm };
}

export interface NewRecord {
  kind: 'weight' | 'oneRm';
  value: number;
  before: number;
}

/**
 * What a set beats among the sets done before it (earlier days and earlier
 * today). Only with a history: the first time is not a record.
 */
export function recordOf(set: WorkoutLog, before: WorkoutLog[], unit: WeightUnit): NewRecord | null {
  const old = bestOf(before, unit);
  if (old.weight === null) return null;
  const now = bestOf([set], unit);
  if (now.weight !== null && now.weight > old.weight) return { kind: 'weight', value: now.weight, before: old.weight };
  if (now.oneRm !== null && old.oneRm !== null && now.oneRm > old.oneRm + 0.05)
    return { kind: 'oneRm', value: now.oneRm, before: old.oneRm };
  return null;
}

const n = (v: number) => (Math.round(v * 10) / 10).toLocaleString('es-ES');

export function recordText(r: NewRecord, unit: WeightUnit): string {
  return r.kind === 'weight'
    ? `Nuevo récord de peso: ${n(r.value)} ${unit} (antes ${n(r.before)})`
    : `Nuevo 1RM estimado: ${n(r.value)} ${unit} (antes ${n(r.before)})`;
}
