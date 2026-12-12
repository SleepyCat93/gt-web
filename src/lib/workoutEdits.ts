import type { PlannedSet, WorkoutLog } from '../api/training';
import { WEIGHT_UNIT_ID, type WeightUnit } from './units';
import type { Step } from './workout';

/**
 * Changes made to today's workout while doing it (a machine is taken or
 * broken, a set more, an exercise less). They live with the workout in
 * progress on the device and never change the trainer's routine.
 */
export interface WorkoutEdits {
  /** Planned exercise → the one done instead today. */
  swaps?: Record<string, number>;
  /** Exercises added today, in the order added, with how many sets. */
  added?: { exercise: number; sets: number }[];
  /** Exercises taken off today (the one done, after a swap). */
  removed?: number[];
  /** Sets added to an exercise today (by the exercise done). */
  extraSets?: Record<string, number>;
  /** The order of the blocks (Step.slot) when moved. */
  order?: number[];
}

/** Blocks of exercises added today come after the plan's. */
export const ADDED_SLOT = 1000;

/** A plan for a set nobody planned: no targets, the default rest. */
function freeSet(exercise: number): PlannedSet {
  return {
    slot_entry_id: 0,
    exercise,
    weight: null,
    max_weight: null,
    repetitions: null,
    max_repetitions: null,
    rir: null,
    rest: null,
    text_repr_short: '',
    comment: '',
    type: 'normal',
  };
}

function renumber(steps: Step[]): Step[] {
  const total = new Map<number, number>();
  steps.forEach((s) => total.set(s.exercise, (total.get(s.exercise) ?? 0) + 1));
  const seen = new Map<number, number>();
  return steps.map((s) => {
    const n = (seen.get(s.exercise) ?? 0) + 1;
    seen.set(s.exercise, n);
    return { ...s, setNo: n, setsOfExercise: total.get(s.exercise) ?? n };
  });
}

/**
 * Today's sets: the plan with today's changes, plus any set already saved
 * that the plan has no place for (a set more done on another device, or an
 * exercise added there), so nothing done ever goes missing.
 */
export function applyEdits(plan: Step[], edits: WorkoutEdits | undefined, logs: WorkoutLog[] = []): Step[] {
  const e = edits ?? {};
  const swaps = e.swaps ?? {};
  const removed = new Set(e.removed ?? []);
  let steps: Step[] = plan
    .map((s) => {
      const to = swaps[String(s.exercise)];
      return to && to !== s.exercise ? { ...s, exercise: to, original: s.exercise } : s;
    })
    .filter((s) => !removed.has(s.exercise));

  // Exercises added today, as one block each.
  (e.added ?? []).forEach((a, i) => {
    if (removed.has(a.exercise) || steps.some((s) => s.exercise === a.exercise)) return;
    for (let n = 1; n <= a.sets; n++)
      steps.push({
        exercise: a.exercise,
        set: freeSet(a.exercise),
        slot: ADDED_SLOT + i,
        superset: false,
        setNo: n,
        setsOfExercise: a.sets,
        key: `free:${a.exercise}:${n}`,
        type: 'normal',
        free: true,
      });
  });

  // Sets added to an exercise: copies of its last set, right after it.
  const addAfter = (exercise: number, count: number, from: (n: number) => string) => {
    for (let k = 0; k < count; k++) {
      const last = steps.map((s, i) => [s, i] as const).filter(([s]) => s.exercise === exercise).pop();
      if (!last) return;
      const [s, i] = last;
      const n = steps.filter((x) => x.exercise === exercise).length + 1;
      steps.splice(i + 1, 0, { ...s, key: from(n), extra: true, type: s.type === 'warmup' ? 'normal' : s.type });
    }
  };
  for (const [ex, count] of Object.entries(e.extraSets ?? {})) {
    const id = Number(ex);
    const first = steps.find((s) => s.exercise === id);
    if (first) addAfter(id, count, (n) => (first.free ? `free:${id}:${n}` : `${first.set.slot_entry_id}:${n}`));
  }

  // Saved sets with no place: more sets of a slot entry than planned, or of an exercise not in the day.
  const bySlot = new Map<number, WorkoutLog[]>();
  const free = new Map<number, WorkoutLog[]>();
  for (const l of logs) {
    if (l.slot_entry === null || l.slot_entry === undefined) free.set(l.exercise, [...(free.get(l.exercise) ?? []), l]);
    else bySlot.set(l.slot_entry, [...(bySlot.get(l.slot_entry) ?? []), l]);
  }
  for (const [entry, list] of bySlot) {
    const mine = steps.filter((s) => !s.free && s.set.slot_entry_id === entry);
    if (!mine.length) continue;
    addAfter(mine[mine.length - 1].exercise, list.length - mine.length, (n) => `${entry}:${n}`);
  }
  let extraBlock = (e.added ?? []).length;
  for (const [exercise, list] of free) {
    const mine = steps.filter((s) => s.free && s.exercise === exercise);
    if (mine.length) {
      addAfter(exercise, list.length - mine.length, (n) => `free:${exercise}:${n}`);
      continue;
    }
    if (steps.some((s) => s.exercise === exercise)) continue;
    const slot = ADDED_SLOT + extraBlock++;
    list.forEach((_, k) =>
      steps.push({
        exercise,
        set: freeSet(exercise),
        slot,
        superset: false,
        setNo: k + 1,
        setsOfExercise: list.length,
        key: `free:${exercise}:${k + 1}`,
        type: 'normal',
        free: true,
      }),
    );
  }

  // Blocks moved up or down.
  if (e.order?.length) {
    const pos = (slot: number) => {
      const i = e.order!.indexOf(slot);
      return i < 0 ? e.order!.length + slot : i;
    };
    steps = steps
      .map((s, i) => [s, i] as const)
      .sort(([a, i], [b, j]) => pos(a.slot) - pos(b.slot) || i - j)
      .map(([s]) => s);
  }
  return renumber(steps);
}

