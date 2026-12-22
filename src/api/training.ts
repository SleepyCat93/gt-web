import { api, dayInstantRange, type Page } from './client';
import { spanishLanguageId } from './language';
import { logInstant } from '../lib/date';
import { REP_UNIT, WEIGHT_UNIT_ID, convertWeight, isTimed, toSeconds, weightUnitOf, type WeightUnit } from '../lib/units';

export interface Routine {
  id: number;
  name: string;
  description: string;
  created: string;
  /** YYYY-MM-DD */
  start: string;
  end: string;
  fit_in_week: boolean;
  /** A model to copy from: never the routine in progress. */
  is_template?: boolean;
}

export interface Day {
  id: number;
  name: string;
  description: string;
  is_rest: boolean;
}

/** One planned set (wger sends one object per set). */
export interface PlannedSet {
  slot_entry_id: number;
  exercise: number;
  weight: string | number | null;
  max_weight: string | number | null;
  /** wger weight unit id (1 kg, 2 lb); null when no weight is planned. */
  weight_unit?: number | null;
  repetitions: string | number | null;
  max_repetitions: string | number | null;
  /** wger repetition unit id (1 repetitions, 3 seconds, 4 minutes…). */
  repetitions_unit?: number | null;
  rir: string | number | null;
  rest: string | number | null;
  text_repr_short: string;
  comment: string;
  /** wger's set type: normal, warmup, dropset, myo, partial, forced, tut, iso, jump. */
  type?: string | null;
}

export interface Slot {
  comment: string;
  is_superset: boolean;
  exercises: number[];
  sets: PlannedSet[];
}

/** One calendar day of a routine. day is null on the padding days of fit_in_week routines. */
export interface RoutineDay {
  iteration: number;
  date: string;
  label: string | null;
  day: Day | null;
  slots: Slot[];
}

export interface WorkoutLog {
  id: string;
  date: string;
  session: string | null;
  routine: number | null;
  iteration: number | null;
  slot_entry: number | null;
  exercise: number;
  repetitions: string | number | null;
  weight: string | number | null;
  repetitions_unit?: number | null;
  weight_unit?: number | null;
  /** Free text for this set (form cues, how it felt…). */
  notes?: string | null;
}

export interface Session {
  id: string;
  routine: number | null;
  day: number | null;
  datetime_start: string;
  datetime_end: string | null;
}

export interface Exercise {
  id: number;
  name: string;
  category: string | null;
  /** wger's category id, to suggest exercises of the same group. */
  categoryId?: number | null;
  /** wger's equipment names (English), e.g. "Dumbbell". */
  equipment?: string[];
  /** Pictures, the main one first. */
  images?: string[];
  video?: string | null;
  /** How it is done, as plain text. */
  description?: string;
  muscles?: string[];
  musclesSecondary?: string[];
  /** Who made the pictures and text (CC BY-SA asks to name them). */
  author?: string | null;
}

interface ExerciseInfo {
  id: number;
  category: { id?: number; name: string } | null;
  translations: { language: number; name: string; description?: string }[];
  equipment?: { name: string }[];
  images?: { image: string; is_main: boolean }[];
  videos?: { video: string; is_main: boolean }[];
  muscles?: { name: string; name_en?: string }[];
  muscles_secondary?: { name: string; name_en?: string }[];
  license_author?: string | null;
}

