import { useRef, useState } from 'react';
import type { FoodPortion, Ingredient } from '../api/nutrition';
import { itemTotals } from '../lib/nutrients';

/** Amount in grams or one of the food's serving units, with a live kcal preview. */
export default function AmountForm({
  ingredient,
  submitLabel,
  busy,
  error,
  onBack,
  onSubmit,
}: {
  ingredient: Ingredient;
  submitLabel: string;
  busy?: boolean;
  /** Shown above the button when saving failed. */
  error?: string | null;
  onBack: () => void;
  onSubmit: (portion: FoodPortion) => void;
}) {
  const firstUnit = ingredient.weight_units?.[0];
  const [amount, setAmount] = useState(firstUnit ? '1' : '100');
  const [unitId, setUnitId] = useState<number | null>(firstUnit ? firstUnit.id : null);
  const value = Number(amount.replace(',', '.')) || 0;
  const preview = itemTotals({ amount: value, weight_unit: unitId }, ingredient);
  const submit = useRef<HTMLButtonElement>(null);
  // On a phone the number keyboard covers the button: bring it into view once the keyboard is up.
  const showButton = () => setTimeout(() => submit.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), 350);

  return (
    <section className="card">
      <button className="ghost small" onClick={onBack}>
        ‹ Volver
      </button>
      <h1>{ingredient.name}</h1>
      {ingredient.brand && <p className="muted">{ingredient.brand}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit({ ingredientId: ingredient.id, amount: value, weightUnitId: unitId });
        }}
      >
        <div className="row">
          <label>
            Cantidad
            <input
              inputMode="decimal"
              enterKeyHint="done"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onFocus={showButton}
              required
            />
          </label>
          <label>
            Unidad
            <select value={unitId ?? ''} onChange={(e) => setUnitId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">gramos</option>
              {ingredient.weight_units?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.gram} g)
                </option>
              ))}
            </select>
          </label>
        </div>
        <p data-testid="preview-kcal">
          {Math.round(preview.energy)} kcal · P {Math.round(preview.protein)} g · H {Math.round(preview.carbohydrates)} g · G{' '}
          {Math.round(preview.fat)} g
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button ref={submit} type="submit" disabled={busy || value <= 0}>
          {submitLabel}
        </button>
      </form>
    </section>
  );
}
