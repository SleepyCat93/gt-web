import type { PastSession, PlannedSet, RoutineDay, WorkoutLog } from '../api/training';
import { convertWeight, duration, isTimed, toSeconds, weightUnitOf, type WeightUnit } from './units';
import { dayString } from './date';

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

const range = (a: number | null, b: number | null, show: (n: number) => string = fmt) =>
  a === null ? null : b !== null && b !== a ? `${show(a)}-${show(b)}` : show(a);

/** "8-12 rep × 40 kg · RIR 2" or "45 s", built here because wger's own text is in English. */
export function targetText(set: PlannedSet | undefined, unit: WeightUnit = 'kg'): string | null {
  if (!set) return null;
  const timed = isTimed(set.repetitions_unit);
  const r = num(set.repetitions);
  const rMax = num(set.max_repetitions);
  const reps = timed
    ? range(r === null ? null : toSeconds(r, set.repetitions_unit), rMax === null ? null : toSeconds(rMax, set.repetitions_unit), duration)
    : range(r, rMax);
  const from = weightUnitOf(set.weight_unit);
  const w = num(set.weight);
  const wMax = num(set.max_weight);
  const kg = range(w === null ? null : convertWeight(w, from, unit), wMax === null ? null : convertWeight(wMax, from, unit));
  const rir = num(set.rir);
  const parts = [reps ? (timed ? reps : `${reps} rep`) : null, kg ? `${kg} ${unit}` : null].filter(Boolean).join(' × ');
  return [parts || null, rir !== null ? `RIR ${fmt(rir)}` : null].filter(Boolean).join(' · ') || null;
}

export const WARM_UP = /calentamiento|warm.?up/i;
export const isWarmUp = (set: PlannedSet | undefined) => !!set && WARM_UP.test(set.comment ?? '');

/**
 * "3 series · 10 rep × 40 kg · descanso 90 s", with warm-up sets apart
 * ("+ 1 de calentamiento: 8 rep × 20 kg") so they never read as the work sets,
 * and the label of sets that carry one ("1 serie · 15 rep × 60 kg (back-off)").
 */
export function planText(sets: PlannedSet[], unit: WeightUnit = 'kg'): string {
  const warm = sets.filter(isWarmUp);
  const work = sets.filter((x) => !isWarmUp(x));
  const main = work.length ? work : sets;
  // A label only some sets carry tells those sets apart; one all of them carry is a note.
  const labelled = new Set(main.map((x) => x.comment ?? ''));
  const label = (x: PlannedSet) => (labelled.size > 1 && x.comment ? x.comment.toLowerCase() : '');
  const groups: { text: string | null; label: string; n: number }[] = [];
  for (const x of main) {
    const text = targetText(x, unit);
    const g = groups.find((y) => y.text === text && y.label === label(x));
    if (g) g.n++;
    else groups.push({ text, label: label(x), n: 1 });
  }
  const series = (n: number) => `${n} ${n === 1 ? 'serie' : 'series'}`;
  const parts = groups.map((g) => [series(g.n), g.text].filter(Boolean).join(' · ') + (g.label ? ` (${g.label})` : ''));
  const rest = num(main[0]?.rest);
  if (rest) parts[parts.length - 1] += ` · descanso ${fmt(rest)} s`;
  if (work.length && warm.length) {
    const t = targetText(warm[0], unit);
    parts.push(`+ ${warm.length} de calentamiento${t ? `: ${t}` : ''}`);
  }
  return parts.join(' / ');
}

/** Whether a planned set is measured in time. */
export const timedSet = (set: PlannedSet | undefined) => isTimed(set?.repetitions_unit);

/** The planned time of a set in seconds, or null. */
export function plannedSeconds(set: PlannedSet | undefined): number | null {
  const r = num(set?.repetitions);
  return r === null || !set ? null : toSeconds(r, set.repetitions_unit);
}

/** The weight of a log in the unit shown, or null. */
export function logWeight(l: Pick<WorkoutLog, 'weight' | 'weight_unit'>, unit: WeightUnit): number | null {
  const w = num(l.weight);
  return w === null ? null : convertWeight(w, weightUnitOf(l.weight_unit), unit);
}