/** wger keeps descriptions as HTML; only their text is shown. */
function plainText(html: string | undefined): string {
  if (!html) return '';
  const text =
    typeof DOMParser !== 'undefined'
      ? (new DOMParser().parseFromString(html.replace(/<\/(p|li|h\d)>/gi, '$&\n'), 'text/html').body.textContent ?? '')
      : html.replace(/<[^>]+>/g, ' ');
  return text.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

const muscleName = (m: { name: string; name_en?: string }) => m.name_en || m.name;

/** All the user's routines, templates included (the library). */
export async function listRoutineLibrary(): Promise<Routine[]> {
  const page = await api<Page<Routine>>('/api/v2/routine/?limit=200');
  return page.results;
}

/**
 * Delete a routine with its days and exercises. Logged sets and sessions stay
 * (wger keeps them with no routine), so the progress history is not lost.
 */
export function deleteRoutine(id: number): Promise<void> {
  return api<void>(`/api/v2/routine/${id}/`, { method: 'DELETE' });
}

export async function listRoutines(): Promise<Routine[]> {
  const page = await api<Page<Routine>>('/api/v2/routine/?is_template=false&limit=100');
  return page.results;
}

/**
 * The routine to show: the one last picked on this device while it runs, else
 * the newest one running today, else the one that started most recently.
 */
export function currentRoutine(routines: Routine[], today: string, preferred: number | null = null): Routine | null {
  const running = routines.filter((r) => r.start <= today && today <= r.end);
  const picked = running.find((r) => r.id === preferred);
  if (picked) return picked;
  if (running.length) return [...running].sort((a, b) => b.id - a.id)[0];
  return [...routines].sort((a, b) => b.start.localeCompare(a.start) || b.id - a.id)[0] ?? null;
}

const PICKED = 'gt.routine';

/** The routine last picked on this device for an account (the client's while acting). */
export function pickedRoutine(owner: number | null): number | null {
  try {
    const v = JSON.parse(localStorage.getItem(PICKED) ?? '{}') as Record<string, number>;
    return v[String(owner)] ?? null;
  } catch {
    return null;
  }
}

export function pickRoutine(owner: number | null, id: number): void {
  try {
    const v = JSON.parse(localStorage.getItem(PICKED) ?? '{}') as Record<string, number>;
    localStorage.setItem(PICKED, JSON.stringify({ ...v, [String(owner)]: id }));
  } catch {
    // Private mode: forgotten on reload.
  }
}

export function getRoutineDays(routineId: number): Promise<RoutineDay[]> {
  return api<RoutineDay[]>(`/api/v2/routine/${routineId}/date-sequence-gym/`);
}

/** wger's exercise categories come only in English. */
export const CATEGORY_ES: Record<string, string> = {
  Abs: 'Abdominales',
  Arms: 'Brazos',
  Back: 'Espalda',
  Calves: 'Gemelos',
  Cardio: 'Cardio',
  Chest: 'Pecho',
  Legs: 'Piernas',
  Shoulders: 'Hombros',
};

/** Spanish name when there is one, else English (wger's language 2), else any. */
function toExercise(info: ExerciseInfo, es: number | undefined): Exercise {
  const tr =
    info.translations.find((t) => t.language === es) ??
    info.translations.find((t) => t.language === 2) ??
    info.translations[0];
  const category = info.category?.name ?? null;
  const images = [...(info.images ?? [])].sort((a, b) => Number(b.is_main) - Number(a.is_main)).map((i) => i.image);
  const video = (info.videos ?? []).find((v) => v.is_main) ?? info.videos?.[0];
  return {
    id: info.id,
    name: tr?.name ?? `Ejercicio ${info.id}`,
    category: category && (CATEGORY_ES[category] ?? category),
    categoryId: info.category?.id ?? null,
    equipment: (info.equipment ?? []).map((e) => e.name),
    images,
    video: video?.video ?? null,
    description: plainText(tr?.description),
    muscles: (info.muscles ?? []).map(muscleName),
    musclesSecondary: (info.muscles_secondary ?? []).map(muscleName),
    author: info.license_author ?? null,
  };
}

export async function getExercise(id: number): Promise<Exercise> {
  const [info, es] = await Promise.all([api<ExerciseInfo>(`/api/v2/exerciseinfo/${id}/`), spanishLanguageId()]);
  return toExercise(info, es);
}

/**
 * The latest sets of each exercise before an instant, in any routine or none
 * (imported history has no routine), newest first; lastDay picks the last day.
 */
export async function exerciseHistory(exercises: number[], before: string): Promise<Map<number, WorkoutLog[]>> {
  const ids = [...new Set(exercises)];
  const pages = await Promise.all(
    ids.map((id) =>
      api<Page<WorkoutLog>>(
        `/api/v2/workoutlog/?exercise=${id}&date__lt=${encodeURIComponent(before)}&ordering=-date&limit=30`,
      ),
    ),
  );
  return new Map(ids.map((id, i) => [id, pages[i].results]));
}

/** Sets logged in a routine on one day, oldest first. */
export async function getDayWorkoutLogs(routineId: number, day: string): Promise<WorkoutLog[]> {
  const page = await api<Page<WorkoutLog>>(
    `/api/v2/workoutlog/?routine=${routineId}&${dayInstantRange(day, 'date')}&ordering=date&limit=300`,
  );
  return page.results;
}

/**
 * Log one set. With a planned set it is tied to the routine's slot and its
 * targets; without one it is an exercise done outside the plan that day.
 */
export function logSet(input: {
  /** Client-made id, so a set saved without a connection keeps it when sent. */
  id?: string;
  routineId: number;
  iteration: number | null;
  exercise: number;
  set?: PlannedSet | null;
  /** Repetitions, or seconds when timed. */
  repetitions: number;
  weight: number | null;
  /** The unit the weight was typed in. */
  weightUnit?: WeightUnit;
  timed?: boolean;
  day: string;
  /** The session of a live workout; without it wger opens or reuses one. */
  session?: string | null;
  notes?: string;
}): Promise<WorkoutLog> {
  const { set } = input;
  const unit = input.weightUnit ?? 'kg';
  const timed = input.timed ?? isTimed(set?.repetitions_unit);
  const plannedReps = set && set.repetitions !== null ? Number(set.repetitions) : null;
  const plannedKg = set && set.weight !== null ? Number(set.weight) : null;
  return api<WorkoutLog>('/api/v2/workoutlog/', {
    method: 'POST',
    body: JSON.stringify({
      ...(input.id ? { id: input.id } : {}),
      routine: input.routineId,
      iteration: input.iteration,
      exercise: input.exercise,
      repetitions: input.repetitions,
      repetitions_unit: timed ? REP_UNIT.seconds : REP_UNIT.repetitions,
      weight: input.weight,
      weight_unit: input.weight !== null ? WEIGHT_UNIT_ID[unit] : null,
      ...(set
        ? {
            slot_entry: set.slot_entry_id,
            // Targets in the same units as the set itself.
            repetitions_target:
              plannedReps === null ? null : timed ? toSeconds(plannedReps, set.repetitions_unit) : set.repetitions,
            weight_target: plannedKg === null ? null : convertWeight(plannedKg, weightUnitOf(set.weight_unit), unit),
          }
        : {}),
      ...(input.session ? { session: input.session } : {}),
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      // wger opens (or reuses) the session from this time.
      date: logInstant(input.day, '18:00'),
    }),
  });
}

/**
 * Change a set already saved: the amount, the weight (in the unit typed, which
 * becomes the set's unit) and its note.
 */
export function updateWorkoutLog(
  id: string,
  input: { repetitions: number; weight: number | null; weightUnit: WeightUnit; notes: string; timed?: boolean },
): Promise<WorkoutLog> {
  return api<WorkoutLog>(`/api/v2/workoutlog/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify({
      repetitions: input.repetitions,
      // Timed sets are edited in seconds.
      ...(input.timed ? { repetitions_unit: REP_UNIT.seconds } : {}),
      weight: input.weight,
      weight_unit: input.weight !== null ? WEIGHT_UNIT_ID[input.weightUnit] : null,
      notes: input.notes.trim() || null,
    }),
  });
}

export function deleteWorkoutLog(id: string): Promise<void> {
  return api<void>(`/api/v2/workoutlog/${id}/`, { method: 'DELETE' });
}

export type Impression = '1' | '2' | '3';

/** Open a session for a live workout, from the moment it started. */
export function startSession(input: { id?: string; routineId: number; dayId: number | null; start: Date }): Promise<Session> {
  return api<Session>('/api/v2/workoutsession/', {
    method: 'POST',
    body: JSON.stringify({
      ...(input.id ? { id: input.id } : {}),
      routine: input.routineId,
      day: input.dayId,
      datetime_start: input.start.toISOString(),
    }),
  });
}

/** Close a session with how it went. */
export function finishSession(
  id: string,
  input: { end: Date; impression: Impression; notes: string },
): Promise<Session> {
  return api<Session>(`/api/v2/workoutsession/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify({ datetime_end: input.end.toISOString(), impression: input.impression, notes: input.notes }),
  });
}

