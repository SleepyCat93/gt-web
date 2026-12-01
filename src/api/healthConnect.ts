import { Capacitor } from '@capacitor/core';
import { Health, type HealthDataType } from '@capgo/capacitor-health';
import { activitySince, setActivity } from './activity';
import { addWeight, latestWeights } from './body';
import { listDailyChecks, saveDailyCheck } from './wellbeing';
import { addDays, dayString } from '../lib/date';
import { cardioByDay, planSync, sleepByDay, weightByDay, type SyncPlan } from '../lib/healthSync';

/**
 * Health Connect on Android: Samsung Health, Google Fit, watches and scales
 * write there, and the app reads steps, weight, sleep and workouts from it.
 * Read only: the app never writes to Health Connect.
 */

const READ: HealthDataType[] = ['steps', 'weight', 'sleep', 'workouts'];
const KEY = 'gt.healthConnect';
/** Days read back on each sync. */
export const SYNC_DAYS = 14;

export const healthConnectAvailable = () => Capacitor.getPlatform() === 'android';

interface Stored {
  on: boolean;
  last: string | null;
}

function read(): Stored {
  try {
    return { on: false, last: null, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Stored>) };
  } catch {
    return { on: false, last: null };
  }
}

function write(s: Stored) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Without storage it asks again next time.
  }
}

export const healthConnectState = read;

export type ConnectResult = 'ok' | 'missing' | 'denied';

/** Whether Health Connect is there, then ask Android to read the four types. */
export async function connectHealth(): Promise<ConnectResult> {
  const a = await Health.isAvailable();
  if (!a.available) return 'missing';
  const status = await Health.requestAuthorization({ read: READ });
  if (!status.readAuthorized.length) return 'denied';
  write({ ...read(), on: true });
  return 'ok';
}

export function disconnectHealth() {
  write({ on: false, last: null });
}

export const openHealthSettings = () => Health.openHealthConnectSettings();

export interface SyncSummary extends SyncPlan {
  at: string;
}

/** Read the last days from Health Connect and fill what the app lacks. */
export async function syncHealth(now = new Date()): Promise<SyncSummary> {
  const today = dayString(now);
  const from = addDays(today, -(SYNC_DAYS - 1));
  const startDate = new Date(`${from}T00:00`).toISOString();
  const endDate = now.toISOString();
  const safe = <T>(p: Promise<T>, empty: T) => p.catch(() => empty);

  const [steps, weight, sleep, workouts] = await Promise.all([
    safe(Health.queryAggregated({ dataType: 'steps', startDate, endDate, bucket: 'day', aggregation: 'sum' }), { samples: [] }),
    safe(Health.readSamples({ dataType: 'weight', startDate, endDate, limit: 200 }), { samples: [] }),
    safe(Health.readSamples({ dataType: 'sleep', startDate: new Date(`${addDays(from, -1)}T12:00`).toISOString(), endDate, limit: 200 }), { samples: [] }),
    safe(Health.queryWorkouts({ startDate, endDate, limit: 200 }), { workouts: [] }),
  ]);
  const stepDays = new Map<string, number>();
  for (const s of steps.samples) stepDays.set(dayString(new Date(s.startDate)), (stepDays.get(dayString(new Date(s.startDate))) ?? 0) + s.value);

  const [haveSteps, haveCardio, weights, checks] = await Promise.all([
    activitySince('steps', from),
    activitySince('cardio', from),
    latestWeights(60),
    listDailyChecks(from),
  ]);
  const plan = planSync(
    {
      steps: stepDays,
      weight: weightByDay(weight.samples),
      sleep: new Map([...sleepByDay(sleep.samples)].filter(([d]) => d >= from)),
      cardio: cardioByDay(workouts.workouts),
    },
    {
      steps: new Map(haveSteps.map((d) => [d.day, d.value])),
      cardio: new Map(haveCardio.map((d) => [d.day, d.value])),
      weightDays: new Set(weights.map((w) => dayString(new Date(w.date)))),
      sleep: new Map((checks ?? []).map((c) => [c.date, c.sleep_hours === null ? null : Number(c.sleep_hours)])),
    },
  );

  for (const s of plan.steps) await setActivity('steps', s.day, s.value, haveSteps.find((d) => d.day === s.day));
  for (const c of plan.cardio) await setActivity('cardio', c.day, c.value, haveCardio.find((d) => d.day === c.day));
  for (const w of plan.weight) await addWeight(w.day, w.value);
  if (checks)
    for (const s of plan.sleep)
      await saveDailyCheck(s.day, checks.find((c) => c.date === s.day), { sleep_hours: String(s.hours) });

  const at = now.toISOString();
  write({ ...read(), last: at });
  return { ...plan, at };
}
