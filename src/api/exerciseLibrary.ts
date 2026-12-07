import { api, apiForm, ApiError, type Page } from './client';
import { CATEGORY_ES } from './training';

/** How an exercise got into someone's library. */
export type ExerciseOrigin = 'created' | 'imported' | 'used';

interface Named {
  id: number;
  name: string;
}

export interface LibraryExercise {
  id: number;
  uuid: string;
  category: Named | null;
  muscles: (Named & { name_en?: string })[];
  muscles_secondary: (Named & { name_en?: string })[];
  equipment: Named[];
  translations: { id: number; language: number; name: string; description: string }[];
  images: { id: number; image: string; is_main: boolean }[];
  license_author: string | null;
}

export interface MyExercise {
  id: number;
  exercise: number;
  origin: ExerciseOrigin;
  added: string;
  /** The trainer or client it came from; null for the user's own. */
  added_by?: number | null;
  added_by_name?: string | null;
  exercise_info: LibraryExercise;
}

export interface MyExerciseQuery {
  search?: string;
  origin?: ExerciseOrigin | '';
  category?: number | null;
  /** true: only exercises from a trainer or client; false: only the user's own. */
  shared?: boolean;
  limit: number;
  offset: number;
}

/** One page of the user's exercise library; null on a plain wger without it (404). */
export async function listMyExercises(q: MyExerciseQuery): Promise<Page<MyExercise> | null> {
  const params = new URLSearchParams({ limit: String(q.limit), offset: String(q.offset) });
  if (q.search?.trim()) params.set('search', q.search.trim());
  if (q.origin) params.set('origin', q.origin);
  if (q.category) params.set('category', String(q.category));
  if (q.shared !== undefined) params.set('shared', String(q.shared));
  try {
    return await api<Page<MyExercise>>(`/api/v2/my-exercise/?${params}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** Add an exercise of the catalogue to the library; adding it again is harmless. */
export function addToMyExercises(exercise: number, origin: ExerciseOrigin = 'imported'): Promise<MyExercise> {
  return api<MyExercise>('/api/v2/my-exercise/', { method: 'POST', body: JSON.stringify({ exercise, origin }) });
}

/** Take an exercise off the library; the exercise stays in the catalogue and in routines. */
export function removeFromMyExercises(id: number): Promise<void> {
  return api<void>(`/api/v2/my-exercise/${id}/`, { method: 'DELETE' });
}

export interface ExerciseShares {
  clients: number[];
  already: number[];
}

export function getExerciseShares(id: number): Promise<ExerciseShares> {
  return api<ExerciseShares>(`/api/v2/my-exercise/${id}/share/`);
}

export function setExerciseShares(id: number, clients: number[]): Promise<ExerciseShares> {
  return api<ExerciseShares>(`/api/v2/my-exercise/${id}/share/`, { method: 'POST', body: JSON.stringify({ clients }) });
}

export interface NewExercise {
  name: string;
  description: string;
  category: number;
  muscles: number[];
  muscles_secondary: number[];
  equipment: number[];
  image?: Blob | null;
  video?: File | null;
}

/**
 * A trainer's own exercise: only they, the clients they share it with and
 * the trainers the administrator gives it to find it.
 */
export function createExercise(x: NewExercise): Promise<MyExercise> {
  const form = new FormData();
  form.append('name', x.name.trim());
  form.append('description', x.description.trim());
  form.append('language', 'es');
  form.append('category', String(x.category));
  for (const m of x.muscles) form.append('muscles', String(m));
  for (const m of x.muscles_secondary) form.append('muscles_secondary', String(m));
  for (const e of x.equipment) form.append('equipment', String(e));
  if (x.image) form.append('image', x.image, 'foto.jpg');
  if (x.video) form.append('video', x.video, x.video.name);
  return apiForm<MyExercise>('/api/v2/my-exercise/new/', form);
}

export interface Option {
  id: number;
  name: string;
  name_en?: string;
}

/** Muscles and equipment to choose from, named in Spanish, alphabetically. */
export async function listMuscles(): Promise<Option[]> {
  const page = await api<Page<Option>>('/api/v2/muscle/?limit=100');
  return page.results.sort((a, b) => muscleName(a).localeCompare(muscleName(b), 'es'));
}

export async function listEquipment(): Promise<Option[]> {
  const page = await api<Page<Option>>('/api/v2/equipment/?limit=100');
  return page.results.sort((a, b) => equipmentName(a).localeCompare(equipmentName(b), 'es'));
}

export interface TrainerShares {
  trainers: { id: number; name: string }[];
  shared: number[];
}

/** The server administrator giving an exercise to other trainers. */
export function getTrainerShares(id: number): Promise<TrainerShares> {
  return api<TrainerShares>(`/api/v2/my-exercise/${id}/share-trainers/`, {}, true);
}

export function setTrainerShares(id: number, trainers: number[]): Promise<TrainerShares> {
  return api<TrainerShares>(`/api/v2/my-exercise/${id}/share-trainers/`, { method: 'POST', body: JSON.stringify({ trainers }) }, true);
}

export interface AssignResult {
  created: { client: number; routine: number }[];
  /** Clients that could not get it (no consent, not a client). */
  refused: number[];
}

/** Give each client their own copy of a routine, on the dates given. */
export async function assignRoutine(
  routine: number,
  input: { clients: number[]; start: string; end: string; name?: string },
): Promise<AssignResult> {
  try {
    return await api<AssignResult>(`/api/v2/routine/${routine}/assign/`, { method: 'POST', body: JSON.stringify(input) });
  } catch (e) {
    // Every client refused comes back as a 400 with the same shape.
    if (e instanceof ApiError && e.status === 400 && e.body && typeof e.body === 'object' && 'refused' in e.body)
      return e.body as AssignResult;
    throw e;
  }
}

// ---- Showing an exercise -------------------------------------------------------

export const CATEGORIES: { id: number; name: string }[] = [
  { id: 10, name: 'Abdominales' },
  { id: 8, name: 'Brazos' },
  { id: 15, name: 'Cardio' },
  { id: 12, name: 'Espalda' },
  { id: 14, name: 'Gemelos' },
  { id: 13, name: 'Hombros' },
  { id: 11, name: 'Pecho' },
  { id: 9, name: 'Piernas' },
];

const MUSCLE_ES: Record<string, string> = {
  Biceps: 'Bíceps',
  Shoulders: 'Hombros',
  Chest: 'Pecho',
  Triceps: 'Tríceps',
  Abs: 'Abdominales',
  Calves: 'Gemelos',
  Glutes: 'Glúteos',
  Trapezius: 'Trapecio',
  Quads: 'Cuádriceps',
  Hamstrings: 'Isquios',
  Lats: 'Dorsales',
  Brachialis: 'Braquial',
  'Obliquus externus abdominis': 'Oblicuos',
  Soleus: 'Sóleo',
  'Serratus anterior': 'Serrato',
  'Lower back': 'Lumbares',
};

const EQUIPMENT_ES: Record<string, string> = {
  Barbell: 'Barra',
  'SZ-Bar': 'Barra Z',
  Dumbbell: 'Mancuernas',
  'Gym mat': 'Esterilla',
  'Swiss Ball': 'Fitball',
  'Pull-up bar': 'Barra de dominadas',
  'none (bodyweight exercise)': 'Peso corporal',
  Bench: 'Banco',
  'Incline bench': 'Banco inclinado',
  Kettlebell: 'Kettlebell',
  'Cable machine': 'Polea',
  'Resistance band': 'Banda elástica',
};

export const categoryName = (c: Named | null) => (c ? (CATEGORY_ES[c.name] ?? c.name) : null);
export const muscleName = (m: Named & { name_en?: string }) => MUSCLE_ES[m.name_en || m.name] ?? (m.name_en || m.name);
export const equipmentName = (e: Named) => EQUIPMENT_ES[e.name] ?? e.name;

/** The name in Spanish when there is one, else English (language 2), else any. */
export function exerciseName(ex: LibraryExercise, es: number | undefined): string {
  const t =
    ex.translations.find((x) => x.language === es) ?? ex.translations.find((x) => x.language === 2) ?? ex.translations[0];
  return t?.name ?? `Ejercicio ${ex.id}`;
}

