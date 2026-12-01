import type { PastSession, PlannedSet, RoutineDay, WorkoutLog } from '../api/training';

/** One set to do, in the order it is done in the gym (supersets already interleaved by wger). */
export interface Step {
  exercise: number;
  set: PlannedSet;
  /** Which slot of the day it comes from; a superset is one slot. */
  slot: number;
  superset: boolean;
  /** Position among the sets of the same exercise, from 1. */
  setNo: number;
  setsOfExercise: number;
}

/** Seconds of rest when the plan gives none. */
export const DEFAULT_REST = 90;

export const num = (v: string | number | null | undefined): number | null =>
  v === null || v === undefined || v === '' ? null : Number(v);

export const fmt = (n: number | null): string => (n === null ? '' : String(Math.round(n * 100) / 100));

const range = (a: number | null, b: number | null) =>
  a === null ? null : b !== null && b !== a ? `${fmt(a)}-${fmt(b)}` : fmt(a);

/** "8-12 rep × 40 kg · RIR 2", built here because wger's own text is in English. */
export function targetText(set: PlannedSet | undefined): string | null {
  if (!set) return null;
  const reps = range(num(set.repetitions), num(set.max_repetitions));
  const kg = range(num(set.weight), num(set.max_weight));
  const rir = num(set.rir);
  const parts = [reps ? `${reps} rep` : null, kg ? `${kg} kg` : null].filter(Boolean).join(' × ');
  return [parts || null, rir !== null ? `RIR ${fmt(rir)}` : null].filter(Boolean).join(' · ') || null;
}

export function stepsOf(day: RoutineDay): Step[] {
  const steps: Step[] = [];
  const total = new Map<number, number>();
  day.slots.forEach((slot) => slot.sets.forEach((s) => total.set(s.exercise, (total.get(s.exercise) ?? 0) + 1)));
  const seen = new Map<number, number>();
  day.slots.forEach((slot, i) =>
    slot.sets.forEach((set) => {
      const n = (seen.get(set.exercise) ?? 0) + 1;
      seen.set(set.exercise, n);
      steps.push({
        exercise: set.exercise,
        set,
        slot: i,
        superset: slot.is_superset || slot.exercises.length > 1,
        setNo: n,
        setsOfExercise: total.get(set.exercise) ?? n,
      });
    }),
  );
  return steps;
}

/**
 * The log that fills each step, or null. Logs of a slot entry fill its steps in
 * order, so sets saved from the plain list count here as well.
 */
export function matchLogs(steps: Step[], logs: WorkoutLog[]): (WorkoutLog | null)[] {
  const pool = new Map<number, WorkoutLog[]>();
  for (const l of logs) {
    if (l.slot_entry === null) continue;
    const list = pool.get(l.slot_entry) ?? [];
    list.push(l);
    pool.set(l.slot_entry, list);
  }
  return steps.map((s) => pool.get(s.set.slot_entry_id)?.shift() ?? null);
}

/** The first step that is neither done nor skipped, after `from` if possible. */
export function nextPending(done: (WorkoutLog | null)[], skipped: number[], from = 0): number | null {
  const open = (i: number) => !done[i] && !skipped.includes(i);
  for (let i = from; i < done.length; i++) if (open(i)) return i;
  for (let i = 0; i < from && i < done.length; i++) if (open(i)) return i;
  return null;
}

/**
 * Seconds to rest after a step. Inside a superset round there is no rest until
 * its last exercise; after that, the planned rest or the default.
 */
export function restAfter(steps: Step[], i: number): number {
  const cur = steps[i];
  const next = steps[i + 1];
  if (!cur) return 0;
  if (!next) return 0;
  if (cur.superset && next.slot === cur.slot && next.setNo === cur.setNo && next.exercise !== cur.exercise) return 0;
  const planned = num(cur.set.rest);
  return planned !== null && planned >= 0 ? planned : DEFAULT_REST;
}

/** A number typed or stepped by the user, never below zero. */
export function bump(value: string, delta: number): string {
  const n = Number(value.replace(',', '.'));
  const base = Number.isFinite(n) ? n : 0;
  return fmt(Math.max(0, Math.round((base + delta) * 100) / 100));
}

export interface Totals {
  sets: number;
  reps: number;
  /** Sum of kg × reps. */
  volume: number;
}

export function totals(logs: WorkoutLog[]): Totals {
  return logs.reduce(
    (t, l) => {
      const reps = num(l.repetitions) ?? 0;
      return { sets: t.sets + 1, reps: t.reps + reps, volume: t.volume + reps * (num(l.weight) ?? 0) };
    },
    { sets: 0, reps: 0, volume: 0 },
  );
}

/** The sets of an exercise in the most recent earlier session that has it. */
export function lastTime(history: PastSession[], exercise: number, before: string): WorkoutLog[] {
  for (const s of history) {
    if (s.datetime_start >= before) continue;
    const logs = s.logs.filter((l) => l.exercise === exercise);
    if (logs.length) return logs;
  }
  return [];
}

export function setText(l: Pick<WorkoutLog, 'repetitions' | 'weight'>): string {
  const reps = num(l.repetitions);
  const kg = num(l.weight);
  return `${reps === null ? '–' : fmt(reps)} rep${kg ? ` × ${fmt(kg)} kg` : ''}`;
}

/** "mm:ss", or "h:mm:ss" past an hour. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// ---- The workout in progress, kept on the device -----------------------------

export interface ActiveWorkout {
  /** Whose account (the client while a trainer works as them), so two never mix. */
  owner: number | null;
  routineId: number;
  day: string;
  sessionId: string | null;
  /** ms since epoch */
  startedAt: number;
  restUntil: number | null;
  restTotal: number;
  skipped: number[];
}

const KEY = 'gt.workout';

export function loadWorkout(owner: number | null, routineId: number, day: string): ActiveWorkout | null {
  try {
    const raw = localStorage.getItem(KEY);
    const w = raw ? (JSON.parse(raw) as ActiveWorkout) : null;
    return w && w.owner === owner && w.routineId === routineId && w.day === day ? w : null;
  } catch {
    return null;
  }
}

export function saveWorkout(w: ActiveWorkout | null): void {
  try {
    if (w) localStorage.setItem(KEY, JSON.stringify(w));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the workout still works until the page reloads.
  }
}
