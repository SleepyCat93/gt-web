import { addDays, dayString, dayToInstant } from '../lib/date';
import { grams, itemTotals, sum } from '../lib/nutrients';
import type { Ingredient } from '../api/nutrition';

const yogurt: Ingredient = {
  id: 1,
  name: 'Yogur',
  brand: 'Marca',
  code: '123',
  energy: 60,
  protein: '4.0',
  carbohydrates: '5.0',
  fat: '3.0',
  weight_units: [{ id: 9, name: 'Tarrina', gram: 125 }],
};

describe('dates', () => {
  it('uses the local calendar day', () => {
    expect(dayString(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
  it('moves across months', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('logs at local noon so the day never shifts', () => {
    const instant = new Date(dayToInstant('2026-11-29'));
    expect(dayString(instant)).toBe('2026-11-29');
  });
});

describe('nutrients', () => {
  it('counts grams directly', () => {
    expect(grams({ amount: '150', weight_unit: null }, yogurt)).toBe(150);
  });
  it('multiplies by the weight unit', () => {
    expect(grams({ amount: 2, weight_unit: 9 }, yogurt)).toBe(250);
  });
  it('scales per-100 g values', () => {
    const t = itemTotals({ amount: 2, weight_unit: 9 }, yogurt);
    expect(t.energy).toBe(150);
    expect(t.protein).toBe(10);
  });
  it('is zero while the ingredient is loading', () => {
    expect(itemTotals({ amount: 100, weight_unit: null }).energy).toBe(0);
  });
  it('sums totals', () => {
    expect(sum([itemTotals({ amount: 100, weight_unit: null }, yogurt), itemTotals({ amount: 100, weight_unit: null }, yogurt)]).energy).toBe(120);
  });
});