/** The blocks of the day in the order shown (Step.slot), each once. */
export const blocksOf = (steps: Step[]): number[] => [...new Set(steps.map((s) => s.slot))];

/** Move a block one place up (-1) or down (+1). */
export function moveBlock(steps: Step[], edits: WorkoutEdits, slot: number, dir: -1 | 1): WorkoutEdits {
  const order = blocksOf(steps);
  const i = order.indexOf(slot);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return edits;
  [order[i], order[j]] = [order[j], order[i]];
  return { ...edits, order };
}

/** Do another exercise instead of one of the plan (or of one added today). */
export function swapExercise(edits: WorkoutEdits, from: Step, to: number): WorkoutEdits {
  if (from.free) {
    const added = (edits.added ?? []).map((a) => (a.exercise === from.exercise ? { ...a, exercise: to } : a));
    return { ...edits, added, extraSets: moveKey(edits.extraSets, from.exercise, to) };
  }
  const planned = from.original ?? from.exercise;
  const swaps = { ...(edits.swaps ?? {}) };
  if (to === planned) delete swaps[String(planned)];
  else swaps[String(planned)] = to;
  return { ...edits, swaps, extraSets: moveKey(edits.extraSets, from.exercise, to) };
}

function moveKey(map: Record<string, number> | undefined, from: number, to: number) {
  if (!map?.[String(from)]) return map;
  const out = { ...map, [String(to)]: map[String(from)] };
  delete out[String(from)];
  return out;
}

export function addExercise(edits: WorkoutEdits, exercise: number, sets = 3): WorkoutEdits {
  const removed = (edits.removed ?? []).filter((x) => x !== exercise);
  return { ...edits, removed, added: [...(edits.added ?? []).filter((a) => a.exercise !== exercise), { exercise, sets }] };
}

export function removeExercise(edits: WorkoutEdits, exercise: number): WorkoutEdits {
  const added = (edits.added ?? []).filter((a) => a.exercise !== exercise);
  const extraSets = { ...(edits.extraSets ?? {}) };
  delete extraSets[String(exercise)];
  const wasAdded = added.length !== (edits.added ?? []).length;
  return { ...edits, added, extraSets, removed: wasAdded ? edits.removed : [...(edits.removed ?? []), exercise] };
}

