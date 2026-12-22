import { expect, test } from '@playwright/test';
import { fakeWger, signIn } from './fakeWger';

// The mobile bottom nav (Diario, Entreno, Check-In, Informes, Menú) is the
// primary navigation on the phone projects; the desktop drawer stays above
// 1024px, where this nav is hidden by CSS.
test('the bottom nav jumps between the five main destinations', async ({ page }, info) => {
  test.skip(info.project.name !== 'movil', 'mobile bottom nav only');
  await fakeWger(page);
  await signIn(page);
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Entreno' }).click();
  await expect(page).toHaveURL(/\/ejercicios$/);
  await nav.getByRole('link', { name: 'Check-In' }).click();
  await expect(page).toHaveURL(/\/checkin$/);
  await nav.getByRole('link', { name: 'Informes' }).click();
  await expect(page).toHaveURL(/\/informes$/);
  await nav.getByRole('link', { name: 'Diario' }).click();
  await expect(page).toHaveURL(/\/$/);
});
