import { expect, test } from '@playwright/test';
import { fakeWger, openSection, signIn } from './fakeWger';

test('signing in opens the diary, named in the tab', async ({ page }) => {
  await fakeWger(page);
  await signIn(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(page).toHaveTitle('Diario · CatTrainer');
  await expect(page.getByRole('complementary', { name: 'Menú', includeHidden: true })).toBeAttached();
});

test('the menu opens other pages, which name themselves and take the focus', async ({ page }) => {
  await fakeWger(page);
  await signIn(page);
  await openSection(page, 'Ajustes');
  await expect(page).toHaveTitle('Ajustes · CatTrainer');
  await expect(page.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
  await expect(page.locator('main.content')).toBeFocused();
});

test('signing out ends the session on the server too', async ({ page }) => {
  const calls = await fakeWger(page);
  await signIn(page);
  await openSection(page, 'Ajustes');
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect
    .poll(() => calls.find((c) => c.method === 'DELETE' && c.path === '/allauth/app/v1/auth/session'))
    .toMatchObject({ auth: 'Bearer ACCESS' });
  // The refresh token is gone from the device.
  expect(await page.evaluate(() => localStorage.getItem('gt.refresh'))).toBeNull();
});

test('a wrong password says so', async ({ page }) => {
  await fakeWger(page, {
    extra: (path) =>
      path === '/allauth/app/v1/auth/login' ? { status: 400, body: { status: 400, errors: [{ code: 'invalid' }] } } : undefined,
  });
  await page.goto('/login');
  await page.getByLabel('Usuario o email').fill('cliente1');
  await page.getByLabel('Contraseña').fill('mal');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Usuario o contraseña incorrectos');
});
