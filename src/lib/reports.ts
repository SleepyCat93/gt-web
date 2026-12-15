import type { WeightEntry } from '../api/body';
import type { Ingredient, LogItem } from '../api/nutrition';
import type { WorkoutLog } from '../api/training';
import { totals } from './workout';
import { addDays, dayString } from './date';
import { itemTotals } from './nutrients';

export type Period = '4s' | '3m' | '6m' | '1a';

export const PERIODS: { id: Period; label: string; days: number }[] = [
  { id: '4s', label: '4 semanas', days: 28 },
  { id: '3m', label: '3 meses', days: 91 },
  { id: '6m', label: '6 meses', days: 182 },
  { id: '1a', label: '1 año', days: 364 },
];

/** First day of the period that ends today: a Monday, so weeks are whole. */
export function periodStart(period: Period, today = dayString()): string {
  const days = PERIODS.find((p) => p.id === period)!.days;
  return weekOf(addDays(today, -(days - 1)));
}

/** Days from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): number {
  const [a, b] = [from, to].map((d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return Date.UTC(y, m - 1, dd);
  });
  return Math.round((b - a) / 86_400_000) + 1;
}

/**
 * Where the charts start: the period start, or the Monday of the first data
 * when the account has less history than the period, so rates and averages
 * are not diluted by days before anything was logged.
 */
export function shownStart(from: string, firstDays: (string | undefined)[]): string {
  const first = firstDays.filter((d): d is string => !!d).sort()[0];
  return first && first > from ? weekOf(first) : from;
}

/** A wger date or instant as a local YYYY-MM-DD day. */
export function localDay(value: string): string {
  return value.length > 10 ? dayString(new Date(value)) : value;
}

/** Monday of the week a day falls in. */
export function weekOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay() || 7;
  return addDays(day, 1 - dow);
}

export interface Point {
  day: string;
  value: number;
}

/** One weight per day (the last one logged), oldest first. */
export function weightSeries(rows: WeightEntry[]): Point[] {
  const byDay = new Map<string, number>();
  for (const r of rows) byDay.set(localDay(r.date), Number(r.weight));
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, value }));
}

export interface DayKcal {
  day: string;
  energy: number;
  protein: number;
  carbohydrates: number;
  fat: number;
  /** False when some food of the day had no data loaded: its kcal count too low. */
  complete?: boolean;
}

/** Kcal and macros of each day with food logged, oldest first. */
export function kcalByDay(logs: LogItem[], ingredients: Map<number, Ingredient>): DayKcal[] {
  const byDay = new Map<string, DayKcal>();
  for (const l of logs) {
    const day = localDay(l.datetime);
    const ing = ingredients.get(l.ingredient);
    const t = itemTotals(l, ing);
    const cur = byDay.get(day) ?? { day, energy: 0, protein: 0, carbohydrates: 0, fat: 0, complete: true };
    cur.energy += t.energy;
    cur.protein += t.protein;
    cur.carbohydrates += t.carbohydrates;
    cur.fat += t.fat;
    // An ingredient not (yet) loaded counts 0 kcal: the day is kept, but
    // marked so averages leave it out instead of pulling them down.
    if (!ing) cur.complete = false;
    byDay.set(day, cur);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** Average kcal of each week, over the days that have food logged. */
export function weeklyAverage(days: DayKcal[]): Point[] {
  const weeks = new Map<string, { total: number; n: number }>();
  for (const d of days) {
    if (d.complete === false) continue;
    const w = weekOf(d.day);
    const cur = weeks.get(w) ?? { total: 0, n: 0 };
    cur.total += d.energy;
    cur.n += 1;
    weeks.set(w, cur);
  }
  return [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, value: v.total / v.n }));
}

export interface WeekTraining {
  week: string;
  /** Days with at least one set logged. */
  days: number;
  sets: number;
  /** Sum of kg × reps (lb converted, timed sets left out). */
  volume: number;
}

/** Training per week, every week of the period (empty ones too), oldest first. */
export function trainingByWeek(logs: WorkoutLog[], from: string, to = dayString()): WeekTraining[] {
  const weeks = new Map<string, { days: Set<string>; sets: number; volume: number }>();
  for (let w = weekOf(from); w <= to; w = addDays(w, 7)) weeks.set(w, { days: new Set(), sets: 0, volume: 0 });
  for (const l of logs) {
    const day = localDay(l.date);
    const cur = weeks.get(weekOf(day));
    if (!cur) continue;
    cur.days.add(day);
    cur.sets += 1;
    cur.volume += totals([l], 'kg').volume;
  }
  return [...weeks.entries()].map(([week, v]) => ({ week, days: v.days.size, sets: v.sets, volume: v.volume }));
}

/** Change from the first to the last value; null with fewer than two points. */
export function change(points: Point[]): number | null {
  return points.length < 2 ? null : points[points.length - 1].value - points[0].value;
}

export const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
