import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createSavedMeal, type FoodPortion, type Ingredient } from '../api/nutrition';
import { deleteDiet, listAssigned, weekdaysText } from '../api/diets';
import { rememberFood } from '../api/library';
import { dayRange, dayString } from '../lib/date';
import { useQuery } from '@tanstack/react-query';
import { keys, useActingAs, useIngredients, useMyClients, useSavedMeals, useSharedMeals } from '../hooks';
import FoodPicker from '../components/FoodPicker';
import AmountForm from '../components/AmountForm';
import IngredientForm from '../components/IngredientForm';
import BarcodeLookup from '../components/BarcodeLookup';
import MyFoods from '../components/MyFoods';
import SavedMealsTable from '../components/SavedMealsTable';
import { grams, itemTotals, sum } from '../lib/nutrients';

interface Draft extends FoodPortion {
  ingredient: Ingredient;
}

type DietStatus = 'next' | 'now' | 'past';
const STATUS: Record<DietStatus, string> = {
  next: 'Próxima',
  now: 'En curso',
  past: 'Terminada',
};

function dietStatus(start: string | null, end: string | null): DietStatus {
  const today = dayString();
  if (start && today < start) return 'next';
  if (end && today > end) return 'past';
  return 'now';
}

/** List saved meals and build a new one: name, then add foods one by one. */
export default function SavedMealsPage() {
  const qc = useQueryClient();
  const saved = useSavedMeals();
  const shared = useSharedMeals();
  const ingredients = useIngredients([...(saved.data ?? []), ...(shared.data ?? [])].flatMap((m) => m.items.map((i) => i.ingredient)));
  // Trainers share their saved meals; never while working as one of their clients.
  const myClients = useMyClients();
  const acting = useActingAs();
  const clients = !acting && myClients.data?.length ? myClients.data : null;
  const assigned = useQuery({
    queryKey: ['assigned-diets'],
    queryFn: () => listAssigned(),
  });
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
    <div className="wide">
      <header className="topbar">
        <h1 className="sr-only">Alimentos</h1>
      </header>

      <div className="narrow">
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
              onFound={(ing) => {
                setFoodNote(null);
                void rememberFood(ing.id, 'scanned').then(() => qc.invalidateQueries({ queryKey: keys.myFoods }));
              }}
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
      </div>

      <MyFoods />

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
                <button
                  className="ghost small"
                  aria-label={`Quitar ${f.ingredient.name}`}
                  onClick={() => setFoods(foods.filter((_, j) => j !== i))}
                >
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

      <SavedMealsTable own={saved.data} shared={shared.data ?? []} ingredients={ingredients} clients={clients} />
      {(assigned.data?.length ?? 0) > 0 && (
        <>
          <h2 className="section-title">Dietas asignadas</h2>
          <section className="card datacard" aria-label="Dietas asignadas">
            <table className="datatable diets">
              <thead>
                <tr>
                  <th scope="col">Dieta</th>
                  <th scope="col">Fechas</th>
                  <th scope="col">Días</th>
                  <th scope="col" className="num">
                    Comidas
                  </th>
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {assigned.data!.map((d) => (
                  <tr key={d.id}>
                    <td className="food">
                      <span>
                        <strong>{d.name}</strong>
                        <span className="tags">
                          <span className={`pill status-${dietStatus(d.start, d.end)}`}>{STATUS[dietStatus(d.start, d.end)]}</span>
                        </span>
                      </span>
                    </td>
                    <td data-label="Fechas">{dayRange(d.start ?? '', d.end ?? '')}</td>
                    <td data-label="Días">{d.weekdays ? weekdaysText(d.weekdays) : 'Todos'}</td>
                    <td className="num" data-label="Comidas">
                      {d.meals.length}
                    </td>
                    <td className="actions">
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">Cada día de la dieta la verás en el Diario para marcar lo que comes.</p>
          </section>
        </>
      )}
    </div>
  );
}
