import { agoText, daysAgo, quietDays } from '../api/clientStatus';
import { addDays, dayString } from '../lib/date';

const today = dayString();

it('says how long ago a day was', () => {
  expect(daysAgo(addDays(today, -3))).toBe(3);
  expect(agoText(today)).toBe('hoy');
  expect(agoText(addDays(today, -1))).toBe('ayer');
  expect(agoText(addDays(today, -5))).toBe('hace 5 días');
  expect(agoText(null)).toBe('nunca');
});

it('counts the quiet days from the latest thing logged', () => {
  expect(quietDays({ weight: { value: 80, day: addDays(today, -9), change: null }, food: addDays(today, -4), workout: null })).toBe(4);
  expect(quietDays({ weight: null, food: null, workout: null })).toBeNull();
});
