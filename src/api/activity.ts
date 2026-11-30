import { api, apiAll, type Page } from './client';
import type { Category, Measurement } from './body';
import { dayString, dayToInstant } from '../lib/date';

/**
 * Daily steps and cardio minutes, kept as wger measurements: steps in the
 * user's official steps category (the one a health sync also fills), cardio
 * in a category of its own. One value per day: saving a day again replaces it.
 */

export const CARDIO_NAME = 'Cardio';
export const CARDIO_UNIT = 'min';

export type ActivityKind = 'steps' | 'cardio';

export const isCardio = (c: Pick<Category, 'name' | 'unit' | 'metric_type'>) =>
  c.metric_type === 'custom' && c.name === CARDIO_NAME && c.unit === CARDIO_UNIT;

const isSteps = (c: Category) => c.metric_type === 'steps' || (c.metric_type === 'custom' && /^pasos$/i.test(c.name.trim()));

async function categories(): Promise<Category[]> {
  const page = await api<Page<Category>>('/api/v2/measurement-category/?limit=200');
  return page.results;
}

/** The category for steps or cardio, or null when there is none yet. */
export async function findActivityCategory(kind: ActivityKind): Promise<Category | null> {
  const all = await categories();
  if (kind === 'cardio') return all.find(isCardio) ?? null;
  // The typed one first: health syncs write there.
  return all.find((c) => c.metric_type === 'steps') ?? all.find(isSteps) ?? null;
}

async function ensureCategory(kind: ActivityKind): Promise<Category> {
  const found = await findActivityCategory(kind);
  if (found) return found;
  return api<Category>('/api/v2/measurement-category/', {
    method: 'POST',
    body: JSON.stringify(
      kind === 'steps'
        ? { name: 'Pasos', unit: '', metric_type: 'steps' }
        : { name: CARDIO_NAME, unit: CARDIO_UNIT, metric_type: 'custom' },
    ),
  });
}

export interface DayValue {
  day: string;
  value: number;
  /** The measurement ids of that day (more than one when a sync wrote several). */
  ids: string[];
}

/** Values per local day from `from` on, oldest first. Several entries on one day add up. */
export async function activitySince(kind: ActivityKind, from: string): Promise<DayValue[]> {
  const cat = await findActivityCategory(kind);
  if (!cat) return [];
  const rows = await apiAll<Measurement>(`/api/v2/measurement/?category=${cat.id}&date__gte=${from}&ordering=date&limit=1000`);
  const byDay = new Map<string, DayValue>();
  for (const r of rows) {
    const day = r.date.length > 10 ? dayString(new Date(r.date)) : r.date;
    if (day < from) continue;
    const cur = byDay.get(day) ?? { day, value: 0, ids: [] };
    cur.value += Number(r.value);
    cur.ids.push(r.id);
    byDay.set(day, cur);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** Set the value of one day: replaces what that day had; null clears it. */
export async function setActivity(kind: ActivityKind, day: string, value: number | null, existing: DayValue | undefined): Promise<void> {
  const cat = await ensureCategory(kind);
  const [first, ...rest] = existing?.ids ?? [];
  for (const id of rest) await api<void>(`/api/v2/measurement/${id}/`, { method: 'DELETE' });
  if (value === null) {
    if (first) await api<void>(`/api/v2/measurement/${first}/`, { method: 'DELETE' });
    return;
  }
  if (first) {
    await api(`/api/v2/measurement/${first}/`, { method: 'PATCH', body: JSON.stringify({ value }) });
    return;
  }
  await api('/api/v2/measurement/', {
    method: 'POST',
    body: JSON.stringify({ category: cat.id, date: dayToInstant(day, '20:00'), value }),
  });
}
