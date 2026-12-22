/**
 * Everything a workout and the day's diet need, asked for ahead of time so
 * that they are on the device before there is no signal: the app may be opened
 * for the first time that day already inside the gym.
 *
 * The answers are kept by api() itself (offline.ts); this only asks, with the
 * same functions the screens use, plus the exercises' pictures (keptMedia.ts).
 */
import { getActingAs } from './acting';
import { hasSession } from './auth';
import { api, instantRange } from './client';
import { listAssigned } from './diets';
import { OfflineError } from './net';
import { copyTime, PACKED } from './offline';
import { ensureDiary, getIngredient, listSavedMeals } from './nutrition';
import { getClientGoal } from './profile';
import { currentRoutine, getExercise, getRoutineDays, listRoutines, pickedRoutine, recentSessions, type Exercise } from './training';
import { addDays, dayString } from '../lib/date';
import { keepMedia } from '../lib/keptMedia';

/** The whole pack is asked for again after this long. */
const EVERY_MS = 3 * 3_600_000;
/** Exercises and foods hardly change: an existing copy is good for a week. */
const LASTING_MS = 7 * 86_400_000;
/** First try after opening: the screen being opened goes first. */
const FIRST_MS = 4_000;
const RETRY_MS = 60_000;

const missing = (path: string) => Date.now() - (copyTime(null, path) ?? 0) > LASTING_MS;

/** A few at a time, so the screen in use is not left waiting behind them. */
async function each<T>(items: T[], run: (item: T) => Promise<unknown>): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) await part(() => run(next as T));
  };
  await Promise.all([worker(), worker(), worker()]);
}

/** One part failing (a deleted exercise) does not stop the rest; no connection does. */
async function part<T>(run: () => Promise<T>): Promise<T | undefined> {
  if (getActingAs() || !hasSession()) throw new OfflineError();
  try {
    return await run();
  } catch (e) {
    if (e instanceof OfflineError) throw e;
    return undefined;
  }
}

/** Ask for all of it. Throws OfflineError when the connection does not last. */
export async function packForOffline(): Promise<void> {
  const today = dayString();
  const routine = await part(async () => currentRoutine(await listRoutines(), today, pickedRoutine(null)));
  if (routine) {
    const days = (await part(() => getRoutineDays(routine.id))) ?? [];
    await part(() => recentSessions(routine.id));
    const ids = [...new Set(days.flatMap((d) => d.slots.flatMap((s) => s.sets.map((x) => x.exercise))))];
    await each(ids.filter((id) => missing(`/api/v2/exerciseinfo/${id}/`)), getExercise);
    const exercises: Exercise[] = [];
    await each(ids, async (id) => exercises.push(await getExercise(id)));
    // «Anterior» and the records, whatever routine the sets were done in.
    await part(() => api('/api/v2/workoutlog/?ordering=-date&limit=500'));
    await keepMedia(exercises.flatMap((e) => (e.images ?? []).slice(0, 2)));
  }

  await part(getClientGoal);
  const diary = await part(ensureDiary);
  const logs = diary
    ? await part(() =>
        api<{ results: { ingredient: number }[] }>(`/api/v2/nutritiondiary/?${instantRange(addDays(today, -7), addDays(today, 1))}&limit=1000`),
      )
    : undefined;
  const diets = (await part(() => listAssigned())) ?? [];
  const meals = (await part(listSavedMeals)) ?? [];
  const foods = new Set([
    ...(logs?.results ?? []).map((l) => l.ingredient),
    ...diets.filter((d) => (d.end ?? '') >= today).flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.ingredient))),
    ...meals.flatMap((m) => m.items.map((i) => i.ingredient)),
  ]);
  await each([...foods].filter((id) => missing(`/api/v2/ingredientinfo/${id}/`)), getIngredient);
}

/** Pack soon after opening, when the connection returns, and again every few hours. */
export function startOfflinePack(): () => void {
  let busy = false;
  const run = async () => {
    // A trainer working as a client: the pack is only ever the account's own.
    if (busy || !navigator.onLine || !hasSession() || getActingAs()) return;
    if (Date.now() - Number(localStorage.getItem(PACKED) ?? 0) < EVERY_MS) return;
    busy = true;
    try {
      await packForOffline();
      if (hasSession()) localStorage.setItem(PACKED, String(Date.now()));
    } catch {
      // No connection, or storage blocked: the next try goes on from what is already kept.
    } finally {
      busy = false;
    }
  };
  const go = () => void run();
  const first = window.setTimeout(go, FIRST_MS);
  const timer = window.setInterval(go, RETRY_MS);
  window.addEventListener('online', go);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(timer);
    window.removeEventListener('online', go);
  };
}
