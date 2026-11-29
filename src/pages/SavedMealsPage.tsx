import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createSavedMeal, deleteSavedMeal, type FoodPortion, type Ingredient } from '../api/nutrition';
import { keys, useIngredients, useSavedMeals } from '../hooks';
import FoodPicker from '../components/FoodPicker';
import AmountForm from '../components/AmountForm';
import IngredientForm from '../components/IngredientForm';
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

  const [building, setBuilding] = useState(false);
  const [name, setName] = useState('');
  const [foods, setFoods] = useState<Draft[]>([]);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Ingredient | null>(null);
  // Two taps to delete (no browser dialog: some embedded browsers block it).
  const [confirming, setConfirming] = useState<string | null>(null);
  const [newFood, setNewFood] = useState(false);
  const [createdFood, setCreatedFood] = useState<string | null>(null);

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

      {newFood ? (
        <IngredientForm
          onCreated={(ing) => {
            setNewFood(false);
            setCreatedFood(ing.name);
          }}
          onCancel={() => setNewFood(false)}
        />
      ) : (
        <div className="card">
          <button
            className="add"
            onClick={() => {
              setCreatedFood(null);
              setNewFood(true);
            }}
          >
            + Nuevo alimento
          </button>
          {createdFood && (
            <p className="muted" role="status">
              Guardado «{createdFood}». Ya lo puedes buscar al añadir comida.
            </p>
          )}
        </div>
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
    </>
  );
}
