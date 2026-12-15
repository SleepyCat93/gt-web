import { api, type Page } from './client';
import type { Meal, MealItem } from './nutrition';
import { storeKey } from '../lib/dietMatch';

/**
 * What a trainer taught the importer: "aove" is this food, one "lata" of
 * "atún al natural" weighs this much. Kept in a third hidden plan of the
 * trainer's own account, like saved meals: each meal there is one learned
 * name (see storeKey) and its single item is the food. The item's order says
 * whether its amount is grams per piece (2) or not used (1).
 */
export const LEARNED_PLAN_NAME = 'Equivalencias GT';

export interface Learned {
  ingredientId: number;
  /** Grams of one piece or serving ("1 plátano", "1 lata"), when it was taught. */
  gramsPerUnit: number | null;
  mealId: string;
}

interface Plan {
  id: string;
  description: string;
}

async function learnedPlan(create: boolean): Promise<string | null> {
  const plans = await api<Page<Plan>>('/api/v2/nutritionplan/?limit=200', {}, true);
  const found = plans.results.find((p) => p.description === LEARNED_PLAN_NAME);
  if (found || !create) return found?.id ?? null;
  const plan = await api<Plan>(
    '/api/v2/nutritionplan/',
    { method: 'POST', body: JSON.stringify({ description: LEARNED_PLAN_NAME, only_logging: false }) },
    true,
  );
  return plan.id;
}

/** Everything learned so far, by storeKey. */
export async function loadLearned(): Promise<Map<string, Learned>> {
  const out = new Map<string, Learned>();
  const planId = await learnedPlan(false);
  if (!planId) return out;
  const meals = await api<Page<Meal>>(`/api/v2/meal/?plan=${planId}&limit=1000`, {}, true);
  // wger filters meal items by meal only: one request per learned name, ten at a time.
  for (let i = 0; i < meals.results.length; i += 10) {
    const batch = meals.results.slice(i, i + 10);
    const items = await Promise.all(
      batch.map((m) => api<Page<MealItem>>(`/api/v2/mealitem/?meal=${m.id}&limit=1`, {}, true)),
    );
    batch.forEach((m, j) => {
      const item = items[j].results[0];
      if (item)
        out.set(m.name, {
          ingredientId: item.ingredient,
          gramsPerUnit: item.order === 2 ? Number(item.amount) : null,
          mealId: m.id,
        });
    });
  }
  return out;
}

export interface Lesson {
  /** aliasKey() of the food as written. */
  key: string;
  ingredientId: number;
  gramsPerUnit: number | null;
}

/** Remember the trainer's choices; only new or changed ones are written. */
export async function learn(lessons: Lesson[], known: Map<string, Learned>): Promise<void> {
  const todo = new Map<string, Lesson>();
  for (const l of lessons) {
    const name = storeKey(l.key);
    const old = known.get(name);
    const prev = todo.get(name);
    const grams = l.gramsPerUnit ?? prev?.gramsPerUnit ?? old?.gramsPerUnit ?? null;
    if (old && old.ingredientId === l.ingredientId && old.gramsPerUnit === grams) continue;
    todo.set(name, { ...l, gramsPerUnit: grams });
  }
  if (!todo.size) return;
  const planId = (await learnedPlan(true))!;
  for (const [name, l] of todo) {
    const old = known.get(name);
    if (old) await api<void>(`/api/v2/meal/${old.mealId}/`, { method: 'DELETE' }, true);
    const meal = await api<Meal>(
      '/api/v2/meal/',
      { method: 'POST', body: JSON.stringify({ plan: planId, name, time: '00:00' }) },
      true,
    );
    await api<MealItem>(
      '/api/v2/mealitem/',
      {
        method: 'POST',
        body: JSON.stringify({
          meal: meal.id,
          ingredient: l.ingredientId,
          amount: l.gramsPerUnit ?? 100,
          weight_unit: null,
          order: l.gramsPerUnit ? 2 : 1,
        }),
      },
      true,
    );
    known.set(name, { ingredientId: l.ingredientId, gramsPerUnit: l.gramsPerUnit, mealId: meal.id });
  }
}

export interface ImportedDiet {
  name: string;
  meals: { name: string; time: string; foods: { ingredientId: number; grams: number }[] }[];
}

/** Create a library diet with its meals and foods; returns its id. */
export async function saveImportedDiet(diet: ImportedDiet): Promise<string> {
  const plan = await api<Plan>(
    '/api/v2/nutritionplan/',
    { method: 'POST', body: JSON.stringify({ description: diet.name.trim(), only_logging: false }) },
    true,
  );
  try {
    for (const m of diet.meals) {
      if (!m.foods.length) continue;
      const meal = await api<Meal>(
        '/api/v2/meal/',
        { method: 'POST', body: JSON.stringify({ plan: plan.id, name: m.name.trim().slice(0, 25), time: m.time }) },
        true,
      );
      for (const [i, f] of m.foods.entries())
        await api<MealItem>(
          '/api/v2/mealitem/',
          {
            method: 'POST',
            body: JSON.stringify({ meal: meal.id, ingredient: f.ingredientId, amount: Math.round(f.grams * 10) / 10, weight_unit: null, order: i + 1 }),
          },
          true,
        );
    }
  } catch (e) {
    // Half a diet is worse than none: the retry creates it again whole, so
    // take this one away (its meals and foods go with it). If that fails too,
    // the trainer can still delete it from the library.
    await api<void>(`/api/v2/nutritionplan/${plan.id}/`, { method: 'DELETE' }, true).catch(() => undefined);
    throw e;
  }
  return plan.id;
}
