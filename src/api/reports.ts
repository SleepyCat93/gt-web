import { api, type Page } from './client';
import type { LogItem } from './nutrition';
import type { WorkoutLog } from './training';
import type { WeightEntry } from './body';

/**
 * Raw data for the reports. Everything is read for the account the app works
 * as, so a trainer working as a client sees that client's reports.
 */

/** Follow wger's `next` links so a long period is not cut at one page. */
async function all<T>(path: string, max = 20): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = path;
  for (let i = 0; next && i < max; i++) {
    const page: Page<T> = await api<Page<T>>(next);
    out.push(...page.results);
    next = page.next ? toPath(page.next) : null;
  }
  return out;
}

/** wger returns absolute `next` URLs; keep only the path so it goes through the same origin. */
function toPath(url: string): string {
  try {
    const u = new URL(url, window.location.origin);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

/** Weight entries from `from` on, oldest first. */
export async function weightsSince(from: string): Promise<WeightEntry[]> {
  const rows = await all<WeightEntry>(`/api/v2/weightentry/?ordering=date&date__gte=${from}&limit=500`);
  return rows.filter((r) => r.date.slice(0, 10) >= from);
}

/** Every food logged from `from` (inclusive) to `to` (exclusive), in any plan: diary and ticked diets. */
export function foodLogsBetween(from: string, to: string): Promise<LogItem[]> {
  return all<LogItem>(`/api/v2/nutritiondiary/?datetime__date__gte=${from}&datetime__date__lt=${to}&limit=1000`);
}

/** Sets logged from `from` on. */
export async function workoutLogsSince(from: string): Promise<WorkoutLog[]> {
  const rows = await all<WorkoutLog>(`/api/v2/workoutlog/?ordering=-date&date__gte=${from}&limit=1000`);
  return rows.filter((r) => r.date.slice(0, 10) >= from);
}
