import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { findByBarcode, searchIngredients, type Ingredient } from '../api/nutrition';
import BarcodeScanner, { cameraScanSupported } from './BarcodeScanner';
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
  const [barcode, setBarcode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [miss, setMiss] = useState<string | null>(null);
  // The code being looked up, and a lookup that failed (network, server busy).
  const [looking, setLooking] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // null: not creating; otherwise the barcode to prefill ('' for none).
  const [creating, setCreating] = useState<string | null>(null);

  const results = useQuery({
    queryKey: ['search', search],
    queryFn: () => searchIngredients(search),
    enabled: search.trim().length >= 2,
  });

  const lookup = useCallback(
    async (code: string) => {
      const clean = code.trim();
      setScanning(false);
      setMiss(null);
      setFailed(null);
      setLooking(clean);
      try {
        // The server tries its own foods, then Open Food Facts, then USDA.
        const found = await findByBarcode(clean);
        if (found) onPick(found);
        else setMiss(clean);
      } catch {
        setFailed(clean);
      } finally {
        setLooking(null);
      }
    },
    [onPick],
  );

  function onBarcodeSubmit(e: FormEvent) {
    e.preventDefault();
    if (barcode.trim() && !looking) void lookup(barcode);
  }

  if (creating !== null) {
    return <IngredientForm code={creating} onCreated={onPick} onCancel={() => setCreating(null)} />;
  }

  return (
    <>
      <section className="card">
        <form onSubmit={onBarcodeSubmit} className="row">
          <label className="grow">
            Código de barras
            <input inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value)} />
          </label>
          <button type="submit" disabled={!!looking}>
            Buscar
          </button>
          {cameraScanSupported() && (
            <button type="button" onClick={() => setScanning(true)}>
              📷 Escanear
            </button>
          )}
        </form>
        {!cameraScanSupported() && (
          <p className="muted small">Este navegador no puede escanear con la cámara: escribe el código.</p>
        )}
        {scanning && <BarcodeScanner onCode={(c) => void lookup(c)} onClose={() => setScanning(false)} />}
        {looking && (
          <p className="muted" role="status">
            Buscando {looking} en nuestros alimentos y en bases de datos públicas…
          </p>
        )}
        {failed && (
          <p className="error" role="alert">
            No se pudo buscar el código {failed}. Revisa la conexión.{' '}
            <button type="button" className="ghost small" onClick={() => void lookup(failed)}>
              Reintentar
            </button>
          </p>
        )}
        {miss && (
          <>
            <p className="error" role="alert">
              No encontramos el código {miss} en nuestros alimentos ni en las bases de datos públicas. Búscalo por nombre o créalo.
            </p>
            <button type="button" className="ghost" onClick={() => setCreating(miss)}>
              + Crear alimento con este código
            </button>
          </>
        )}
      </section>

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
