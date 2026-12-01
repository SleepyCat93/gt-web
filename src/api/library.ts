import { api, ApiError, type Page } from './client';
import type { Ingredient } from './nutrition';

/** How a food got into someone's list: typed in, scanned, or simply eaten. */
export type FoodOrigin = 'created' | 'scanned' | 'logged';

export interface MyFood {
  id: number;
  ingredient: number;
  origin: FoodOrigin;
  added: string;
  /** The client or trainer this food came from; null for the user's own. */
  added_by?: number | null;
  added_by_name?: string | null;
  ingredient_info: Ingredient;
}

export interface MyFoodQuery {
  search?: string;
  origin?: FoodOrigin | '';
  /** true: only foods from a trainer or client; false: only the user's own. */
  shared?: boolean;
  limit: number;
  offset: number;
}

/**
 * One page of the user's own foods. Null when the server is a plain wger
 * without this list (it answers 404).
 */
export async function listMyFoods(q: MyFoodQuery): Promise<Page<MyFood> | null> {
  const params = new URLSearchParams({
    limit: String(q.limit),
    offset: String(q.offset),
  });
  if (q.search?.trim()) params.set('search', q.search.trim());
  if (q.origin) params.set('origin', q.origin);
  if (q.shared !== undefined) params.set('shared', String(q.shared));
  try {
    return await api<Page<MyFood>>(`/api/v2/my-food/?${params}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** Add a food to the user's list; adding it again is harmless. */
export function addToMyFoods(ingredient: number, origin: FoodOrigin): Promise<MyFood> {
  return api<MyFood>('/api/v2/my-food/', {
    method: 'POST',
    body: JSON.stringify({ ingredient, origin }),
  });
}

/**
 * Same, for side effects of other actions (logging, creating): the list is a
 * convenience, so a failure there must never break what the user did.
 */
export function rememberFood(ingredient: number, origin: FoodOrigin): Promise<void> {
  return addToMyFoods(ingredient, origin).then(
    () => undefined,
    () => undefined,
  );
}

/** Take a food off the list. The food itself stays in the shared library. */
export function removeFromMyFoods(id: number): Promise<void> {
  return api<void>(`/api/v2/my-food/${id}/`, { method: 'DELETE' });
}

export interface FoodShares {
  /** Clients that have the food from the trainer. */
  clients: number[];
  /** Clients that have it on their own, so sharing changes nothing for them. */
  already: number[];
}

/** Who has this food among the trainer's clients (user ids). */
export function getFoodShares(id: number): Promise<FoodShares> {
  return api<FoodShares>(`/api/v2/my-food/${id}/share/`);
}

/** Give the food to exactly these clients; the others lose the copy. */
export function setFoodShares(id: number, clients: number[]): Promise<FoodShares> {
  return api<FoodShares>(`/api/v2/my-food/${id}/share/`, { method: 'POST', body: JSON.stringify({ clients }) });
}
