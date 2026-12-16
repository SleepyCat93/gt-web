import type { Category } from '../api/body';

/**
 * Which measurements the Check-In form asks for.
 *
 * - main: tape measures in cm (waist, hips, neck…) and body fat, the ones a
 *   person takes by hand each week. Height is in the profile, not here.
 * - more: other hand-named ones (body water, lean mass, basal metabolism…),
 *   folded under «Más medidas».
 * - hidden: what a watch or an import recorded (heart rate variability,
 *   oxygen, cadence…). They show in Informes, never as a field to type into.
 */
export type CheckinGroup = 'main' | 'more' | 'hidden';

const DEVICE_UNITS = /bpm|ms\b|breaths|steps|per_second|percent|\/min|^m$/i;
/** An import's field name (distance, heart_rate_max), not one a person typed. */
const RAW_KEY = /^[a-z0-9]+(_[a-z0-9]+)*$/;
const MAIN_NAMES = /grasa corporal/i;
/** Spanish names of what a watch measures: never typed in by hand. */
const DEVICE_NAMES =
  /^(fc\b|frecuencia (cardiaca|cardíaca|respiratoria)|pulso|ox[ií]geno|saturaci[oó]n|spo2|hrv|vfc|variabilidad|vo2|pasos|distancia|cadencia|desnivel|calor[ií]as activas|respiraci[oó]n)/i;
const NOT_HERE = /^(altura|estatura)$/i;

export function checkinGroup(c: Category): CheckinGroup {
  const name = c.name.trim();
  const unit = c.unit.trim();
  // A raw key is snake_case, or a bare word with a device unit («distance»,
  // m). Any other unit keeps the name in the form: «peso» in kg is typed by
  // a person, not imported.
  const rawKey = RAW_KEY.test(name) && (name.includes('_') || DEVICE_UNITS.test(unit));
  if (rawKey || DEVICE_UNITS.test(unit) || NOT_HERE.test(name)) return 'hidden';
  if (DEVICE_NAMES.test(name)) return 'hidden';
  if (unit.toLowerCase() === 'cm' || MAIN_NAMES.test(name)) return 'main';
  return 'more';
}
