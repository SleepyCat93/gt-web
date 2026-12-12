import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Opening the Android app with the fingerprint, the face or the screen lock
 * (android/.../AppLockPlugin.java). The session token already lives encrypted
 * in the Keystore; this asks the person before the app shows anything.
 */
interface AppLockPlugin {
  status(): Promise<{ available: boolean; biometric: boolean }>;
  unlock(options: { title: string; subtitle?: string }): Promise<void>;
}

let plugin: AppLockPlugin | null = null;
const native = (): AppLockPlugin => (plugin ??= registerPlugin<AppLockPlugin>('AppLock'));

/** Only in the Android app with this plugin (an older APK, the web and the iPhone have none). */
export function appLockSupported(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AppLock');
  } catch {
    return false;
  }
}

/** Whether the phone can ask: a fingerprint or face enrolled, or at least a screen lock. */
export async function appLockStatus(): Promise<{ available: boolean; biometric: boolean }> {
  if (!appLockSupported()) return { available: false, biometric: false };
  try {
    return await native().status();
  } catch {
    return { available: false, biometric: false };
  }
}

export type UnlockResult = 'ok' | 'cancelled' | 'lockout' | 'unavailable' | 'error';

export async function unlockApp(subtitle?: string): Promise<UnlockResult> {
  try {
    await native().unlock({ title: 'Desbloquear CatTrainer', subtitle });
    return 'ok';
  } catch (e) {
    const code = (e as { code?: string }).code;
    return code === 'cancelled' || code === 'lockout' || code === 'unavailable' ? code : 'error';
  }
}

const KEY = 'gt.appLock';
const OFFERED = 'gt.appLockOffered';

/** On for this account on this device (cleared at sign-out). */
export function appLockOn(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setAppLock(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
    localStorage.setItem(OFFERED, '1');
  } catch {
    // Private storage unavailable: the app just stays unlocked.
  }
}

export function appLockOffered(): boolean {
  try {
    return localStorage.getItem(OFFERED) === '1';
  } catch {
    return true;
  }
}

export function markAppLockOffered(): void {
  try {
    localStorage.setItem(OFFERED, '1');
  } catch {
    // Nothing to remember it in.
  }
}

/** Back after this long in the background, the app asks again. A rest between sets is shorter. */
export const LOCK_AFTER_MS = 5 * 60_000;
