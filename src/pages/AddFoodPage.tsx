import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { addLogItem, logSavedMeal, type FoodPortion, type Ingredient, type SavedMeal } from '../api/nutrition';
import { rememberFood } from '../api/library';
import { outbox } from '../api/offline';
import { keys, useDiary, useIngredients, useSavedMeals, useSharedMeals } from '../hooks';
import FoodPicker from '../components/FoodPicker';
import AmountForm from '../components/AmountForm';
import { savedMealSummary } from '../components/SavedMealRow';

export default function AddFoodPage() {
  const { day = '', mealId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const diary = useDiary();
  const meal = diary.data?.meals.find((m) => m.id === mealId);
  const [tab, setTab] = useState<'foods' | 'saved'>('foods');
  const [picked, setPicked] = useState<Ingredient | null>(null);

  const own = useSavedMeals();
  const shared = useSharedMeals();
  // Your saved meals, then the ones your trainer shares with you (or, for a trainer, your clients').
  const meals: (SavedMeal & { owner_name?: string })[] = [...(own.data ?? []), ...(shared.data ?? [])];
  const savedIngredients = useIngredients(meals.flatMap((m) => m.items.map((i) => i.ingredient)));

  const done = (what: string) => {
    qc.invalidateQueries({ queryKey: keys.day(diary.data!.planId, day) });
    qc.invalidateQueries({ queryKey: ['month'] });
    // Say what happened on the diary, so nobody adds it twice wondering.
    const where = meal?.name ?? 'la comida';
    const added = outbox().length
      ? `${what} guardado en ${where}. Se enviará cuando haya señal.`
      : `${what} añadido a ${where}`;
    navigate(`/?day=${day}`, { state: { added } });
  };
  const target = () => ({ planId: diary.data!.planId, mealId, mealTime: meal?.time ?? null, day });

  const addFood = useMutation({
    mutationFn: async (p: FoodPortion) => {
      const item = await addLogItem({ ...target(), ...p });
      // The food's own list is a convenience: never block the diary on it.
      // Offline it queues like any other my-food change.
      void rememberFood(p.ingredientId, 'logged');
      void qc.invalidateQueries({ queryKey: keys.myFoods });
      return item;
    },
    onSuccess: () => done(picked?.name ?? 'Alimento'),
  });
  const addSaved = useMutation({
    mutationFn: (s: SavedMeal) => logSavedMeal(s, target()),
    onSuccess: (_, s) => done(s.name),
  });

  if (picked) {
    return (
      <AmountForm
        ingredient={picked}
        submitLabel={`Añadir a ${meal?.name ?? 'la comida'}`}
        busy={addFood.isPending || !diary.data}
        error={addFood.isError ? 'No se pudo guardar. Revisa la conexión e inténtalo otra vez.' : null}
        onBack={() => setPicked(null)}
        onSubmit={(p) => addFood.mutate(p)}
      />
    );
  }

  return (
    <>
      <header className="topbar">
        <button className="ghost" onClick={() => navigate(-1)} aria-label="Volver">
          ‹
        </button>
        <h1 className="day">Añadir a {meal?.name ?? '…'}</h1>
      </header>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'foods'} className={tab === 'foods' ? 'tab on' : 'tab'} onClick={() => setTab('foods')}>
          Alimentos
        </button>
        <button role="tab" aria-selected={tab === 'saved'} className={tab === 'saved' ? 'tab on' : 'tab'} onClick={() => setTab('saved')}>
          Comidas guardadas
        </button>
      </div>

      {tab === 'foods' ? (
        <FoodPicker onPick={setPicked} />
      ) : (
        <section className="card">
          {own.isLoading && <p className="muted">Cargando…</p>}
          {own.data !== undefined && meals.length === 0 && (
            <p className="muted">
              Aún no hay comidas guardadas. Crea una en <Link to="/alimentos">Alimentos</Link> o pulsa «Guardar como comida» en el diario.
            </p>
          )}
          <ul className="results">
            {meals.map((s) => (
              <li key={s.id}>
                <button
                  className="result"
                  aria-label={`Añadir ${s.name}`}
                  disabled={addSaved.isPending}
                  onClick={() => addSaved.mutate(s)}
                >
                  <span>
                    {s.name}
                    {s.owner_name && <span className="pill shared gap">Añadido por {s.owner_name}</span>}
                  </span>
                  <span className="muted small">{savedMealSummary(s, savedIngredients)}</span>
                </button>
              </li>
            ))}
          </ul>
          {addSaved.isError && <p className="error">No se pudo añadir.</p>}
        </section>
      )}
      {addFood.isError && <p className="error">No se pudo guardar.</p>}
    </>
  );
}
