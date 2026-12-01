import type { WorkoutLog } from '../api/training';
import { localDay } from './reports';
import { isTimed, toSeconds, type WeightUnit } from './units';
import { logWeight, num } from './workout';

/**
 * Estimated one-rep max (Epley: weight × (1 + reps / 30)). Only sets of 1 to
 * 12 repetitions count: beyond that the estimate is too loose.
 */
export function oneRepMax(weight: number, reps: number): number | null {
  if (weight <= 0 || reps < 1 || reps > 12) return null;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export interface BestSet {
  weight: number;
  reps: number;
  day: string;
}

export interface ExerciseProgress {
  exercise: number;
  /** Days trained, oldest first. */
  days: string[];
  sets: number;
  /** Weight × reps, in the unit shown. */
  volume: number;
  /** Heaviest set (most reps on a tie). */
  best: BestSet | null;
  /** Best estimated 1RM and the day it was done. */
  max: { value: number; day: string } | null;
  /** Best estimated 1RM of each day trained, oldest first. */
  maxByDay: { day: string; value: number }[];
  /** Timed exercises (planks…): longest set in seconds. */
  longest: number | null;
}

/** Progress per exercise from its logged sets, most trained first. */
export function progressByExercise(logs: WorkoutLog[], unit: WeightUnit): ExerciseProgress[] {
  const out = new Map<number, ExerciseProgress & { perDay: Map<string, number> }>();
  for (const l of logs) {
    const day = localDay(l.date);
    let p = out.get(l.exercise);
    if (!p) {
      p = { exercise: l.exercise, days: [], sets: 0, volume: 0, best: null, max: null, maxByDay: [], longest: null, perDay: new Map() };
      out.set(l.exercise, p);
    }
    if (!p.days.includes(day)) p.days.push(day);
    p.sets += 1;
    const reps = num(l.repetitions) ?? 0;
    if (isTimed(l.repetitions_unit)) {
      const s = toSeconds(reps, l.repetitions_unit);
      if (s > (p.longest ?? 0)) p.longest = s;
      continue;
    }
    const w = logWeight(l, unit) ?? 0;
    p.volume += w * reps;
    if (w > 0 && reps > 0 && (!p.best || w > p.best.weight || (w === p.best.weight && reps > p.best.reps))) p.best = { weight: w, reps, day };
    const rm = oneRepMax(w, reps);
    if (rm !== null) {
      if (!p.max || rm > p.max.value) p.max = { value: rm, day };
      p.perDay.set(day, Math.max(p.perDay.get(day) ?? 0, rm));
    }
  }
  return [...out.values()]
    .map(({ perDay, ...p }) => ({
      ...p,
      days: p.days.sort(),
      maxByDay: [...perDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, value })),
    }))
    .sort((a, b) => b.days.length - a.days.length || b.sets - a.sets);
}

export interface GroupVolume {
  group: string;
  sets: number;
  volume: number;
}

/** Sets and volume per muscle group (the exercise's category), most sets first. */
export function volumeByGroup(progress: ExerciseProgress[], groupOf: (exercise: number) => string | null): GroupVolume[] {
  const out = new Map<string, GroupVolume>();
  for (const p of progress) {
    const group = groupOf(p.exercise) ?? 'Sin grupo';
    const g = out.get(group) ?? { group, sets: 0, volume: 0 };
    g.sets += p.sets;
    g.volume += p.volume;
    out.set(group, g);
  }
  return [...out.values()].sort((a, b) => b.sets - a.sets || b.volume - a.volume);
}
