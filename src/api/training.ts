import { api, type Page } from './client';
import { spanishLanguageId } from './language';
import { logInstant } from '../lib/date';

export interface Routine {
  id: number;
  name: string;
  description: string;
  created: string;
  /** YYYY-MM-DD */
  start: string;
  end: string;
  fit_in_week: boolean;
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
  repetitions: string | number | null;
  max_repetitions: string | number | null;
  rir: string | number | null;
  rest: string | number | null;
  text_repr_short: string;
  comment: string;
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
}

interface ExerciseInfo {
  id: number;
  category: { name: string } | null;
  translations: { language: number; name: string }[];
}

export async function listRoutines(): Promise<Routine[]> {
  const page = await api<Page<Routine>>('/api/v2/routine/?is_template=false&limit=100');
  return page.results;
}

/** The routine running today, else the one that started most recently. */
export function currentRoutine(routines: Routine[], today: string): Routine | null {
  const running = routines.filter((r) => r.start <= today && today <= r.end);
  const pool = running.length ? running : routines;
  return [...pool].sort((a, b) => b.start.localeCompare(a.start) || b.id - a.id)[0] ?? null;
}

export function getRoutineDays(routineId: number): Promise<RoutineDay[]> {
  return api<RoutineDay[]>(`/api/v2/routine/${routineId}/date-sequence-gym/`);
}

export async function getExercise(id: number): Promise<Exercise> {
  const [info, es] = await Promise.all([api<ExerciseInfo>(`/api/v2/exerciseinfo/${id}/`), spanishLanguageId()]);
  const tr =
    info.translations.find((t) => t.language === es) ??
    info.translations.find((t) => t.language === 2) ??
    info.translations[0];
  return { id: info.id, name: tr?.name ?? `Ejercicio ${id}`, category: info.category?.name ?? null };
}

/** Sets logged in a routine on one day, oldest first. */
export async function getDayWorkoutLogs(routineId: number, day: string): Promise<WorkoutLog[]> {
  const page = await api<Page<WorkoutLog>>(
    `/api/v2/workoutlog/?routine=${routineId}&date__date=${day}&ordering=date&limit=300`,
  );
  return page.results;
}

export function logSet(input: {
  routineId: number;
  iteration: number;
  set: PlannedSet;
  repetitions: number;
  weight: number | null;
  day: string;
}): Promise<WorkoutLog> {
  const { set } = input;
  return api<WorkoutLog>('/api/v2/workoutlog/', {
    method: 'POST',
    body: JSON.stringify({
      routine: input.routineId,
      iteration: input.iteration,
      slot_entry: set.slot_entry_id,
      exercise: set.exercise,
      repetitions: input.repetitions,
      repetitions_target: set.repetitions,
      weight: input.weight,
      weight_target: set.weight,
      // wger opens (or reuses) the session from this time.
      date: logInstant(input.day, '18:00'),
    }),
  });
}

export function deleteWorkoutLog(id: string): Promise<void> {
  return api<void>(`/api/v2/workoutlog/${id}/`, { method: 'DELETE' });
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
