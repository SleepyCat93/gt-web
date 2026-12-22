import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addDietFood,
  addDietMeal,
  deleteDietFood,
  deleteDietMeal,
  getDiet,
  renameDiet,
  type DietMeal,
} from '../api/diets';
import type { Ingredient } from '../api/nutrition';
import { useIngredients } from '../hooks';
import { grams, itemTotals, sum } from '../lib/nutrients';
import FoodPicker from '../components/FoodPicker';
import AmountForm from '../components/AmountForm';
import Loading from '../components/Loading';

const r = Math.round;

function MealCard({
  meal,
  ingredients,
  onAddFood,
  onChanged,
}: {
  meal: DietMeal;
  ingredients: Map<number, Ingredient>;
  onAddFood: () => void;
  onChanged: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  // One message serves both removals: whichever succeeds last clears the
  // other's old failure, so it does not linger after a change that worked.
  const removeMeal = useMutation({
    mutationFn: () => deleteDietMeal(meal.id),
    onSuccess: () => {
      removeFood.reset();
      onChanged();
    },
  });
  const removeFood = useMutation({
    mutationFn: deleteDietFood,
    onSuccess: () => {
      removeMeal.reset();
      onChanged();
    },
  });
  const kcal = sum(meal.items.map((i) => itemTotals(i, ingredients.get(i.ingredient)))).energy;

  return (
    <section className="card" aria-label={meal.name}>
      <div className="meal-head">
        <h2>
          {meal.name} <span className="muted small">{meal.time?.slice(0, 5)}</span>
        </h2>
        <span className="row">
          <span className="muted small">{r(kcal)} kcal</span>
          {confirming ? (
            <>
              <button className="small danger" onClick={() => removeMeal.mutate()} disabled={removeMeal.isPending}>
                Borrar comida
              </button>
              <button className="ghost small" onClick={() => setConfirming(false)}>
                No
              </button>
            </>
          ) : (
            <button className="ghost small" aria-label={`Borrar ${meal.name}`} onClick={() => setConfirming(true)}>
              ✕
            </button>
          )}
        </span>
      </div>
      <ul className="results">
        {meal.items.map((i) => {
          const ing = ingredients.get(i.ingredient);
          return (
            <li key={i.id} className="draft">
              <span>
                {ing?.name ?? '…'}
                <span className="muted small">
                  {' '}
                  · {r(grams(i, ing))} g · {r(itemTotals(i, ing).energy)} kcal
                </span>
              </span>
              <button className="ghost small" aria-label={`Quitar ${ing?.name ?? 'alimento'} de ${meal.name}`} onClick={() => removeFood.mutate(i.id)}>
                ✕
              </button>
            </li>
          );
        })}
      </ul>
      {(removeMeal.isError || removeFood.isError) && (
        <p className="error small" role="alert">
          No se pudo cambiar la comida.
        </p>
      )}
      <button className="add" onClick={onAddFood}>
        + Añadir alimento
      </button>
    </section>
  );
}

/** Edit a library diet: its name, meals with their time, and the foods of each meal. */
export default function DietEditorPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const diet = useQuery({ queryKey: ['diet', id], queryFn: () => getDiet(id) });
  const ingredients = useIngredients((diet.data?.meals ?? []).flatMap((m) => m.items.map((i) => i.ingredient)));

  const [name, setName] = useState('');
  // The diet id and its last server name. The field is filled on the first
  // load of a diet and re-synced when the server's name actually changes (a
  // rename elsewhere), so the input never keeps a stale name that a blur
  // would save back. A background refetch returning the same server name
  // must not erase the name being edited.
  const syncedFor = useRef<{ id: string; name: string } | null>(null);
  useEffect(() => {
    if (!diet.data) return;
    if (!syncedFor.current || syncedFor.current.id !== id) {
      syncedFor.current = { id, name: diet.data.name };
      setName(diet.data.name);
    } else if (syncedFor.current.name !== diet.data.name) {
      syncedFor.current = { id, name: diet.data.name };
      setName(diet.data.name);
    }
  }, [diet.data, id]);
  const [mealName, setMealName] = useState('');
  const [mealTime, setMealTime] = useState('08:00');
  const [target, setTarget] = useState<DietMeal | null>(null);
  const [picked, setPicked] = useState<Ingredient | null>(null);

  const refresh = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ['diet', id] }), qc.invalidateQueries({ queryKey: ['diet-library'] })]);
  const rename = useMutation({
    mutationFn: (newName: string) => renameDiet(id, newName),
    onSuccess: (_saved, newName) => {
      // The refetch brings back this very name: it is ours, not a rename made
      // elsewhere, so it must not replace what was typed since.
      syncedFor.current = { id, name: newName.trim() };
      return refresh();
    },
  });
  const addMeal = useMutation({
    mutationFn: () => addDietMeal(id, mealName, mealTime),
    onSuccess: () => {
      setMealName('');
      // The next meal usually comes about three hours later.
      const [h, m] = mealTime.split(':').map(Number);
      setMealTime(`${String(Math.min(23, (h || 0) + 3)).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`);
      return refresh();
    },
  });
  const addFood = useMutation({
    mutationFn: (p: { ingredientId: number; amount: number; weightUnitId: number | null }) =>
      addDietFood(target!.id, p, target!.items.length + 1),
    onSuccess: () => {
      setPicked(null);
      setTarget(null);
      return refresh();
    },
  });

  if (target && picked)
    return (
      <AmountForm
        ingredient={picked}
        submitLabel={`Añadir a ${target.name}`}
        busy={addFood.isPending}
        error={addFood.isError ? 'No se pudo añadir el alimento.' : null}
        onBack={() => {
          // A failed add must not leave its error showing for the next food.
          addFood.reset();
          setPicked(null);
        }}
        onSubmit={(p) => addFood.mutate(p)}
      />
    );
  if (target)
    return (
      <>
        <header className="topbar">
          <button className="ghost" onClick={() => setTarget(null)} aria-label="Volver">
            ‹
          </button>
          <h1 className="day">Añadir a {target.name}</h1>
        </header>
        <FoodPicker onPick={setPicked} />
      </>
    );

  const meals = diet.data?.meals ?? [];
  const total = sum(meals.flatMap((m) => m.items.map((i) => itemTotals(i, ingredients.get(i.ingredient)))));

  function onAddMeal(e: FormEvent) {
    e.preventDefault();
    if (mealName.trim()) addMeal.mutate();
  }

  return (
    <div className="desk-reading">
      <header className="topbar">
        <button className="ghost" onClick={() => navigate('/dietas')} aria-label="Volver">
          ‹
        </button>
        <h1 className="day">Editar dieta</h1>
      </header>
      {diet.isLoading && <Loading small />}
      {diet.isError && <p className="error">No se pudo cargar la dieta.</p>}
      {diet.data && (
        <>
          <section className="card">
            <label>
              Nombre
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => {
                  // Back to the saved name: nothing to save, and an earlier
                  // failure no longer applies.
                  if (name.trim() === diet.data.name) rename.reset();
                  else if (name.trim()) rename.mutate(name);
                  else {
                    // A diet needs a name: left empty, the saved one comes back.
                    setName(diet.data.name);
                    rename.reset();
                  }
                }}
              />
            </label>
            {rename.isError && (
              <p className="error small" role="alert">
                No se pudo cambiar el nombre.
              </p>
            )}
            <p className="muted" data-testid="diet-total">
              Total del día: {r(total.energy)} kcal · P {r(total.protein)} g · H {r(total.carbohydrates)} g · G {r(total.fat)} g
            </p>
          </section>
          {meals.map((m) => (
            <MealCard key={m.id} meal={m} ingredients={ingredients} onAddFood={() => setTarget(m)} onChanged={refresh} />
          ))}
          <form className="card row" onSubmit={onAddMeal} aria-label="Nueva comida de la dieta">
            <label>
              Nueva comida
              <input value={mealName} onChange={(e) => setMealName(e.target.value)} placeholder="p. ej. Desayuno" />
            </label>
            <label>
              Hora
              <input type="time" value={mealTime} onChange={(e) => setMealTime(e.target.value)} />
            </label>
            <button type="submit" disabled={!mealName.trim() || addMeal.isPending}>
              + Añadir comida
            </button>
            {addMeal.isError && (
              <p className="error small" role="alert">
                No se pudo añadir la comida.
              </p>
            )}
          </form>
        </>
      )}
    </div>
  );
}
