import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { api } from './client';
import { enableWebPush, webPushState } from './webPush';
import type { RestSound } from '../lib/restSound';

/**
 * The end of the rest between sets with the screen locked.
 *
 * - Android app: a local notification set for that moment. Its channel plays
 *   the chosen sound (Android lowers music for it) and vibrates, also locked.
 * - Browser / installed web app: when this device has Web Push on (Ajustes),
 *   wger sends one push at that moment; the service worker shows it with a
 *   buzz if the page is not on screen. iPhone needs the app added to the Home
 *   Screen for that, and vibrates as its notification settings say.
 *
 * Returns who rings: 'native' (the page stays quiet, the notification rings),
 * 'push' (the page rings while on screen, the push when it is not) or 'none'.
 */
export type RestAlarm = 'native' | 'push' | 'none';

/** Far above the medication reminders' ids, so their sync never touches it. */
const REST_ID = 2_000_000_000;
const channelOf = (sound: RestSound) => `descanso-${sound}`;
const created = new Set<string>();

async function nativeAllowed(): Promise<boolean> {
  const p = await LocalNotifications.checkPermissions();
  if (p.display === 'granted') return true;
  if (p.display === 'denied') return false;
  // First time: Android asks (this runs right after the «Serie hecha» tap).
  return (await LocalNotifications.requestPermissions()).display === 'granted';
}

async function channel(sound: RestSound): Promise<string> {
  const id = channelOf(sound);
  if (!created.has(id)) {
    // A channel's sound cannot change once made, so one channel per sound.
    await LocalNotifications.createChannel({
      id,
      name: 'Fin del descanso',
      description: 'Suena y vibra cuando acaba el descanso entre series',
      importance: 5,
      visibility: 1,
      vibration: true,
      sound: `descanso_${sound === 'vibracion' ? 'silencio' : sound}.wav`,
    });
    created.add(id);
  }
  return id;
}

export async function scheduleRestEnd(seconds: number, sound: RestSound): Promise<RestAlarm> {
  if (seconds <= 0) return 'none';
  try {
    if (Capacitor.isNativePlatform()) {
      if (!(await nativeAllowed())) return 'none';
      await LocalNotifications.cancel({ notifications: [{ id: REST_ID }] });
      await LocalNotifications.schedule({
        notifications: [
          {
            id: REST_ID,
            title: 'Descanso terminado',
            body: 'Toca la siguiente serie.',
            channelId: await channel(sound),
            schedule: { at: new Date(Date.now() + seconds * 1000), allowWhileIdle: true },
            extra: { rest: true },
          },
        ],
      });
      return 'native';
    }
    if ((await webPushState()) !== 'on') return 'none';
    const r = await api<{ scheduled: boolean }>('/api/v2/rest-timer/', {
      method: 'POST',
      body: JSON.stringify({ seconds: Math.round(seconds) }),
    });
    return r.scheduled ? 'push' : 'none';
  } catch {
    // Older server, no network, trainer acting as a client…: the page still rings.
    return 'none';
  }
}

export async function cancelRestEnd(alarm: RestAlarm): Promise<void> {
  try {
    if (alarm === 'native') {
      await LocalNotifications.cancel({ notifications: [{ id: REST_ID }] });
    } else if (alarm === 'push') {
      await api<void>('/api/v2/rest-timer/', { method: 'DELETE' });
    }
  } catch {
    // Nothing to cancel, or offline: at worst it buzzes once.
  }
}

/** Whether this device can be alerted with the screen locked, and whether it is. */
export type LockedAlerts = 'on' | 'off' | 'denied' | 'install' | 'unsupported';

export async function lockedAlertsState(): Promise<LockedAlerts> {
  try {
    if (Capacitor.isNativePlatform()) {
      const p = await LocalNotifications.checkPermissions();
      return p.display === 'granted' ? 'on' : p.display === 'denied' ? 'denied' : 'off';
    }
    return await webPushState();
  } catch {
    return 'unsupported';
  }
}

/** Ask for notifications (must follow a tap): the phone's in the app, Web Push in the browser. */
export async function enableLockedAlerts(): Promise<LockedAlerts> {
  if (Capacitor.isNativePlatform()) {
    const p = await LocalNotifications.requestPermissions();
    return p.display === 'granted' ? 'on' : 'denied';
  }
  return enableWebPush();
}

const ASKED = 'gt.lockedAlertsAsked';

/** The workout asks once; after «Ahora no» only Ajustes offers it. */
export function lockedAlertsAsked(): boolean {
  try {
    return localStorage.getItem(ASKED) === '1';
  } catch {
    return true;
  }
}

export function markLockedAlertsAsked(): void {
  try {
    localStorage.setItem(ASKED, '1');
  } catch {
    // Asked again next time; harmless.
  }
}
