import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type ActionPerformed } from '@capacitor/local-notifications';
import type { Reminder } from '../lib/clinical';

/**
 * Medication reminders as phone notifications (Android app only). They are
 * set ahead on the phone, so they ring with the app closed; the app sets them
 * again each time it opens or the medication changes.
 */

const KEY = 'gt.medReminders';
const CHANNEL = 'medicacion';
const ACTIONS = 'medicacion-toma';
export const SNOOZE_MINUTES = 10;
/** Snoozed reminders get ids from here on, so a new sync leaves them alone. */
const SNOOZE_BASE = 1_000_000_000;

export interface ReminderExtra {
  medication: number;
  day: string;
  time: string;
}

export const remindersAvailable = () => Capacitor.isNativePlatform();

export function remindersOn(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

const listeners = new Set<() => void>();

export function subscribeReminders(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

function store(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: they just stay off.
  }
  listeners.forEach((l) => l());
}

let ready: Promise<void> | null = null;

/** The sound channel and the «Tomada» / «Posponer» buttons. */
function setUp(): Promise<void> {
  ready ??= Promise.all([
    LocalNotifications.createChannel({
      id: CHANNEL,
      name: 'Medicación',
      description: 'Avisos a la hora de cada toma',
      importance: 5,
      // Private: the lock screen does not show what you take.
      visibility: 0,
      vibration: true,
    }),
    LocalNotifications.registerActionTypes({
      types: [
        {
          id: ACTIONS,
          actions: [
            { id: 'taken', title: 'Tomada' },
            { id: 'snooze', title: `Posponer ${SNOOZE_MINUTES} min` },
          ],
        },
      ],
    }),
  ]).then(() => undefined);
  return ready;
}

export type Permission = 'granted' | 'denied';

/** Ask Android for notifications; turns the reminders on when allowed. */
export async function enableReminders(): Promise<Permission> {
  const p = await LocalNotifications.requestPermissions();
  if (p.display !== 'granted') return 'denied';
  await setUp();
  store(true);
  return 'granted';
}

export async function disableReminders(): Promise<void> {
  store(false);
  await cancel(true);
}

/** Whether Android lets them ring at the exact minute (Android 12+ asks apart). */
export async function exactAllowed(): Promise<boolean> {
  try {
    return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted';
  } catch {
    return true;
  }
}

export async function askExact(): Promise<boolean> {
  try {
    return (await LocalNotifications.changeExactNotificationSetting()).exact_alarm === 'granted';
  } catch {
    return true;
  }
}

/**
 * Every reminder off the phone: the scheduled ones and those already shown in
 * the notification shade, which still name the medicine and dose. All of this
 * app's notifications are reminders.
 */
async function cancelEverything() {
  await LocalNotifications.cancelAll();
  await LocalNotifications.removeAllDeliveredNotifications();
}

async function cancel(all: boolean) {
  if (all) return cancelEverything();
  const { notifications } = await LocalNotifications.getPending();
  const ids = notifications.filter((n) => all || n.id < SNOOZE_BASE).map((n) => ({ id: n.id }));
  if (ids.length) await LocalNotifications.cancel({ notifications: ids });
}

const doseText = (r: Reminder) => {
  const m = r.medication;
  return m.dose ? `${Number(m.dose).toLocaleString('es-ES')} ${m.unit}`.trim() : m.unit;
};

/** Replace the pending reminders with these. */
export async function syncReminders(list: Reminder[]): Promise<void> {
  if (!remindersAvailable() || !remindersOn()) return;
  await setUp();
  await cancel(false);
  if (!list.length) return;
  await LocalNotifications.schedule({
    notifications: list.map((r, i) => ({
      id: i + 1,
      title: `💊 ${r.medication.name}`,
      body: [`Toma de las ${r.time}`, doseText(r)].filter(Boolean).join(' · '),
      channelId: CHANNEL,
      actionTypeId: ACTIONS,
      schedule: { at: r.at, allowWhileIdle: true },
      extra: { medication: r.medication.id, day: r.day, time: r.time } satisfies ReminderExtra,
    })),
  });
}

/** Ring again in a few minutes. */
export async function snooze(n: ActionPerformed['notification'], now = new Date()): Promise<void> {
  await setUp();
  await LocalNotifications.schedule({
    notifications: [
      {
        id: SNOOZE_BASE + (Math.floor(now.getTime() / 1000) % SNOOZE_BASE),
        title: n.title,
        body: n.body,
        channelId: CHANNEL,
        actionTypeId: ACTIONS,
        schedule: { at: new Date(now.getTime() + SNOOZE_MINUTES * 60_000), allowWhileIdle: true },
        extra: n.extra as ReminderExtra,
      },
    ],
  });
}

/** Buttons and taps on a reminder; also those that opened the app. */
export function onReminderAction(handle: (action: string, extra: ReminderExtra, a: ActionPerformed) => void): () => void {
  if (!remindersAvailable()) return () => undefined;
  const sub = LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
    const extra = a.notification.extra as ReminderExtra | undefined;
    if (extra?.medication) handle(a.actionId, extra, a);
  });
  return () => void sub.then((s) => s.remove());
}

/** Signing out takes them off the phone: they name what someone takes. */
export function forgetReminders(): void {
  // Cancels even when the switch reads off: the pending ones must go.
  if (!remindersAvailable()) return;
  store(false);
  void cancel(true).catch(() => undefined);
}
