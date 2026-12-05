import { Capacitor } from '@capacitor/core';

/**
 * The web version can be installed on a phone or a computer (a PWA). Inside
 * the Android app none of this applies: the app is already installed.
 */

const DISMISSED = 'gt.installHintDismissed';

type NavigatorWithStandalone = Navigator & { standalone?: boolean };

/** Running from the Home Screen or as an installed desktop app. */
export function isStandalone(): boolean {
  if ((navigator as NavigatorWithStandalone).standalone === true) return true;
  return typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
}

/** An iPhone or iPad (iPadOS reports itself as a Mac with a touch screen). */
export function isIos(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints ?? 0): boolean {
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && touchPoints > 1;
}

/** An iPhone/iPad in the browser, CatTrainer not yet on its Home Screen. */
export function canInstallOnIos(): boolean {
  return !Capacitor.isNativePlatform() && !isStandalone() && isIos();
}

/** Show «Add to Home Screen» help: iPhone/iPad in the browser, not yet installed, not dismissed. */
export function shouldShowInstallHint(): boolean {
  return canInstallOnIos() && localStorage.getItem(DISMISSED) !== '1';
}

export function dismissInstallHint() {
  localStorage.setItem(DISMISSED, '1');
}

/**
 * The service worker keeps the app's own files (never API answers) so the
 * installed app opens fast and shows its offline screen without a network.
 * Only in production builds of the web, never inside the Android app.
 */
export function registerServiceWorker(isProd = import.meta.env.PROD) {
  if (!isProd || Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  });
}
