import { expect, test } from '@playwright/test';
import { fakeWger, signIn } from './fakeWger';

// iPhone in portrait: with the black-translucent status bar the page runs under the
// Dynamic Island, so the ☰ button must start below the safe area or it can't be tapped.
test('the menu button stays below the iPhone notch in portrait', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name !== 'movil', 'needs Chromium on the phone project');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: 59, bottom: 34 } } as never);
  await fakeWger(page);
  await signIn(page);
  const menu = page.getByRole('button', { name: 'Abrir menú' });
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(59);
  await menu.click();
  await expect(page.getByRole('button', { name: 'Cerrar menú' })).toBeVisible();
});
