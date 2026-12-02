import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/**
 * Android's Back button. Listening to it turns off Capacitor's default
 * (go back in history, or leave the app), so that default is kept here and
 * open overlays (the side menu) get the press first: Back closes them.
 */
const closers: Array<() => void> = [];

/** While registered, Back calls `close` instead of going back. Returns the unregister. */
export function closeOnBack(close: () => void): () => void {
  closers.push(close);
  return () => {
    const i = closers.lastIndexOf(close);
    if (i >= 0) closers.splice(i, 1);
  };
}

/** What a Back press does; exported for tests. */
export function handleBack(canGoBack: boolean, exit: () => void): void {
  const close = closers[closers.length - 1];
  if (close) close();
  else if (canGoBack) window.history.back();
  else exit();
}

let listening = false;

/** Called once at start-up; does nothing in a browser. */
export function listenBackButton(): void {
  if (listening || !Capacitor.isNativePlatform()) return;
  listening = true;
  void App.addListener('backButton', ({ canGoBack }) => handleBack(canGoBack, () => void App.exitApp()));
}
