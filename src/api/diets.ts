import { api, type Page } from './client';
import {
  DIARY_PLAN_NAME,
  SAVED_PLAN_NAME,
  addLogItem,
  deleteLogItem,
  type LogItem,
  type Meal,
  type MealItem,
} from './nutrition';

/**
 * Diets are wger nutrition plans with meals and foods.
 *
 * - A trainer's library diet is one of the trainer's own plans with no end
 *   date. Plans are private in wger, so the library is too.
 * - An assigned diet is a copy in the client's account with the start and end
 *   dates the trainer chose. Editing the library later does not change it.
 * - Ticking a meal logs its foods in the diet plan on that day, so the diary
 *   counts them and knows the meal is done.
 */

interface PlanRow {
  id: string;
  description: string;
  only_logging: boolean;
  start: string | null;
  end: string | null;
}

export interface DietMeal extends Meal {
  items: MealItem[];
}

export interface Diet {
  id: string;
  name: string;
  start: string | null;
  end: string | null;
  meals: DietMeal[];
}

const HIDDEN = [DIARY_PLAN_NAME, SAVED_PLAN_NAME];

/** Who a request is for: undefined = whoever the app is working as, a number = that client. */
type For = number | undefined;

const withFor = (who: For, init: RequestInit = {}): RequestInit =>
  who === undefined ? init : { ...init, headers: { ...(init.headers as Record<string, string>), 'X-Act-As-User': String(who) } };

async function dietPlans(who?: For): Promise<PlanRow[]> {
  const page = await api<Page<PlanRow>>('/api/v2/nutritionplan/?limit=200', withFor(who));
  return page.results.filter((p) => !p.only_logging && !HIDDEN.includes(p.description));
}

async function loadMeals(planId: string, who?: For): Promise<DietMeal[]> {
  const meals = await api<Page<Meal>>(`/api/v2/meal/?plan=${planId}&limit=100`, withFor(who));
  const out: DietMeal[] = [];
  for (const m of meals.results) {
    const items = await api<Page<MealItem>>(`/api/v2/mealitem/?meal=${m.id}&limit=100`, withFor(who));
    out.push({ ...m, items: items.results.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) });
  }
  return out.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99') || a.name.localeCompare(b.name, 'es'));
}

const toDiet = async (p: PlanRow, who?: For): Promise<Diet> => ({
  id: p.id,
  name: p.description || 'Dieta',
  start: p.start,
  end: p.end,
  meals: await loadMeals(p.id, who),
});

// ---- Library (the trainer's own account) ------------------------------------

export async function listLibrary(): Promise<Diet[]> {
  const plans = (await dietPlans()).filter((p) => !p.end);
  const diets = await Promise.all(plans.map((p) => toDiet(p)));
  return diets.sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export async function getDiet(id: string): Promise<Diet> {
  const p = await api<PlanRow>(`/api/v2/nutritionplan/${id}/`);
  return toDiet(p);
}

export function createDiet(name: string): Promise<PlanRow> {
  return api<PlanRow>('/api/v2/nutritionplan/', {
    method: 'POST',
    body: JSON.stringify({ description: name.trim(), only_logging: false }),
  });
}

export function renameDiet(id: string, name: string): Promise<PlanRow> {
  return api<PlanRow>(`/api/v2/nutritionplan/${id}/`, { method: 'PATCH', body: JSON.stringify({ description: name.trim() }) });
}

export function deleteDiet(id: string): Promise<void> {
  return api<void>(`/api/v2/nutritionplan/${id}/`, { method: 'DELETE' });
}

export function addDietMeal(planId: string, name: string, time: string): Promise<Meal> {
  return api<Meal>('/api/v2/meal/', { method: 'POST', body: JSON.stringify({ plan: planId, name: name.trim(), time }) });
}

export function deleteDietMeal(id: string): Promise<void> {
  return api<void>(`/api/v2/meal/${id}/`, { method: 'DELETE' });
}

export function addDietFood(mealId: string, food: { ingredientId: number; amount: number; weightUnitId: number | null }, order: number): Promise<MealItem> {
  return api<MealItem>('/api/v2/mealitem/', {
    method: 'POST',
    body: JSON.stringify({ meal: mealId, ingredient: food.ingredientId, amount: food.amount, weight_unit: food.weightUnitId, order }),
  });
}

export function deleteDietFood(id: string | number): Promise<void> {
  return api<void>(`/api/v2/mealitem/${id}/`, { method: 'DELETE' });
}

/** Copy a library diet into a client's account for the given days. */
export async function assignDiet(diet: Diet, clientId: number, start: string, end: string): Promise<void> {
  const who = clientId;
  const plan = await api<PlanRow>(
    '/api/v2/nutritionplan/',
    withFor(who, { method: 'POST', body: JSON.stringify({ description: diet.name, only_logging: false, start, end }) }),
  );
  for (const meal of diet.meals) {
    const copy = await api<Meal>(
      '/api/v2/meal/',
      withFor(who, { method: 'POST', body: JSON.stringify({ plan: plan.id, name: meal.name, time: meal.time }) }),
    );
    for (const [i, item] of meal.items.entries()) {
      await api(
        '/api/v2/mealitem/',
        withFor(who, {
          method: 'POST',
          body: JSON.stringify({ meal: copy.id, ingredient: item.ingredient, amount: Number(item.amount), weight_unit: item.weight_unit, order: i + 1 }),
        }),
      );
    }
  }
}

// ---- Assigned diets (the account the app is working as) ---------------------

export async function listAssigned(): Promise<Diet[]> {
  const plans = (await dietPlans()).filter((p) => !!p.end);
  const diets = await Promise.all(plans.map((p) => toDiet(p)));
  return diets.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
}

export const activeOn = (diets: Diet[], day: string) =>
  diets.filter((d) => (d.start ?? '') <= day && day <= (d.end ?? ''));

/** What was ticked from these diets on a day. */
export async function dietLogs(diets: Diet[], day: string): Promise<LogItem[]> {
  const pages = await Promise.all(
    diets.map((d) => api<Page<LogItem>>(`/api/v2/nutritiondiary/?plan=${d.id}&datetime__date=${day}&limit=200`)),
  );
  return pages.flatMap((p) => p.results);
}

/** Tick a diet meal: log each of its foods on that day at the meal's time. */
export async function tickMeal(diet: Diet, meal: DietMeal, day: string): Promise<void> {
  for (const item of meal.items)
    await addLogItem({
      planId: diet.id,
      mealId: meal.id,
      mealTime: meal.time,
      ingredientId: item.ingredient,
      amount: Number(item.amount),
      weightUnitId: item.weight_unit,
      day,
    });
}

export async function untickMeal(logs: LogItem[]): Promise<void> {
  for (const l of logs) await deleteLogItem(l.id);
}
