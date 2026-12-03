/** Local calendar day as YYYY-MM-DD (never via toISOString, which is UTC). */
export function dayString(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return dayString(new Date(y, m - 1, d + n));
}

/** A local day and "HH:MM" time as an ISO instant (noon when no time is given). */
export function dayToInstant(day: string, time: string | null = null): string {
  const [y, m, d] = day.split('-').map(Number);
  const [hh, mm] = (time ?? '12:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0, 0).toISOString();
}

/** When to log food: now if it is today, otherwise that day at the meal's time. */
export function logInstant(day: string, mealTime: string | null, now: Date = new Date()): string {
  return day === dayString(now) ? now.toISOString() : dayToInstant(day, mealTime);
}

export function formatDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const text = new Date(y, m - 1, d).toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "30/11" or "30/11/2027" when the year is not the current one. */
export function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return y === new Date().getFullYear() ? `${d}/${m}` : `${d}/${m}/${y}`;
}

/** "1 oct", or "1 oct 2025" when the year is not the current one. */
export function monthDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const text = new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
  return y === new Date().getFullYear() ? text : `${text} ${y}`;
}

/** "30/11 – 6/12" */
export function dayRange(from: string, to: string): string {
  return `${shortDay(from)} – ${shortDay(to)}`;
}
