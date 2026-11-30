import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createSavedMeal, deleteSavedMeal, type FoodPortion, type Ingredient } from '../api/nutrition';
import { deleteDiet, listAssigned, weekdaysText } from '../api/diets';
import { dayRange } from '../lib/date';
import { useQuery } from '@tanstack/react-query';
import { keys, useIngredients, useSavedMeals } from '../hooks';
import FoodPicker from '../components/FoodPicker';
import AmountForm from '../components/AmountForm';
import IngredientForm from '../components/IngredientForm';
import BarcodeLookup from '../components/BarcodeLookup';
import { savedMealSummary } from '../components/SavedMealRow';
import { grams, itemTotals, sum } from '../lib/nutrients';

interface Draft extends FoodPortion {
  ingredient: Ingredient;
}

/** List saved meals and build a new one: name, then add foods one by one. */
export default function SavedMealsPage() {
  const qc = useQueryClient();
  const saved = useSavedMeals();
  const ingredients = useIngredients((saved.data ?? []).flatMap((m) => m.items.map((i) => i.ingredient)));
  const assigned = useQuery({ queryKey: ['assigned-diets'], queryFn: () => listAssigned() });
  const removeDiet = useMutation({
    mutationFn: deleteDiet,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assigned-diets'] }),
  });
  const [confirmingDiet, setConfirmingDiet] = useState<string | null>(null);

  const [building, setBuilding] = useState(false);
  const [name, setName] = useState('');
  const [foods, setFoods] = useState<Draft[]>([]);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Ingredient | null>(null);
  // Two taps to delete (no browser dialog: some embedded browsers block it).
  const [confirming, setConfirming] = useState<string | null>(null);
  // null: not creating; otherwise the barcode to prefill ('' for none).
  const [newFood, setNewFood] = useState<string | null>(null);
  const [foodNote, setFoodNote] = useState<string | null>(null);

  const reset = () => {
    setBuilding(false);
    setName('');
    setFoods([]);
  };
  const create = useMutation({
    mutationFn: () => createSavedMeal(name, foods),
    onSuccess: () => {
      reset();
      return qc.invalidateQueries({ queryKey: keys.saved });
    },
  });
  const remove = useMutation({
    mutationFn: deleteSavedMeal,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.saved }),
  });

  if (picked) {
    return (
      <AmountForm
        ingredient={picked}
        submitLabel="Añadir a la comida"
        onBack={() => setPicked(null)}
        onSubmit={(p) => {
          setFoods((f) => [...f, { ...p, ingredient: picked }]);
          setPicked(null);
          setPicking(false);
        }}
      />
    );
  }
  if (picking) {
    return (
      <>
        <header className="topbar">
          <button className="ghost" onClick={() => setPicking(false)} aria-label="Volver">
            ‹
          </button>
          <h1 className="day">Añadir alimento</h1>
        </header>
        <FoodPicker onPick={setPicked} />
      </>
    );
  }

  const draftKcal = sum(foods.map((f) => itemTotals({ amount: f.amount, weight_unit: f.weightUnitId }, f.ingredient))).energy;

  return (
    <>
      <header className="topbar">
        <h1 className="day">Alimentos</h1>
      </header>

      {newFood !== null ? (
        <IngredientForm
          code={newFood}
          onCreated={(ing) => {
            setNewFood(null);
            setFoodNote(`Guardado «${ing.name}». Ya lo puedes buscar al añadir comida.`);
          }}
          onCancel={() => setNewFood(null)}
        />
      ) : (
        <>
          <BarcodeLookup
            hint="Escanea un producto para guardarlo en la biblioteca sin apuntarlo en el diario."
            onFound={() => setFoodNote(null)}
            foundNote={(ing) =>
              `«${ing.name}»${ing.brand ? ` (${ing.brand})` : ''} ya está en la biblioteca: ${Math.round(Number(ing.energy))} kcal/100 g. Ya lo puedes buscar al añadir comida.`
            }
            onCreate={(code) => {
              setFoodNote(null);
              setNewFood(code);
            }}
          />
          <div className="card">
            <button
              className="add"
              onClick={() => {
                setFoodNote(null);
                setNewFood('');
              }}
            >
              + Nuevo alimento
            </button>
            {foodNote && (
              <p className="muted" role="status">
                {foodNote}
              </p>
            )}
          </div>
        </>
      )}

      <h2 className="section-title">Comidas guardadas</h2>

      {building ? (
        <section className="card" aria-label="Nueva comida">
          <label>
            Nombre
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="p. ej. Desayuno de avena" />
          </label>
          <ul className="results">
            {foods.map((f, i) => (
              <li key={i} className="draft">
                <span>
                  {f.ingredient.name}
                  <span className="muted small">
                    {' '}
                    · {Math.round(grams({ amount: f.amount, weight_unit: f.weightUnitId }, f.ingredient))} g ·{' '}
                    {Math.round(itemTotals({ amount: f.amount, weight_unit: f.weightUnitId }, f.ingredient).energy)} kcal
                  </span>
                </span>
                <button className="ghost small" aria-label={`Quitar ${f.ingredient.name}`} onClick={() => setFoods(foods.filter((_, j) => j !== i))}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <button className="ghost" onClick={() => setPicking(true)}>
            + Añadir alimento
          </button>
          <p className="muted">Total: {Math.round(draftKcal)} kcal</p>
          <div className="row">
            <button onClick={() => create.mutate()} disabled={!name.trim() || foods.length === 0 || create.isPending}>
              Guardar comida
            </button>
            <button className="ghost" onClick={reset}>
              Cancelar
            </button>
          </div>
          {create.isError && <p className="error">No se pudo guardar.</p>}
        </section>
      ) : (
        <button className="add" onClick={() => setBuilding(true)}>
          + Nueva comida
        </button>
      )}

      <section className="card">
        {saved.data?.length === 0 && <p className="muted">Aún no hay comidas guardadas.</p>}
        <ul className="results">
          {(saved.data ?? []).map((s) => (
            <li key={s.id} className="draft">
              <span>
                <strong>{s.name}</strong>
                <br />
                <span className="muted small">{savedMealSummary(s, ingredients)}</span>
              </span>
              {confirming === s.id ? (
                <span className="row">
                  <button className="small danger" onClick={() => remove.mutate(s.id)} disabled={remove.isPending}>
                    Borrar
                  </button>
                  <button className="ghost small" onClick={() => setConfirming(null)}>
                    No
                  </button>
                </span>
              ) : (
                <button className="ghost small" aria-label={`Borrar ${s.name}`} onClick={() => setConfirming(s.id)}>
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      {(assigned.data?.length ?? 0) > 0 && (
        <>
          <h2 className="section-title">Dietas asignadas</h2>
          <section className="card" aria-label="Dietas asignadas">
            <ul className="results">
              {assigned.data!.map((d) => (
                <li key={d.id} className="draft">
                  <span>
                    <strong>{d.name}</strong>
                    <br />
                    <span className="muted small">
                      {dayRange(d.start ?? '', d.end ?? '')}
                      {d.weekdays && ` · ${weekdaysText(d.weekdays)}`} · {d.meals.length} comida{d.meals.length === 1 ? '' : 's'}
                    </span>
                  </span>
                  {confirmingDiet === d.id ? (
                    <span className="row">
                      <button className="small danger" onClick={() => removeDiet.mutate(d.id)} disabled={removeDiet.isPending}>
                        Quitar
                      </button>
                      <button className="ghost small" onClick={() => setConfirmingDiet(null)}>
                        No
                      </button>
                    </span>
                  ) : (
                    <button className="ghost small" aria-label={`Quitar la dieta ${d.name}`} onClick={() => setConfirmingDiet(d.id)}>
                      ✕
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="muted small">Cada día de la dieta la verás en el Diario para marcar lo que comes.</p>
          </section>
        </>
      )}
    </>
  );
}
