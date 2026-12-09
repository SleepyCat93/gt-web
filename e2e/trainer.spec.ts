import { expect, test } from '@playwright/test';
import { fakeWger, openSection, signIn } from './fakeWger';

const CLIENT = {
  id: 1,
  trainer: 2,
  trainer_username: 'coach',
  client: 7,
  client_username: 'cliente1',
  client_first_name: 'Ana',
  client_last_name: 'López',
  client_consented: true,
};

test('a trainer working as a client sees their medication but cannot change it', async ({ page }) => {
  const calls = await fakeWger(page, { username: 'coach', clients: [CLIENT] });
  await signIn(page, 'coach');
  await openSection(page, 'Clientes');
  await page.getByRole('button', { name: 'Trabajar como Ana López' }).click();

  await openSection(page, 'Medicación');
  await expect(page).toHaveTitle('Medicación · CatTrainer');
  const mine = page.getByRole('region', { name: 'Lo que tomo' });
  await expect(mine.getByText('Solo lo cambia tu cliente.')).toBeVisible();
  await expect(mine.getByRole('button', { name: '+ Añadir' })).toHaveCount(0);

  // Every request is made as the client, with the trainer's own token.
  await expect.poll(() => calls.some((c) => c.path === '/api/v2/medication/' && c.actAs === '7')).toBe(true);
  expect(calls.filter((c) => c.actAs === '7').every((c) => c.auth?.startsWith('Bearer '))).toBe(true);
});

test('the client sees the add button on their own medication', async ({ page }) => {
  await fakeWger(page);
  await signIn(page);
  await openSection(page, 'Medicación');
  await expect(page.getByRole('region', { name: 'Lo que tomo' }).getByRole('button', { name: '+ Añadir' })).toBeVisible();
});
