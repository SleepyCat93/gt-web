import { api, apiAll, apiBlob, apiForm, ApiError, type Page } from './client';

/** How a day went: sleep, mood and stress on 1 to 5, and water drunk. */
export interface DailyCheck {
  id: number;
  date: string;
  sleep_hours: string | null;
  sleep_quality: number | null;
  mood: number | null;
  stress: number | null;
  water_ml: number;
  notes: string;
}

export type DailyCheckChanges = Partial<Omit<DailyCheck, 'id' | 'date'>>;

/** The days from `since` on, newest first; null on a server without them (404). */
export async function listDailyChecks(since: string): Promise<DailyCheck[] | null> {
  try {
    return (await api<Page<DailyCheck>>(`/api/v2/daily-check/?date__gte=${since}&ordering=-date&limit=400`)).results;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** Change a day's row, creating it on its first change. */
export function saveDailyCheck(day: string, existing: DailyCheck | undefined, changes: DailyCheckChanges): Promise<DailyCheck> {
  return existing
    ? api<DailyCheck>(`/api/v2/daily-check/${existing.id}/`, { method: 'PATCH', body: JSON.stringify(changes) })
    : api<DailyCheck>('/api/v2/daily-check/', { method: 'POST', body: JSON.stringify({ date: day, ...changes }) });
}

export type Pose = 'front' | 'side' | 'back';
export const POSES: { value: Pose; label: string }[] = [
  { value: 'front', label: 'Frente' },
  { value: 'side', label: 'Perfil' },
  { value: 'back', label: 'Espalda' },
];

export interface ProgressPhoto {
  id: number;
  date: string;
  pose: Pose | '';
  description: string;
  width: number;
  height: number;
}

/** Every photo, newest first. */
export function listPhotos(): Promise<ProgressPhoto[]> {
  return apiAll<ProgressPhoto>('/api/v2/gallery/?ordering=-date,-id&limit=100');
}

export function uploadPhoto(file: Blob, date: string, pose: Pose, name = 'foto.jpg'): Promise<ProgressPhoto> {
  const form = new FormData();
  form.append('image', file, name);
  form.append('date', date);
  form.append('pose', pose);
  return apiForm<ProgressPhoto>('/api/v2/gallery/', form);
}

export function deletePhoto(id: number): Promise<void> {
  return api<void>(`/api/v2/gallery/${id}/`, { method: 'DELETE' });
}

/** The picture itself, only with the user's token (never a public address). */
export function photoBlob(id: number): Promise<Blob> {
  return apiBlob(`/api/v2/gallery/${id}/file/`);
}
