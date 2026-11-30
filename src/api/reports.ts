import { apiAll as all, instantRange } from './client';
import { localDay } from '../lib/reports';
import type { LogItem } from './nutrition';
import type { WorkoutLog } from './training';
import type { WeightEntry } from './body';

/**
 * Raw data for the reports. Everything is read for the account the app works
 * as, so a trainer working as a client sees that client's reports.
 */

/** Weight entries from `from` on, oldest first. */
export async function weightsSince(from: string): Promise<WeightEntry[]> {
  const rows = await all<WeightEntry>(`/api/v2/weightentry/?ordering=date&date__gte=${from}&limit=500`);
  return rows.filter((r) => localDay(r.date) >= from);
}

/** Every food logged from `from` (inclusive) to `to` (exclusive), in any plan: diary and ticked diets. */
export async function foodLogsBetween(from: string, to: string): Promise<LogItem[]> {
  const rows = await all<LogItem>(`/api/v2/nutritiondiary/?${instantRange(from, to)}&limit=1000`);
  // Checked again here too, in case the server ignores a filter.
  return rows.filter((r) => {
    const day = localDay(r.datetime);
    return day >= from && day < to;
  });
}

/** Sets logged from `from` on. */
export async function workoutLogsSince(from: string): Promise<WorkoutLog[]> {
  const rows = await all<WorkoutLog>(`/api/v2/workoutlog/?ordering=-date&date__gte=${from}&limit=1000`);
  return rows.filter((r) => localDay(r.date) >= from);
}