export interface PastSession extends Session {
  logs: WorkoutLog[];
}

/** The last sessions of a routine with their sets, newest first. */
export async function recentSessions(routineId: number, limit = 10): Promise<PastSession[]> {
  const [sessions, logs] = await Promise.all([
    api<Page<Session>>(`/api/v2/workoutsession/?routine=${routineId}&ordering=-datetime_start&limit=${limit}`),
    api<Page<WorkoutLog>>(`/api/v2/workoutlog/?routine=${routineId}&ordering=-date&limit=500`),
  ]);
  return sessions.results.map((s) => ({
    ...s,
    logs: logs.results.filter((l) => l.session === s.id).reverse(),
  }));
}

// ---- Routine editor -------------------------------------------------------

export interface Config {
  id: number;
  iteration: number;
  value: string | number;
}

export interface EntryStructure {
  id: number;
  exercise: number;
  order: number;
  repetition_unit?: number | null;
  weight_unit?: number | null;
  set_nr_configs: Config[];
  repetitions_configs: Config[];
  max_repetitions_configs: Config[];
  weight_configs: Config[];
  rest_configs: Config[];
}

export interface SlotStructure {
  id: number;
  order: number;
  entries: EntryStructure[];
}

export interface DayStructure extends Day {
  order: number;
  slots: SlotStructure[];
}

