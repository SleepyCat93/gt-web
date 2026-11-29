import { api, type Page } from './client';
import { dayToInstant } from '../lib/date';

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
  weight_units?: WeightUnit[];
  source_name?: string | null;
  license_author?: string | null;
}

export interface Meal {
  id: number;
  plan: number;
  order: number;
  name: string;
}

export interface LogItem {
  id: string;
  plan: number;
  meal: number | null;
  ingredient: number;
  weight_unit: number | null;
  datetime: string;
  amount: string | number;
}

interface Plan {
  id: number;
  description: string;
  only_logging: boolean;
}

/** The hidden plan the client never sees: wger needs one to log food. */
export const DIARY_PLAN_NAME = 'Diario GT';
export const MEAL_NAMES = ['Desayuno', 'Comida', 'Merienda', 'Cena'] as const;

export interface Diary {
  planId: number;
  meals: Meal[];
}

/** Find or create the diary plan and its four meals. */
export async function ensureDiary(): Promise<Diary> {
  const plans = await api<Page<Plan>>('/api/v2/nutritionplan/?limit=100');
  let plan = plans.results.find((p) => p.description === DIARY_PLAN_NAME);
  if (!plan) {
    plan = await api<Plan>('/api/v2/nutritionplan/', {
      method: 'POST',
      body: JSON.stringify({ description: DIARY_PLAN_NAME, only_logging: true }),
    });
  }
  const existing = await api<Page<Meal>>(`/api/v2/meal/?plan=${plan.id}&limit=100`);
  const meals: Meal[] = [];
  for (const [order, name] of MEAL_NAMES.entries()) {
    const found = existing.results.find((m) => m.name === name);
    meals.push(
      found ??
        (await api<Meal>('/api/v2/meal/', {
          method: 'POST',
          body: JSON.stringify({ plan: plan.id, name, order: order + 1 }),
        })),
    );
  }
  return { planId: plan.id, meals };
}

export async function getDayLog(planId: number, day: string): Promise<LogItem[]> {
  const page = await api<Page<LogItem>>(
    `/api/v2/nutritiondiary/?plan=${planId}&datetime__date=${day}&limit=200`,
  );
  return page.results;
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

export function addLogItem(input: {
  planId: number;
  mealId: number;
  ingredientId: number;
  amount: number;
  weightUnitId: number | null;
  day: string;
}): Promise<LogItem> {
  return api<LogItem>('/api/v2/nutritiondiary/', {
    method: 'POST',
    body: JSON.stringify({
      plan: input.planId,
      meal: input.mealId,
      ingredient: input.ingredientId,
      amount: input.amount,
      weight_unit: input.weightUnitId,
      datetime: dayToInstant(input.day),
    }),
  });
}

export function deleteLogItem(id: string): Promise<void> {
  return api<void>(`/api/v2/nutritiondiary/${id}/`, { method: 'DELETE' });
}
