import { api, ApiError, type Page } from './client';
import type { CycleDay, CycleSettings } from '../lib/cycle';

/**
 * Menstrual cycle: only the user changes it; a trainer working as them reads
 * it. Plain wger has none (404): that reads as null.
 */
export async function getCycleSettings(): Promise<CycleSettings | null> {
  try {
    return await api<CycleSettings>('/api/v2/cycle-settings/');
  } catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return null;
    throw e;
  }
}

export function updateCycleSettings(changes: Partial<CycleSettings>): Promise<CycleSettings> {
  return api<CycleSettings>('/api/v2/cycle-settings/', { method: 'PATCH', body: JSON.stringify(changes) });
}

export async function listCycleDays(since: string): Promise<CycleDay[]> {
  return (await api<Page<CycleDay>>(`/api/v2/cycle-day/?date__gte=${since}&ordering=date&limit=1000`)).results;
}

export function saveCycleDay(day: string, existing: CycleDay | undefined, changes: Partial<Omit<CycleDay, 'id' | 'date'>>): Promise<CycleDay> {
  return existing
    ? api<CycleDay>(`/api/v2/cycle-day/${existing.id}/`, { method: 'PATCH', body: JSON.stringify(changes) })
    : api<CycleDay>('/api/v2/cycle-day/', { method: 'POST', body: JSON.stringify({ date: day, ...changes }) });
}

export function deleteCycleDay(id: number): Promise<void> {
  return api<void>(`/api/v2/cycle-day/${id}/`, { method: 'DELETE' });
}
