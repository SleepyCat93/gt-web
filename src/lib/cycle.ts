import { addDays } from './date';
import { daysBetween } from './reports';

export interface CycleDay {
  id: number;
  date: string;
  /** 0 none, 1 spotting, 2 light, 3 medium, 4 heavy. */
  flow: number;
  symptoms: string[];
  notes: string;
}

export interface CycleSettings {
  enabled: boolean;
  cycle_length: number;
  period_length: number;
}

export const FLOWS = ['Nada', 'Manchado', 'Ligero', 'Medio', 'Abundante'];

export const SYMPTOMS: { key: string; label: string }[] = [
  { key: 'cramps', label: 'Dolor/calambres' },
  { key: 'headache', label: 'Dolor de cabeza' },
  { key: 'bloating', label: 'Hinchazón' },
  { key: 'tender_breasts', label: 'Pecho sensible' },
  { key: 'acne', label: 'Granos' },
  { key: 'fatigue', label: 'Cansancio' },
  { key: 'cravings', label: 'Antojos' },
  { key: 'mood_swings', label: 'Cambios de humor' },
  { key: 'back_pain', label: 'Dolor de espalda' },
  { key: 'nausea', label: 'Náuseas' },
];

/** Bleeding that counts as period (light or more; spotting does not). */
const isPeriod = (d: CycleDay) => d.flow >= 2;

/** First days of each period, oldest first. A gap of one day still counts as the same period. */
export function periodStarts(days: CycleDay[]): string[] {
  const bleeding = days.filter(isPeriod).map((d) => d.date).sort();
  const starts: string[] = [];
  let last: string | null = null;
  for (const day of bleeding) {
    if (!last || daysBetween(last, day) > 3) starts.push(day);
    last = day;
  }
  return starts;
}

export interface Forecast {
  /** Day of the current cycle (1 = first day of the last period), or null with no period logged. */
  cycleDay: number | null;
  /** Average length used: from the last cycles (15 to 60 days), else the user's setting. */
  length: number;
  /** How many logged cycles that average comes from (0 = the setting). */
  basedOn: number;
  /** Expected first days of the next periods. */
  next: string[];
}

/** Where the user is in their cycle and when the next periods are expected. */
export function forecast(days: CycleDay[], settings: CycleSettings, today: string, ahead = 3): Forecast {
  const starts = periodStarts(days).filter((d) => d <= today);
  const lengths = starts
    .slice(1)
    .map((d, i) => daysBetween(starts[i], d) - 1)
    .filter((n) => n >= 15 && n <= 60)
    .slice(-6);
  // Never zero or less: a step of 0 days would spin the loop below forever.
  const fallback = Number.isFinite(settings.cycle_length) && settings.cycle_length > 0 ? settings.cycle_length : 28;
  const length = lengths.length ? Math.max(1, Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length)) : fallback;
  const last = starts[starts.length - 1];
  if (!last) return { cycleDay: null, length, basedOn: lengths.length, next: [] };
  const next: string[] = [];
  let d = addDays(last, length);
  // A late period: the next expected one is from today on.
  while (d < today) d = addDays(d, length);
  for (let i = 0; i < ahead; i++) next.push(addDays(d, i * length));
  return { cycleDay: daysBetween(last, today), length, basedOn: lengths.length, next };
}

/** Whether a day falls in an expected period. */
export function expected(f: Forecast, periodLength: number, day: string): boolean {
  return f.next.some((s) => day >= s && day <= addDays(s, periodLength - 1));
}
