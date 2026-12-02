import { expect, it } from 'vitest';
import { logout } from '../api/auth';

it("forgets this phone's Health Connect sync on sign-out, so the next account does not get its data", () => {
  localStorage.setItem('gt.healthConnect', JSON.stringify({ on: true, last: null }));
  localStorage.setItem('gt.weightUnit', 'kg');
  logout();
  expect(localStorage.getItem('gt.healthConnect')).toBeNull();
  expect(localStorage.getItem('gt.weightUnit')).toBe('kg');
});
