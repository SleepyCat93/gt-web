import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { searchIngredients, type Ingredient } from '../api/nutrition';
import BarcodeLookup from './BarcodeLookup';
import IngredientForm from './IngredientForm';

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Barcode (typed or camera) and name search; calls onPick with the chosen food. */
export default function FoodPicker({ onPick }: { onPick: (ing: Ingredient) => void }) {
  const [term, setTerm] = useState('');
  const search = useDebounced(term);
  // null: not creating; otherwise the barcode to prefill ('' for none).
  const [creating, setCreating] = useState<string | null>(null);

  const results = useQuery({
    queryKey: ['search', search],
    queryFn: () => searchIngredients(search),
    enabled: search.trim().length >= 2,
  });

  if (creating !== null) {
    return <IngredientForm code={creating} onCreated={onPick} onCancel={() => setCreating(null)} />;
  }

  return (
    <>
      <BarcodeLookup onFound={onPick} onCreate={setCreating} />

      <section className="card">
        <label>
          Buscar alimento
          <input placeholder="p. ej. yogur natural" value={term} onChange={(e) => setTerm(e.target.value)} />
        </label>
        {results.isFetching && <p className="muted">Buscando…</p>}
        {results.isError && !results.isFetching && (
          <p className="error" role="alert">
            La búsqueda falló ({results.error.message}).{' '}
            <button type="button" className="ghost small" onClick={() => void results.refetch()}>
              Reintentar
            </button>
          </p>
        )}
        <ul className="results">
          {(results.data ?? []).map((ing) => (
            <li key={ing.id}>
              <button className="result" onClick={() => onPick(ing)}>
                <span>{ing.name}</span>
                <span className="muted small">
                  {ing.brand ? `${ing.brand} · ` : ''}
                  {Math.round(Number(ing.energy))} kcal/100 g
                </span>
              </button>
            </li>
          ))}
        </ul>
        {results.data && results.data.length === 0 && <p className="muted">Sin resultados.</p>}
        <button type="button" className="add" onClick={() => setCreating('')}>
          + Crear un alimento nuevo
        </button>
      </section>
    </>
  );
}
