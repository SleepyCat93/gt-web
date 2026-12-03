import { expect, it } from 'vitest';
import { monthDay } from '../lib/date';

it('writes a day as «1 oct», with the year only when it is not this one', () => {
  const y = new Date().getFullYear();
  expect(monthDay(`${y}-10-01`)).toBe('1 oct');
  expect(monthDay(`${y}-12-15`)).toBe('15 dic');
  expect(monthDay(`${y - 1}-05-03`)).toBe(`3 may ${y - 1}`);
});
