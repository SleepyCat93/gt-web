import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createSavedMeal, deleteSavedMeal, type Ingredient, type SavedMeal } from '../api/nutrition';
import { getMealShares, setMealShares, type SharedMeal } from '../api/sharedMeals';
import type { Client } from '../api/coach';
import { keys } from '../hooks';
import { itemTotals, sum } from '../lib/nutrients';
import { g100 } from './MyFoods';
import ShareWithClients from './ShareWithClients';

/** «3 alimentos: avena, leche, plátano». */
function savedMealFoods(meal: SavedMeal, ingredients: Map<number, Ingredient>): string {
  const names = meal.items.map((i) => ingredients.get(i.ingredient)?.name ?? '…');
  return `${meal.items.length} alimento${meal.items.length === 1 ? '' : 's'}: ${names.join(', ')}`;
}

/**
 * The user's saved meals, then the ones of others they can see: their
 * clients' (for a trainer) or the ones their trainer shares. Those are read
 * only; «Guardar en mis comidas» makes a copy of one's own.
 */
export default function SavedMealsTable({
  own,
  shared,
  ingredients,
  clients,
}: {
  own: SavedMeal[] | undefined;
  shared: SharedMeal[];
  ingredients: Map<number, Ingredient>;
  /** The trainer's clients, to share with; null for other users or while acting. */
  clients: Client[] | null;
}) {
  const qc = useQueryClient();
  // Two taps to delete (no browser dialog: some embedded browsers block it).
  const [confirming, setConfirming] = useState<string | null>(null);
  const [sharing, setSharing] = useState<SavedMeal | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: deleteSavedMeal,
    onSuccess: () => {
      setCopied(null);
      return qc.invalidateQueries({ queryKey: keys.saved });
    },
  });
  const copy = useMutation({
    mutationFn: (m: SharedMeal) =>
      createSavedMeal(
        m.name,
        m.items.map((i) => ({ ingredientId: i.ingredient, amount: Number(i.amount), weightUnitId: i.weight_unit })),
      ),
    onSuccess: (m) => {
      setCopied(`«${m.name}» guardada en tus comidas.`);
      return qc.invalidateQueries({ queryKey: keys.saved });
    },
  });

  const rows: (SavedMeal | SharedMeal)[] = [...(own ?? []), ...shared];
  const isShared = (m: SavedMeal | SharedMeal): m is SharedMeal => 'owner_name' in m;

  return (
    <section className="card datacard" aria-label="Comidas guardadas">
      {sharing && clients && (
        <ShareWithClients
          key={sharing.id}
          name={sharing.name}
          hint="Solo la verán los clientes que marques, para apuntarla en su diario."
          clients={clients}
          queryKey={['meal-share', sharing.id]}
          load={() => getMealShares(sharing.id)}
          save={(ids) => setMealShares(sharing.id, ids)}
          invalidate={keys.sharedMeals}
          onClose={() => setSharing(null)}
        />
      )}
      {copied && (
        <p className="muted" role="status">
          {copied}
        </p>
      )}
      {own !== undefined && rows.length === 0 && <p className="muted">Aún no hay comidas guardadas.</p>}
      {rows.length > 0 && (
        <table className="datatable meals">
          <thead>
            <tr>
              <th scope="col">Comida</th>
              <th scope="col" className="num">
                kcal
              </th>
              <th scope="col" className="num">
                Prot.
              </th>
              <th scope="col" className="num">
                Hidr.
              </th>
              <th scope="col" className="num">
                Grasa
              </th>
              <th scope="col">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const t = sum(s.items.map((i) => itemTotals(i, ingredients.get(i.ingredient))));
              return (
                <tr key={s.id}>
                  <td className="food">
                    <span>
                      <strong>{s.name}</strong>
                      {isShared(s) && (
                        <span className="tags">
                          <span className="pill shared">Añadido por {s.owner_name}</span>
                        </span>
                      )}
                      <span className="muted sub">{savedMealFoods(s, ingredients)}</span>
                    </span>
                  </td>
                  <td className="num" data-label="kcal">
                    {Math.round(t.energy)}
                  </td>
                  <td className="num" data-label="Prot.">
                    {g100(t.protein)}
                  </td>
                  <td className="num" data-label="Hidr.">
                    {g100(t.carbohydrates)}
                  </td>
                  <td className="num" data-label="Grasa">
                    {g100(t.fat)}
                  </td>
                  <td className="actions">
                    {isShared(s) ? (
                      <button
                        className="ghost small"
                        aria-label={`Guardar ${s.name} en mis comidas`}
                        title="Guardar en mis comidas"
                        disabled={copy.isPending}
                        onClick={() => {
                          setCopied(null);
                          copy.mutate(s);
                        }}
                      >
                        ＋
                      </button>
                    ) : confirming === s.id ? (
                      <span className="row">
                        <button className="small danger" onClick={() => remove.mutate(s.id)} disabled={remove.isPending}>
                          Borrar
                        </button>
                        <button className="ghost small" onClick={() => setConfirming(null)}>
                          No
                        </button>
                      </span>
                    ) : (
                      <span className="row">
                        {clients && (
                          <button className="small" aria-label={`Compartir ${s.name}`} title="Compartir con clientes" onClick={() => setSharing(s)}>
                            Compartir
                          </button>
                        )}
                        <button className="ghost small" aria-label={`Borrar ${s.name}`} onClick={() => setConfirming(s.id)}>
                          ✕
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {copy.isError && <p className="error">No se pudo guardar la copia.</p>}
    </section>
  );
}
