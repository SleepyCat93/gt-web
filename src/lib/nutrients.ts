import type { Ingredient, LogItem } from '../api/nutrition';

export interface Totals {
  energy: number;
  protein: number;
  carbohydrates: number;
  fat: number;
  /** Per 100 g on the ingredient; 0 when the ingredient does not record it. */
  fiber: number;
  sugar: number;
  saturatedFat: number;
  sodium: number;
}

export const ZERO: Totals = { energy: 0, protein: 0, carbohydrates: 0, fat: 0, fiber: 0, sugar: 0, saturatedFat: 0, sodium: 0 };

const num = (v: string | number | null | undefined) => (v == null || v === '' ? 0 : Number(v) || 0);

/** Grams eaten: amount is grams, or a number of the chosen weight unit. */
export function grams(item: Pick<LogItem, 'amount' | 'weight_unit'>, ingredient?: Ingredient): number {
  const amount = Number(item.amount);
  if (item.weight_unit == null) return amount;
  const unit = ingredient?.weight_units?.find((u) => u.id === item.weight_unit);
  return unit ? amount * unit.gram : amount;
}

export function itemTotals(item: Pick<LogItem, 'amount' | 'weight_unit'>, ingredient?: Ingredient): Totals {
  if (!ingredient) return ZERO;
  const f = grams(item, ingredient) / 100;
  return {
    energy: Number(ingredient.energy) * f,
    protein: Number(ingredient.protein) * f,
    carbohydrates: Number(ingredient.carbohydrates) * f,
    fat: Number(ingredient.fat) * f,
    fiber: num(ingredient.fiber) * f,
    sugar: num(ingredient.carbohydrates_sugar) * f,
    saturatedFat: num(ingredient.fat_saturated) * f,
    sodium: num(ingredient.sodium) * f,
  };
}

export function sum(list: Totals[]): Totals {
  return list.reduce(
    (a, b) => ({
      energy: a.energy + b.energy,
      protein: a.protein + b.protein,
      carbohydrates: a.carbohydrates + b.carbohydrates,
      fat: a.fat + b.fat,
      fiber: a.fiber + b.fiber,
      sugar: a.sugar + b.sugar,
      saturatedFat: a.saturatedFat + b.saturatedFat,
      sodium: a.sodium + b.sodium,
    }),
    ZERO,
  );
}
