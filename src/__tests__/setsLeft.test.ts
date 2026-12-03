import { expect, it } from 'vitest';
import { setsLeftText } from '../lib/setsLeft';

it('says how many sets are left without «1 de 1 series»', () => {
  expect(setsLeftText(1, 1)).toBe('1 serie');
  expect(setsLeftText(3, 3)).toBe('3 series');
  expect(setsLeftText(1, 2)).toBe('Falta 1 de 2 series');
  expect(setsLeftText(2, 4)).toBe('Faltan 2 de 4 series');
});
