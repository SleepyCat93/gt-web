import { afterEach, expect, it, vi } from 'vitest';
import { closeOnBack, handleBack } from '../lib/backButton';

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(), exitApp: vi.fn() } }));

const stops: Array<() => void> = [];
afterEach(() => stops.splice(0).forEach((s) => s()));

it('closes the open menu instead of going back or leaving', () => {
  const close = vi.fn();
  const exit = vi.fn();
  const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
  stops.push(closeOnBack(close));
  handleBack(true, exit);
  expect(close).toHaveBeenCalledTimes(1);
  expect(back).not.toHaveBeenCalled();
  expect(exit).not.toHaveBeenCalled();
});

it('goes back when it can and leaves the app only at the start', () => {
  const exit = vi.fn();
  const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
  handleBack(true, exit);
  expect(back).toHaveBeenCalledTimes(1);
  handleBack(false, exit);
  expect(exit).toHaveBeenCalledTimes(1);
});

it('stops closing once the menu is gone', () => {
  const close = vi.fn();
  const exit = vi.fn();
  closeOnBack(close)();
  handleBack(false, exit);
  expect(close).not.toHaveBeenCalled();
  expect(exit).toHaveBeenCalled();
});
