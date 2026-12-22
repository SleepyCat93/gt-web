import { api, apiAll, apiFresh, dayInstantRange, instantRange, type Page } from './client';
import { dayString, logInstant } from '../lib/date';
import { spanishLanguageId } from './language';

export interface WeightUnit {
  id: number;
  name: string;
  gram: number;
}

export interface Ingredient {
  id: number;
  name: string;
  brand: string | null;
  code: string | null;
  /** All nutrients are per 100 g. */
  energy: number;
  protein: string | number;
  carbohydrates: string | number;
  fat: string | number;
  carbohydrates_sugar?: string | number | null;
  fat_saturated?: string | number | null;
  fiber?: string | number | null;
  sodium?: string | number | null;
  weight_units?: WeightUnit[];
  source_name?: string | null;
  license_author?: string | null;
  /** Picture of the product, when it has one (Open Food Facts, mostly). */
  thumbnails?: { small: string; medium: string } | null;
  image?: { image: string } | null;
}

/** wger 2.8 uses UUID strings for plan, meal and log ids. */
export interface Meal {
  id: string;
  plan: string;
  name: string;
  /** "HH:MM" or "HH:MM:SS"; null on meals created elsewhere. */
  time: string | null;
}

export interface LogItem {
  id: string;
  plan: string;
  meal: string | null;
  ingredient: number;
  weight_unit: number | null;
  datetime: string;
  amount: string | number;
}

interface Plan {
  id: string;
  description: string;
  only_logging: boolean;
  goal_energy?: number | null;
  goal_protein?: number | null;
  goal_carbohydrates?: number | null;
  goal_fat?: number | null;
}

/** Daily targets set on the diary plan (by the coach); null when not set. */
export interface Goals {
  energy: number | null;
  protein: number | null;
  carbohydrates: number | null;
  fat: number | null;
}

/** The hidden plan the client never sees: wger needs one to log food. */
export const DIARY_PLAN_NAME = 'Diario GT';
export const MEAL_NAMES = ['Desayuno', 'Comida', 'Merienda', 'Cena'] as const;
/** Default time of each meal; wger orders and dates log entries by it. */
export const MEAL_TIMES: Record<(typeof MEAL_NAMES)[number], string> = {
  Desayuno: '08:00',
  Comida: '14:00',
  Merienda: '18:00',
  Cena: '21:00',
};

export interface Diary {
  planId: string;
  meals: Meal[];
  goals: Goals;
}

/** Find or create the diary plan and its four meals. */
export async function ensureDiary(): Promise<Diary> {
  const plans = await api<Page<Plan>>('/api/v2/nutritionplan/?limit=100');
  const isDiary = (p: Plan) => p.description === DIARY_PLAN_NAME;
  // Created only when the server itself says it is missing: the list may come
  // from a copy older than the plan, and a second diary would split the days.
  let plan = plans.results.find(isDiary) ?? (await apiFresh<Page<Plan>>('/api/v2/nutritionplan/?limit=100')).results.find(isDiary);
  if (!plan) {
    plan = await api<Plan>('/api/v2/nutritionplan/', {
      method: 'POST',
      body: JSON.stringify({ description: DIARY_PLAN_NAME, only_logging: true }),
    });
  }
  const mealsPath = `/api/v2/meal/?plan=${plan.id}&limit=100`;
  let existing = await api<Page<Meal>>(mealsPath);
  if (MEAL_NAMES.some((name) => !existing.results.some((m) => m.name === name))) existing = await apiFresh<Page<Meal>>(mealsPath);
  const meals: Meal[] = [];
  for (const name of MEAL_NAMES) {
    const found = existing.results.find((m) => m.name === name);
    meals.push(
      found ??
        (await api<Meal>('/api/v2/meal/', {
          method: 'POST',
          body: JSON.stringify({ plan: plan.id, name, time: MEAL_TIMES[name] }),
        })),
    );
  }
  // The four GT meals in their fixed order (wger's meal API has no order field).
  return {
    planId: plan.id,
    meals,
    goals: {
      energy: plan.goal_energy ?? null,
      protein: plan.goal_protein ?? null,
      carbohydrates: plan.goal_carbohydrates ?? null,
      fat: plan.goal_fat ?? null,
    },
  };
}

export async function getDayLog(planId: string, day: string): Promise<LogItem[]> {
  const page = await api<Page<LogItem>>(
    `/api/v2/nutritiondiary/?plan=${planId}&${dayInstantRange(day)}&limit=200`,
  );
  return page.results;
}

/** Log entries from `from` (inclusive) to `to` (exclusive), as YYYY-MM-DD days. */
export async function getRangeLog(planId: string, from: string, to: string): Promise<LogItem[]> {
  const rows = await apiAll<LogItem>(`/api/v2/nutritiondiary/?plan=${planId}&${instantRange(from, to)}&limit=1000`);
  return rows.filter((r) => {
    const day = dayString(new Date(r.datetime));
    return day >= from && day < to;
  });
}

export function getIngredient(id: number): Promise<Ingredient> {
  return api<Ingredient>(`/api/v2/ingredientinfo/${id}/`);
}

export async function searchIngredients(term: string): Promise<Ingredient[]> {
  const q = encodeURIComponent(term.trim());
  const page = await api<Page<Ingredient>>(
    `/api/v2/ingredientinfo/?name__search=${q}&language__code=es&limit=25`,
  );
  return page.results;
}