export function addSet(edits: WorkoutEdits, exercise: number): WorkoutEdits {
  const extraSets = { ...(edits.extraSets ?? {}) };
  extraSets[String(exercise)] = (extraSets[String(exercise)] ?? 0) + 1;
  return { ...edits, extraSets };
}

/** Take off the last set added today, if there is one; else the caller skips a planned one. */
export function removeAddedSet(edits: WorkoutEdits, exercise: number): WorkoutEdits | null {
  const n = edits.extraSets?.[String(exercise)] ?? 0;
  if (n > 0) return { ...edits, extraSets: { ...edits.extraSets, [String(exercise)]: n - 1 } };
  const added = edits.added?.find((a) => a.exercise === exercise);
  if (added && added.sets > 1)
    return { ...edits, added: edits.added!.map((a) => (a === added ? { ...a, sets: a.sets - 1 } : a)) };
  return null;
}

/** "Press de banca → Press con mancuernas; + Remo en polea; − Fondos": for the session notes, so the trainer sees it. */
export function editsText(plan: Step[], steps: Step[], nameOf: (id: number) => string): string {
  const parts: string[] = [];
  const swapped = new Map<number, number>();
  steps.forEach((s) => s.original && swapped.set(s.original, s.exercise));
  swapped.forEach((to, from) => parts.push(`${nameOf(from)} → ${nameOf(to)}`));
  const planned = new Set(plan.map((s) => s.exercise));
  const now = new Set(steps.map((s) => s.original ?? s.exercise));
  [...new Set(steps.filter((s) => s.free).map((s) => s.exercise))].forEach((id) => parts.push(`+ ${nameOf(id)}`));
  [...planned].filter((id) => !now.has(id)).forEach((id) => parts.push(`− ${nameOf(id)}`));
  return parts.join('; ');
}

// ---- Weight steps ------------------------------------------------------------

/**
 * How much one tap on − / + changes the weight: dumbbells go up in small
 * steps, machines and cables in plates of the stack, bars in pairs of small plates.
 */
export function weightStep(equipment: string[] | undefined, name: string, unit: WeightUnit): number {
  const eq = (equipment ?? []).join(' ').toLowerCase();
  const n = name.toLowerCase();
  const kg = unit === 'kg';
  if (/dumbbell/.test(eq) || /mancuerna/.test(n)) return kg ? 2 : 5;
  if (/kettlebell/.test(eq) || /kettlebell|pesa rusa/.test(n)) return kg ? 4 : 10;
  if (/cable|machine/.test(eq) || /m[áa]quina|polea|prensa|cable|smith|multipower|jal[oó]n|contractora|extensi[oó]n de (piernas|cu[aá]driceps)|curl femoral/.test(n))
    return kg ? 5 : 10;
  return kg ? 2.5 : 5;
}

const STEP_KEY = 'gt.weightStep';

/** A step chosen by hand for one exercise, kept on the device. */
export function savedWeightStep(exercise: number, unit: WeightUnit): number | null {
  try {
    const all = JSON.parse(localStorage.getItem(STEP_KEY) ?? '{}') as Record<string, number>;
    return all[`${exercise}:${WEIGHT_UNIT_ID[unit]}`] ?? null;
  } catch {
    return null;
  }
}

export function saveWeightStep(exercise: number, unit: WeightUnit, step: number | null): void {
  try {
    const all = JSON.parse(localStorage.getItem(STEP_KEY) ?? '{}') as Record<string, number>;
    const k = `${exercise}:${WEIGHT_UNIT_ID[unit]}`;
    if (step === null) delete all[k];
    else all[k] = step;
    localStorage.setItem(STEP_KEY, JSON.stringify(all));
  } catch {
    // Private mode: the automatic step stays.
  }
}

export const WEIGHT_STEPS: Record<WeightUnit, number[]> = { kg: [0.5, 1, 1.25, 2, 2.5, 4, 5, 10], lb: [1, 2.5, 5, 10, 20] };
