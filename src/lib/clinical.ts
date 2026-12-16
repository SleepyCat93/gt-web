import type { Medication, MedicationLog } from '../api/clinical';
import { addDays, dayString, dayToInstant } from './date';

/** Monday = 0, like the server. */
export const weekdayOf = (day: string) => (new Date(`${day}T12:00`).getDay() + 6) % 7;

/**
 * A number typed with a comma, as a clean numeric string; null when it is not
 * a number at all. Doses and lab values go to the server as text, so garbage
 * here would show up later as «NaN mg» or a broken range.
 */
export function decimalOrNull(raw: string): string | null {
  const t = raw.trim().replace(',', '.');
  if (!t || !/^\d+(\.\d+)?$/.test(t)) return null;
  const v = Number(t);
  // Enough digits pass the regex but overflow to Infinity as a number.
  if (!Number.isFinite(v)) return null;
  return String(v);
}

export const WEEKDAY_SHORT = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** Whether the medication is due on that day. */
export function dueOn(m: Medication, day: string): boolean {
  if (!m.active) return false;
  if (m.start && day < m.start) return false;
  if (m.end && day > m.end) return false;
  return m.weekdays.length === 0 || m.weekdays.includes(weekdayOf(day));
}

export interface Dose {
  medication: Medication;
  /** "HH:MM", or null for "any time". */
  time: string | null;
  /** The log that covers it, if any. */
  log: MedicationLog | null;
}

/**
 * The doses of a day, in time order. Logs of that day fill the doses of their
 * medication in order, so a dose taken late still counts.
 */
export function dosesOf(meds: Medication[], logs: MedicationLog[], day: string, dayOfLog: (l: MedicationLog) => string): Dose[] {
  const out: Dose[] = [];
  for (const m of meds) {
    if (!dueOn(m, day)) continue;
    const mine = logs.filter((l) => l.medication === m.id && dayOfLog(l) === day).sort((a, b) => a.datetime.localeCompare(b.datetime));
    const times = m.times.length ? m.times : [null];
    times.forEach((time, i) => out.push({ medication: m, time, log: mine[i] ?? null }));
  }
  return out.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99') || a.medication.name.localeCompare(b.medication.name, 'es'));
}

/** The instant of a dose on a day: its planned time, or now (midday on another day) when it has none. */
export function doseInstant(day: string, time: string | null, now = new Date()): string {
  // Built from components, not parsed as text: a time inside the DST hour
  // change does not exist as `YYYY-MM-DDTHH:MM` and would be Invalid Date.
  if (time) return dayToInstant(day, time);
  return day === dayString(now) ? now.toISOString() : dayToInstant(day);
}

export interface Reminder {
  medication: Medication;
  day: string;
  time: string;
  at: Date;
}

/**
 * The reminders to set on the phone: every timed dose from now on, within
 * `days` days, that is not logged yet. At most `max`, the soonest first.
 */
export function remindersFrom(
  meds: Medication[],
  logs: MedicationLog[],
  now: Date,
  dayOfLog: (l: MedicationLog) => string,
  days = 14,
  max = 200,
): Reminder[] {
  const out: Reminder[] = [];
  const today = dayString(now);
  for (let i = 0; i < days; i++) {
    const day = addDays(today, i);
    for (const d of dosesOf(meds, logs, day, dayOfLog)) {
      if (!d.time || d.log) continue;
      const at = new Date(dayToInstant(day, d.time));
      if (at > now) out.push({ medication: d.medication, day, time: d.time, at });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, max);
}

/** "Lunes y jueves", "Todos los días", "L X V". */
export function scheduleText(m: Medication): string {
  const days =
    m.weekdays.length === 0 || m.weekdays.length === 7
      ? 'Todos los días'
      : m.weekdays.length === 1
        ? ['Los lunes', 'Los martes', 'Los miércoles', 'Los jueves', 'Los viernes', 'Los sábados', 'Los domingos'][m.weekdays[0]]
        : m.weekdays.map((d) => WEEKDAY_SHORT[d]).join(' ');
  return m.times.length ? `${days} · ${m.times.join(', ')}` : days;
}

/** The next day from today (included) when it is due, within two weeks. */
export function nextDue(m: Medication, today: string): string | null {
  for (let i = 0; i < 14; i++) {
    const d = addDays(today, i);
    if (dueOn(m, d)) return d;
  }
  return null;
}

// ---- Lab tests ------------------------------------------------------------------

export interface LabTest {
  key: string;
  name: string;
  unit: string;
  low: number | null;
  high: number | null;
}

/**
 * Common tests with usual adult reference ranges. Orientative only: each lab
 * prints its own, which the person can type instead.
 */
export const LAB_TESTS: LabTest[] = [
  { key: 'glucose', name: 'Glucosa en ayunas', unit: 'mg/dL', low: 70, high: 100 },
  { key: 'hba1c', name: 'Hemoglobina glicosilada (HbA1c)', unit: '%', low: 4, high: 5.7 },
  { key: 'insulin', name: 'Insulina', unit: 'µUI/mL', low: 2, high: 25 },
  { key: 'cholesterol', name: 'Colesterol total', unit: 'mg/dL', low: null, high: 200 },
  { key: 'hdl', name: 'Colesterol HDL', unit: 'mg/dL', low: 40, high: null },
  { key: 'ldl', name: 'Colesterol LDL', unit: 'mg/dL', low: null, high: 130 },
  { key: 'triglycerides', name: 'Triglicéridos', unit: 'mg/dL', low: null, high: 150 },
  { key: 'creatinine', name: 'Creatinina', unit: 'mg/dL', low: 0.6, high: 1.2 },
  { key: 'uric_acid', name: 'Ácido úrico', unit: 'mg/dL', low: 3.5, high: 7.2 },
  { key: 'alt', name: 'GPT (ALT)', unit: 'U/L', low: 7, high: 56 },
  { key: 'ast', name: 'GOT (AST)', unit: 'U/L', low: 10, high: 40 },
  { key: 'tsh', name: 'TSH', unit: 'mUI/L', low: 0.4, high: 4 },
  { key: 'vitamin_d', name: 'Vitamina D', unit: 'ng/mL', low: 30, high: 100 },
  { key: 'ferritin', name: 'Ferritina', unit: 'ng/mL', low: 30, high: 300 },
  { key: 'hemoglobin', name: 'Hemoglobina', unit: 'g/dL', low: 12, high: 17.5 },
  { key: 'b12', name: 'Vitamina B12', unit: 'pg/mL', low: 200, high: 900 },
];

export type Flag = 'low' | 'high' | 'ok' | null;

export function flagOf(value: number, low: number | null, high: number | null): Flag {
  if (low === null && high === null) return null;
  if (low !== null && value < low) return 'low';
  if (high !== null && value > high) return 'high';
  return 'ok';
}