/** Barcode lookup: wger checks its own copy of Open Food Facts first. */
export async function findByBarcode(code: string): Promise<Ingredient | null> {
  const page = await api<Page<Ingredient>>(
    `/api/v2/ingredientinfo/?code=${encodeURIComponent(code.trim())}`,
  );
  return page.results[0] ?? null;
}

/** A food typed in by the user; nutrients per 100 g, as in wger. */
export interface NewIngredient {
  name: string;
  brand?: string;
  code?: string;
  energy: number;
  protein: number;
  carbohydrates: number;
  carbohydrates_sugar?: number;
  fat: number;
  fat_saturated?: number;
  fiber?: number;
  sodium?: number;
}

/**
 * Add a food to wger. Needs ALLOW_USER_INGREDIENTS on the server (405 otherwise).
 * Foods are shared with everyone on the server and cannot be edited afterwards.
 */
export async function createIngredient(input: NewIngredient): Promise<Ingredient> {
  const language = await spanishLanguageId();
  const body: Record<string, unknown> = { ...input, ...(language ? { language } : {}) };
  for (const k of Object.keys(body)) if (body[k] === undefined || body[k] === '') delete body[k];
  return api<Ingredient>('/api/v2/ingredient/', { method: 'POST', body: JSON.stringify(body) });
}

export function addLogItem(input: {
  planId: string;
  mealId: string;
  mealTime: string | null;
  ingredientId: number;
  amount: number;
  weightUnitId: number | null;
  day: string;
  /** Exact instant to keep (undo); otherwise derived from the day and meal. */
  at?: string;
}): Promise<LogItem> {
  return api<LogItem>('/api/v2/nutritiondiary/', {
    method: 'POST',
    body: JSON.stringify({
      plan: input.planId,
      meal: input.mealId,
      ingredient: input.ingredientId,
      amount: input.amount,
      weight_unit: input.weightUnitId,
      datetime: input.at ?? logInstant(input.day, input.mealTime),
    }),
  });
}

export function deleteLogItem(id: string): Promise<void> {
  return api<void>(`/api/v2/nutritiondiary/${id}/`, { method: 'DELETE' });
}

// ---- Saved meals -----------------------------------------------------------
// Stored in a second hidden plan: each wger meal there is one saved meal and
// its meal items are the foods. Logging a saved meal logs each food.

export const SAVED_PLAN_NAME = 'Comidas guardadas GT';

export interface MealItem {
  id: string | number;
  meal: string;
  ingredient: number;
  weight_unit: number | null;
  amount: string | number;
  order?: number;
}

export interface SavedMeal {
  id: string;
  name: string;
  items: MealItem[];
}

export interface FoodPortion {
  ingredientId: number;
  amount: number;
  weightUnitId: number | null;
}

async function ensureSavedPlan(): Promise<string> {
  const plans = await api<Page<Plan>>('/api/v2/nutritionplan/?limit=100');
  const isSaved = (p: Plan) => p.description === SAVED_PLAN_NAME;
  const found = plans.results.find(isSaved) ?? (await apiFresh<Page<Plan>>('/api/v2/nutritionplan/?limit=100')).results.find(isSaved);
  if (found) return found.id;
  const plan = await api<Plan>('/api/v2/nutritionplan/', {
    method: 'POST',
    body: JSON.stringify({ description: SAVED_PLAN_NAME, only_logging: false }),
  });
  return plan.id;
}

export async function listSavedMeals(): Promise<SavedMeal[]> {
  const planId = await ensureSavedPlan();
  const meals = await api<Page<Meal>>(`/api/v2/meal/?plan=${planId}&limit=200`);
  const out: SavedMeal[] = [];
  for (const meal of meals.results) {
    const items = await api<Page<MealItem>>(`/api/v2/mealitem/?meal=${meal.id}&limit=100`);
    out.push({ id: meal.id, name: meal.name, items: items.results });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export async function createSavedMeal(name: string, foods: FoodPortion[]): Promise<SavedMeal> {
  const planId = await ensureSavedPlan();
  const meal = await api<Meal>('/api/v2/meal/', {
    method: 'POST',
    body: JSON.stringify({ plan: planId, name: name.trim() }),
  });
  const items: MealItem[] = [];
  for (const [i, f] of foods.entries()) {
    items.push(
      await api<MealItem>('/api/v2/mealitem/', {
        method: 'POST',
        body: JSON.stringify({
          meal: meal.id,
          ingredient: f.ingredientId,
          amount: f.amount,
          weight_unit: f.weightUnitId,
          order: i + 1,
        }),
      }),
    );
  }
  return { id: meal.id, name: meal.name, items };
}

export function deleteSavedMeal(id: string): Promise<void> {
  return api<void>(`/api/v2/meal/${id}/`, { method: 'DELETE' });
}

/** Log every food of a saved meal into a diary meal. */
export async function logSavedMeal(
  saved: SavedMeal,
  target: { planId: string; mealId: string; mealTime: string | null; day: string },
): Promise<void> {
  for (const item of saved.items) {
    await addLogItem({
      ...target,
      ingredientId: item.ingredient,
      amount: Number(item.amount),
      weightUnitId: item.weight_unit,
    });
  }
}

/** Set the daily targets on the diary plan; null clears one. */
export function updateGoals(planId: string, goals: Goals): Promise<unknown> {
  return api(`/api/v2/nutritionplan/${planId}/`, {
    method: 'PATCH',
    body: JSON.stringify({
      goal_energy: goals.energy,
      goal_protein: goals.protein,
      goal_carbohydrates: goals.carbohydrates,
      goal_fat: goals.fat,
    }),
  });
}
