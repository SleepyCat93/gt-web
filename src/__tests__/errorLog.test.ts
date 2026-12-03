import { beforeEach, expect, it } from 'vitest';
import { logError, recentErrors, reportBody } from '../lib/errorLog';

beforeEach(() => localStorage.clear());

it('keeps only the last ten errors, short, with the page', () => {
  for (let i = 0; i < 12; i++) logError(new Error(`fallo ${i} ${'x'.repeat(300)}`), '/entreno');
  const list = recentErrors();
  expect(list).toHaveLength(10);
  expect(list[0].message.startsWith('fallo 2')).toBe(true);
  expect(list[9].message.length).toBe(200);
  expect(list[9].page).toBe('/entreno');
});

it('puts version and errors in the report', () => {
  logError('sin conexión', '/diario');
  const body = reportBody('abc123 (2026-12-03)');
  expect(body).toContain('Versión: abc123 (2026-12-03)');
  expect(body).toContain('/diario: sin conexión');
});