export interface RoutineStructure extends Routine {
  days: DayStructure[];
}

export function getRoutineStructure(id: number): Promise<RoutineStructure> {
  return api<RoutineStructure>(`/api/v2/routine/${id}/structure/`);
}

export function createRoutine(input: { name: string; start: string; end: string }): Promise<Routine> {
  return api<Routine>('/api/v2/routine/', {
    method: 'POST',
    body: JSON.stringify({ ...input, fit_in_week: true }),
  });
}

export function updateRoutine(id: number, input: Partial<Pick<Routine, 'name' | 'start' | 'end'>>): Promise<Routine> {
  return api<Routine>(`/api/v2/routine/${id}/`, { method: 'PATCH', body: JSON.stringify(input) });
}

export function addDay(routineId: number, order: number, name: string, isRest: boolean): Promise<Day> {
  return api<Day>('/api/v2/day/', {
    method: 'POST',
    body: JSON.stringify({ routine: routineId, order, name, is_rest: isRest }),
  });
}

export function renameDay(id: number, name: string): Promise<Day> {
  return api<Day>(`/api/v2/day/${id}/`, { method: 'PATCH', body: JSON.stringify({ name }) });
}

export function deleteDay(id: number): Promise<void> {
  return api<void>(`/api/v2/day/${id}/`, { method: 'DELETE' });
}

/** The planned values of one exercise; null clears a value. */
export interface ExercisePlan {
  sets: number;
  repetitions: number | null;
  maxRepetitions: number | null;
  weight: number | null;
  rest: number | null;
  /** Measured in seconds instead of repetitions (repetitions then hold seconds). */
  timed?: boolean;
}

const CONFIGS = [
  ['sets', 'sets-config', 'set_nr_configs'],
  ['repetitions', 'repetitions-config', 'repetitions_configs'],
  ['maxRepetitions', 'max-repetitions-config', 'max_repetitions_configs'],
  ['weight', 'weight-config', 'weight_configs'],
  ['rest', 'rest-config', 'rest_configs'],
] as const;

/**
 * Read the plan back from the first-iteration configs: times in seconds and
 * the weight in the unit shown (kg unless lb was chosen).
 */
export function planOf(entry: EntryStructure, unit: WeightUnit = 'kg'): ExercisePlan {
  const v = (list: Config[]) => {
    const c = list.find((x) => x.iteration === 1);
    return c ? Number(c.value) : null;
  };
  const timed = isTimed(entry.repetition_unit);
  const reps = (n: number | null) => (n !== null && timed ? toSeconds(n, entry.repetition_unit) : n);
  const weight = v(entry.weight_configs);
  return {
    sets: v(entry.set_nr_configs) ?? 1,
    repetitions: reps(v(entry.repetitions_configs)),
    maxRepetitions: reps(v(entry.max_repetitions_configs)),
    weight: weight === null ? null : convertWeight(weight, weightUnitOf(entry.weight_unit), unit),
    rest: v(entry.rest_configs),
    timed,
  };
}

/**
 * Store the plan as first-iteration configs: update the ones that exist,
 * create the missing ones and delete the cleared ones. Progression rules
 * (later iterations) made elsewhere are left alone.
 */
