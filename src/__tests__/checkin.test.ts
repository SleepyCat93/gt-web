import { expect, it } from 'vitest';
import { checkinGroup } from '../lib/checkin';
import type { Category } from '../api/body';

const c = (name: string, unit: string) => ({ id: name, name, unit, metric_type: 'custom' }) as Category;

it('asks for tape measures and body fat, folds the rest, hides device metrics', () => {
  expect(checkinGroup(c('Cintura', 'cm'))).toBe('main');
  expect(checkinGroup(c('Cuello', 'cm'))).toBe('main');
  expect(checkinGroup(c('Grasa corporal', '%'))).toBe('main');
  expect(checkinGroup(c('cadera', 'cm'))).toBe('main');
  expect(checkinGroup(c('Altura', 'cm'))).toBe('hidden');
  expect(checkinGroup(c('Agua corporal', '%'))).toBe('more');
  expect(checkinGroup(c('Masa magra', 'kg'))).toBe('more');
  expect(checkinGroup(c('Metabolismo basal', 'kcal'))).toBe('more');
  // A bare lowercase word in a normal unit is a typed category, not an import.
  expect(checkinGroup(c('peso', 'kg'))).toBe('more');
  for (const [name, unit] of [
    ['blood_oxygen_saturation_max', 'percent'],
    ['HRV_avg', 'ms'],
    ['heart_rate_max', 'bpm'],
    ['FC en reposo', 'bpm'],
    ['Oxígeno en sangre', '%'],
    ['Saturación de oxígeno', '%'],
    ['Frecuencia respiratoria', 'rpm'],
    ['VO2 máx', 'ml/kg/min'],
    ['Pasos', ''],
    ['steps_cadence_avg', 'steps_per_second'],
    ['respiratory_rate_avg', 'breaths/min'],
    ['distance', 'm'],
    ['elevation_gained', 'm'],
  ])
    expect(checkinGroup(c(name, unit)), name).toBe('hidden');
});
