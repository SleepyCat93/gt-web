import { useMutation } from '@tanstack/react-query';
import { tickMeal, untickMeal, type Diet, type DietMeal } from '../api/diets';
import type { Ingredient, LogItem } from '../api/nutrition';
import { itemTotals, sum } from '../lib/nutrients';
import { savedMealSummary } from './SavedMealRow';
import { dayString } from '../lib/date';

/**
 * The trainer's diet for this day: each meal with a check to mark it eaten.
 * Ticking logs the meal's foods, so they count in the day's totals.
 */
export default function DietOfDay({
  diet,
  day,
  logs,
  ingredients,
  onChanged,
  goal = null,
}: {
  /** The day's kcal goal, to warn when the diet is far from it. */
  goal?: number | null;
  diet: Diet;
  day: string;
  logs: LogItem[];
  ingredients: Map<number, Ingredient>;
  onChanged: () => void;
}) {
  const tick = useMutation({ mutationFn: (m: DietMeal) => tickMeal(diet, m, day), onSuccess: onChanged });
  const untick = useMutation({ mutationFn: untickMeal, onSuccess: onChanged });
  const busy = tick.isPending || untick.isPending;
  const canTick = day <= dayString();
  const done = diet.meals.filter((m) => logs.some((l) => l.meal === m.id)).length;
  const planned = sum(diet.meals.flatMap((m) => m.items.map((i) => itemTotals(i, ingredients.get(i.ingredient))))).energy;

  return (
    <section className="card diet" aria-label={`Dieta ${diet.name}`}>
      <div className="meal-head">
        <h2>Dieta: {diet.name}</h2>
        <span className="muted small">
          {done}/{diet.meals.length} · {Math.round(planned)} kcal
        </span>
      </div>
      {goal && planned && Math.abs(planned - goal) / goal > 0.1 && (
        <p className="notice small" role="note">
          Esta dieta suma {Math.round(planned)} kcal y tu objetivo del día es {Math.round(goal)} kcal. Coméntalo con tu entrenador si no
          cuadra.
        </p>
      )}
      <ul className="results">
        {diet.meals.map((m) => {
          const mine = logs.filter((l) => l.meal === m.id);
          const eaten = mine.length > 0;
          return (
            <li key={m.id} className={`draft${eaten ? ' eaten' : ''}`}>
              <span>
                <strong>{m.name}</strong> <span className="muted small">{m.time?.slice(0, 5)}</span>
                {eaten && <span className="pill status-now gap">✓ Hecha</span>}
                <br />
                <span className="muted small">{savedMealSummary(m, ingredients)}</span>
              </span>
              {canTick && (
                <button
                  className={eaten ? 'small check on' : 'ghost small check'}
                  aria-pressed={eaten}
                  aria-label={eaten ? `Desmarcar ${m.name}` : `Marcar ${m.name} como hecha`}
                  disabled={busy}
                  onClick={() => (eaten ? untick.mutate(mine) : tick.mutate(m))}
                >
                  ✓
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {(tick.isError || untick.isError) && <p className="error small">No se pudo guardar. Inténtalo de nuevo.</p>}
    </section>
  );
}