export async function savePlan(
  entry: Pick<EntryStructure, 'id'> & Partial<EntryStructure>,
  plan: ExercisePlan,
  unit: WeightUnit = 'kg',
): Promise<void> {
  // The units live on the slot entry: seconds for timed sets, and the weight unit shown.
  const units: Record<string, number> = {};
  const repUnit = plan.timed ? REP_UNIT.seconds : REP_UNIT.repetitions;
  if ((entry.repetition_unit ?? REP_UNIT.repetitions) !== repUnit) units.repetition_unit = repUnit;
  if (plan.weight !== null && (entry.weight_unit ?? WEIGHT_UNIT_ID.kg) !== WEIGHT_UNIT_ID[unit])
    units.weight_unit = WEIGHT_UNIT_ID[unit];
  if (Object.keys(units).length)
    await api(`/api/v2/slot-entry/${entry.id}/`, { method: 'PATCH', body: JSON.stringify(units) });
  await Promise.all(
    CONFIGS.map(async ([key, path, field]) => {
      const value = plan[key];
      const existing = (entry[field] ?? []).find((c) => c.iteration === 1);
      if (value === null) {
        if (existing) await api<void>(`/api/v2/${path}/${existing.id}/`, { method: 'DELETE' });
      } else if (existing) {
        if (Number(existing.value) !== value)
          await api(`/api/v2/${path}/${existing.id}/`, { method: 'PATCH', body: JSON.stringify({ value }) });
      } else {
        await api(`/api/v2/${path}/`, {
          method: 'POST',
          body: JSON.stringify({ slot_entry: entry.id, iteration: 1, value }),
        });
      }
    }),
  );
}

/** Add an exercise at the end of a day, with its plan. */
export async function addExerciseToDay(
  dayId: number,
  order: number,
  exercise: number,
  plan: ExercisePlan,
  unit: WeightUnit = 'kg',
): Promise<void> {
  const slot = await api<{ id: number }>('/api/v2/slot/', { method: 'POST', body: JSON.stringify({ day: dayId, order }) });
  const repetition_unit = plan.timed ? REP_UNIT.seconds : REP_UNIT.repetitions;
  const weight_unit = WEIGHT_UNIT_ID[unit];
  const entry = await api<{ id: number }>('/api/v2/slot-entry/', {
    method: 'POST',
    body: JSON.stringify({ slot: slot.id, exercise, order: 1, repetition_unit, weight_unit }),
  });
  await savePlan({ id: entry.id, repetition_unit, weight_unit }, plan, unit);
}

export function deleteSlot(id: number): Promise<void> {
  return api<void>(`/api/v2/slot/${id}/`, { method: 'DELETE' });
}

/** Exercises of a wger category, to offer one of the same group instead of another. */
export async function exercisesOfCategory(category: number, limit = 15): Promise<Exercise[]> {
  const [page, es] = await Promise.all([
    api<Page<ExerciseInfo>>(`/api/v2/exerciseinfo/?category=${category}&limit=${limit}`),
    spanishLanguageId(),
  ]);
  return page.results.map((info) => toExercise(info, es));
}

/**
 * The heaviest sets of each exercise before an instant, to tell a new record
 * from an old one (recent history alone misses records of months ago).
 */
export async function heaviestSets(exercises: number[], before: string): Promise<Map<number, WorkoutLog[]>> {
  const ids = [...new Set(exercises)];
  const pages = await Promise.all(
    ids.map((id) =>
      api<Page<WorkoutLog>>(
        `/api/v2/workoutlog/?exercise=${id}&date__lt=${encodeURIComponent(before)}&ordering=-weight&limit=20`,
      ),
    ),
  );
  return new Map(ids.map((id, i) => [id, pages[i].results]));
}

/** Search the exercise catalogue by name, in Spanish (falls back to English names). */
export async function searchExercises(term: string): Promise<Exercise[]> {
  const [page, es] = await Promise.all([
    api<Page<ExerciseInfo>>(`/api/v2/exerciseinfo/?name__search=${encodeURIComponent(term.trim())}&language__code=es,en&limit=20`),
    spanishLanguageId(),
  ]);
  return page.results.map((info) => toExercise(info, es));
}
