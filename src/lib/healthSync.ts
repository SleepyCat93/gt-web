import { dayString } from './date';

/** What Health Connect gave, already per local day. */
export interface HealthDays {
  steps: Map<string, number>;
  /** Kilograms, the last reading of each day. */
  weight: Map<string, number>;
  /** Hours asleep, counted on the day the person woke up. */
  sleep: Map<string, number>;
  /** Minutes of cardio workouts. */
  cardio: Map<string, number>;
}

/** What the app already has for those days. */
export interface AppDays {
  steps: Map<string, number>;
  weightDays: Set<string>;
  sleep: Map<string, number | null>;
  cardio: Map<string, number>;
}

export interface SyncPlan {
  steps: { day: string; value: number }[];
  weight: { day: string; value: number }[];
  sleep: { day: string; hours: number }[];
  cardio: { day: string; value: number }[];
}

/**
 * What to write: steps and cardio only when the phone counted more than the
 * app has (a typed value that is higher stays); weight and sleep only on days
 * that have none yet, so nothing typed by hand is overwritten.
 */
export function planSync(health: HealthDays, app: AppDays): SyncPlan {
  const more = (from: Map<string, number>, have: Map<string, number>) =>
    [...from.entries()].filter(([day, v]) => Math.round(v) > (have.get(day) ?? 0)).map(([day, v]) => ({ day, value: Math.round(v) }));
  return {
    steps: more(health.steps, app.steps),
    cardio: more(health.cardio, app.cardio),
    weight: [...health.weight.entries()].filter(([day]) => !app.weightDays.has(day)).map(([day, v]) => ({ day, value: Math.round(v * 10) / 10 })),
    sleep: [...health.sleep.entries()]
      // `== null`, not falsy: a typed 0 h is a record too and must not be replaced.
      .filter(([day, h]) => h > 0 && app.sleep.get(day) == null)
      .map(([day, h]) => ({ day, hours: Math.round(h * 4) / 4 })),
  };
}

/** Workouts that count as cardio (strength, yoga and the like do not). */
const CARDIO = new Set([
  'running',
  'runningTreadmill',
  'walking',
  'hiking',
  'cycling',
  'bikingStationary',
  'handCycling',
  'elliptical',
  'rowing',
  'rowingMachine',
  'swimming',
  'swimmingPool',
  'swimmingOpenWater',
  'stairClimbing',
  'stairClimbingMachine',
  'stairs',
  'stepTraining',
  'highIntensityIntervalTraining',
  'mixedCardio',
  'jumpRope',
  'dance',
  'dancing',
  'cardioDance',
  'socialDance',
  'boxing',
  'kickboxing',
  'crossCountrySkiing',
  'skating',
  'iceSkating',
  'bootCamp',
]);
export const isCardioWorkout = (type: string) => CARDIO.has(type);

const add = (m: Map<string, number>, day: string, v: number) => m.set(day, (m.get(day) ?? 0) + v);
const localDay = (iso: string) => dayString(new Date(iso));

/** Minutes of cardio per day from the workouts. */
export function cardioByDay(workouts: { workoutType: string; startDate: string; endDate: string }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of workouts)
    if (isCardioWorkout(w.workoutType)) add(out, localDay(w.startDate), (new Date(w.endDate).getTime() - new Date(w.startDate).getTime()) / 60_000);
  return out;
}

/** Hours asleep per wake-up day; awake and in-bed time does not count. */
export function sleepByDay(samples: { startDate: string; endDate: string; value: number; sleepState?: string; stages?: { stage: string; durationMinutes: number }[] }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of samples) {
    const day = localDay(s.endDate);
    const minutes = s.stages?.length
      ? s.stages.filter((x) => x.stage !== 'awake' && x.stage !== 'inBed').reduce((a, x) => a + x.durationMinutes, 0)
      : s.sleepState === 'awake' || s.sleepState === 'inBed'
        ? 0
        : (new Date(s.endDate).getTime() - new Date(s.startDate).getTime()) / 60_000;
    add(out, day, minutes / 60);
  }
  return out;
}

/** The last weight of each day. */
export function weightByDay(samples: { startDate: string; value: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of [...samples].sort((a, b) => a.startDate.localeCompare(b.startDate))) out.set(localDay(s.startDate), s.value);
  return out;
}
