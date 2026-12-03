import { api, type Page } from './client';
import { dayString } from '../lib/date';

/** What a trainer sees of a client at a glance, read as that client. */
export interface ClientStatus {
  weight: { value: number; day: string; change: number | null } | null;
  /** Last day with food in the diary. */
  food: string | null;
  /** Last day with a set logged. */
  workout: string | null;
}

const asClient = (id: number): RequestInit => ({ headers: { 'X-Act-As-User': String(id) } });

/** Latest rows only (one or two per kind), so the list stays cheap. */
export async function clientStatus(id: number): Promise<ClientStatus> {
  const [w, f, l] = await Promise.all([
    api<Page<{ date: string; weight: string }>>('/api/v2/weightentry/?ordering=-date&limit=2', asClient(id)).catch(() => null),
    api<Page<{ datetime: string }>>('/api/v2/nutritiondiary/?ordering=-datetime&limit=1', asClient(id)).catch(() => null),
    api<Page<{ date: string }>>('/api/v2/workoutlog/?ordering=-date&limit=1', asClient(id)).catch(() => null),
  ]);
  const ws = w?.results ?? [];
  const day = (iso: string | undefined) => (iso ? dayString(new Date(iso)) : null);
  return {
    weight: ws[0]
      ? { value: Number(ws[0].weight), day: day(ws[0].date)!, change: ws[1] ? Number(ws[0].weight) - Number(ws[1].weight) : null }
      : null,
    food: day(f?.results[0]?.datetime),
    workout: day(l?.results[0]?.date),
  };
}

/** Whole days from `day` to today (0 = today). */
export function daysAgo(day: string, today = dayString()): number {
  const [a, b] = [day, today].map((d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return Date.UTC(y, m - 1, dd);
  });
  return Math.round((b - a) / 86_400_000);
}

export function agoText(day: string | null): string {
  if (!day) return 'nunca';
  const n = daysAgo(day);
  return n <= 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} días`;
}

/** Days since the client last logged anything (food, weight or a set); null if never. */
export function quietDays(s: ClientStatus): number | null {
  const last = [s.food, s.workout, s.weight?.day].filter((d): d is string => !!d).sort().pop();
  return last ? daysAgo(last) : null;
}
