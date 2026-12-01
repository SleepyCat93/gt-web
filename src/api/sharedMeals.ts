import { api, ApiError } from './client';
import type { MealItem, SavedMeal } from './nutrition';
import type { Shares } from '../components/ShareWithClients';

/** A saved meal of a client (seen by their trainer) or shared by the trainer. Read only. */
export interface SharedMeal extends SavedMeal {
  owner: number;
  owner_name: string;
}

interface Row {
  id: string;
  name: string;
  owner: number;
  owner_name: string;
  items: Omit<MealItem, 'meal'>[];
}

/** Other people's saved meals this user can see; empty on a server without them. */
export async function listSharedMeals(): Promise<SharedMeal[]> {
  let rows: Row[];
  try {
    rows = await api<Row[]>('/api/v2/shared-meal/');
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return [];
    throw e;
  }
  return rows.map((r) => ({ ...r, items: r.items.map((i) => ({ ...i, meal: r.id })) }));
}

/** The trainer's clients a saved meal is shared with. */
export function getMealShares(mealId: string): Promise<Shares> {
  return api<Shares>(`/api/v2/meal-share/${mealId}/`);
}

/** Share a saved meal with exactly these clients. */
export function setMealShares(mealId: string, clients: number[]): Promise<Shares> {
  return api<Shares>(`/api/v2/meal-share/${mealId}/`, { method: 'POST', body: JSON.stringify({ clients }) });
}
