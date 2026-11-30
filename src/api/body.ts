import { api, type Page } from './client';
import { dayToInstant } from '../lib/date';
import { isCardio } from './activity';

/** Body weight lives in wger's official weight category; this API writes it. */
export interface WeightEntry {
  id: string;
  date: string;
  weight: string | number;
}

export interface Category {
  id: string;
  name: string;
  unit: string;
  metric_type: string;
  parent: string | null;
}

export interface Measurement {
  id: string;
  category: string;
  date: string;
  value: string | number;
  notes?: string;
}

/** Types the check-in leaves out: weight has its own field, the rest come from devices. */
const NOT_IN_CHECKIN = new Set([
  'body_weight',
  'blood_pressure',
  'heart_rate',
  'steps',
  'distance',
  'energy',
  'sleep',
  'sleep_total',
  'sleep_light',
  'sleep_deep',
  'sleep_rem',
  'sleep_awake',
]);

export async function latestWeights(limit = 30): Promise<WeightEntry[]> {
  const page = await api<Page<WeightEntry>>(`/api/v2/weightentry/?ordering=-date&limit=${limit}`);
  return page.results;
}

export function addWeight(day: string, weight: number): Promise<WeightEntry> {
  return api<WeightEntry>('/api/v2/weightentry/', {
    method: 'POST',
    body: JSON.stringify({ date: dayToInstant(day, '08:00'), weight }),
  });
}

export async function checkinCategories(): Promise<Category[]> {
  const page = await api<Page<Category>>('/api/v2/measurement-category/?limit=200');
  return page.results
    // Steps and cardio have their own card (see api/activity).
    .filter((c) => !NOT_IN_CHECKIN.has(c.metric_type) && !isCardio(c) && !/^pasos$/i.test(c.name.trim()))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export function createCategory(name: string, unit: string): Promise<Category> {
  return api<Category>('/api/v2/measurement-category/', {
    method: 'POST',
    body: JSON.stringify({ name: name.trim(), unit: unit.trim(), metric_type: 'custom' }),
  });
}

export async function latestMeasurement(categoryId: string): Promise<Measurement | null> {
  const page = await api<Page<Measurement>>(`/api/v2/measurement/?category=${categoryId}&ordering=-date&limit=1`);
  return page.results[0] ?? null;
}

export function addMeasurement(categoryId: string, day: string, value: number): Promise<Measurement> {
  return api<Measurement>('/api/v2/measurement/', {
    method: 'POST',
    body: JSON.stringify({ category: categoryId, date: dayToInstant(day, '08:00'), value }),
  });
}

export function deleteWeight(id: string): Promise<void> {
  return api<void>(`/api/v2/weightentry/${id}/`, { method: 'DELETE' });
}