/** The planned weight of a set in the unit shown, or null. */
export function plannedWeight(set: PlannedSet | undefined, unit: WeightUnit): number | null {
  const w = num(set?.weight);
  return w === null || !set ? null : convertWeight(w, weightUnitOf(set.weight_unit), unit);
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

/** Sets, repetitions and kg × reps (or lb × reps); timed sets add only to the sets. */
export function totals(logs: WorkoutLog[], unit: WeightUnit = 'kg'): Totals {
  return logs.reduce(
    (t, l) => {
      if (isTimed(l.repetitions_unit)) return { ...t, sets: t.sets + 1 };
      const reps = num(l.repetitions) ?? 0;
      return { sets: t.sets + 1, reps: t.reps + reps, volume: t.volume + reps * (logWeight(l, unit) ?? 0) };
    },
    { sets: 0, reps: 0, volume: 0 },
  );
}

/**
 * The sets of the last day an exercise was done, oldest first, from its
 * history (newest first). Unlike lastTime it sees every routine and the
 * imported sets, which have none.
 */
export function lastDay(logs: WorkoutLog[]): WorkoutLog[] {
  if (!logs.length) return [];
  const day = dayString(new Date(logs[0].date));
  return logs.filter((l) => dayString(new Date(l.date)) === day).reverse();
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

/** "10 rep × 40 kg", "45 s"; the weight in the unit it was saved in unless one is given. */
export function setText(
  l: Pick<WorkoutLog, 'repetitions' | 'weight' | 'repetitions_unit' | 'weight_unit'>,
  /** Show the weight in this unit instead of the one it was saved in. */
  unit?: WeightUnit,
): string {
  const reps = num(l.repetitions);
  const kg = unit ? logWeight(l, unit) : num(l.weight);
  const what = isTimed(l.repetitions_unit)
    ? reps === null
      ? '–'
      : duration(toSeconds(reps, l.repetitions_unit))
    : `${reps === null ? '–' : fmt(reps)} rep`;
  return `${what}${kg ? ` × ${fmt(kg)} ${unit ?? weightUnitOf(l.weight_unit)}` : ''}`;
}

/** "mm:ss", or "h:mm:ss" past an hour. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The routine's training days, once each, in order: what can be done on any day. */
export function trainingDays(days: RoutineDay[]): { id: number; name: string }[] {
  const out: { id: number; name: string }[] = [];
  for (const d of days)
    if (d.day && !d.day.is_rest && d.slots.length && !out.some((x) => x.id === d.day!.id))
      out.push({ id: d.day.id, name: d.day.name });
  return out;
}

/**
 * The calendar entry to use for a routine day done today: the closest one to
 * today, so the targets are those of the current week (an earlier one wins a tie).
 */
export function entryFor(days: RoutineDay[], dayId: number, today: string): RoutineDay | null {
  const dist = (d: string) => Math.abs(new Date(`${d}T12:00`).getTime() - new Date(`${today}T12:00`).getTime());
  return (
    days
      .filter((d) => d.day?.id === dayId && d.slots.length)
      .sort((a, b) => dist(a.date) - dist(b.date) || a.date.localeCompare(b.date))[0] ?? null
  );
}

/** Where to open the guided workout. */
export const workoutLink = (routineId: number, dayId?: number | null) =>
  `/ejercicios/entreno?rutina=${routineId}${dayId ? `&dia=${dayId}` : ''}`;

// ---- The workout in progress, kept on the device -----------------------------

export interface ActiveWorkout {
  /** Whose account (the client while a trainer works as them), so two never mix. */
  owner: number | null;
  routineId: number;
  day: string;
  /** The routine day being done, when it is not the one planned for today. */
  dayId?: number | null;
  sessionId: string | null;
  /** ms since epoch */
  startedAt: number;
  restUntil: number | null;
  restTotal: number;
  skipped: number[];
  /** Who rings at the end of the rest: the phone's notification, a push, or only the page. */
  restAlarm?: 'native' | 'push' | 'none';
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

/** The workout in progress today for this account, whatever the routine. */
export function workoutInProgress(owner: number | null, day: string): ActiveWorkout | null {
  try {
    const raw = localStorage.getItem(KEY);
    const w = raw ? (JSON.parse(raw) as ActiveWorkout) : null;
    return w && w.owner === owner && w.day === day ? w : null;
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
