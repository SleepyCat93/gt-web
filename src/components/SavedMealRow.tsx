import type { Ingredient, SavedMeal } from '../api/nutrition';
import { itemTotals, sum } from '../lib/nutrients';

export function savedMealKcal(meal: SavedMeal, ingredients: Map<number, Ingredient>): number {
  return sum(meal.items.map((i) => itemTotals(i, ingredients.get(i.ingredient)))).energy;
}

export function savedMealSummary(meal: SavedMeal, ingredients: Map<number, Ingredient>): string {
  const names = meal.items.map((i) => ingredients.get(i.ingredient)?.name ?? '…');
  return `${meal.items.length} alimento${meal.items.length === 1 ? '' : 's'} · ${Math.round(savedMealKcal(meal, ingredients))} kcal · ${names.join(', ')}`;
}
