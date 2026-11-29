import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addLogItem, findByBarcode, searchIngredients, type Ingredient } from '../api/nutrition';
import { keys, useDiary } from '../hooks';
import BarcodeScanner, { cameraScanSupported } from '../components/BarcodeScanner';
import { itemTotals } from '../lib/nutrients';

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function AddFoodPage() {
  const { day = '', mealId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const diary = useDiary();
  const meal = diary.data?.meals.find((m) => String(m.id) === mealId);

  const [term, setTerm] = useState('');
  const search = useDebounced(term);
  const [barcode, setBarcode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [barcodeMiss, setBarcodeMiss] = useState<string | null>(null);
  const [picked, setPicked] = useState<Ingredient | null>(null);
  const [amount, setAmount] = useState('100');
  const [unitId, setUnitId] = useState<number | null>(null);

  const results = useQuery({
    queryKey: ['search', search],
    queryFn: () => searchIngredients(search),
    enabled: search.trim().length >= 2,
  });

  const lookup = useCallback(async (code: string) => {
    setScanning(false);
    setBarcodeMiss(null);
    const found = await findByBarcode(code);
    if (found) choose(found);
    else setBarcodeMiss(code);
  }, []);

  function choose(ing: Ingredient) {
    setPicked(ing);
    const unit = ing.weight_units?.[0];
    setUnitId(unit ? unit.id : null);
    setAmount(unit ? '1' : '100');
  }

  const save = useMutation({
    mutationFn: () =>
      addLogItem({
        planId: diary.data!.planId,
        mealId,
        mealTime: meal?.time ?? null,
        ingredientId: picked!.id,
        amount: Number(amount.replace(',', '.')),
        weightUnitId: unitId,
        day,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.day(diary.data!.planId, day) });
      navigate(day ? `/?day=${day}` : '/');
    },
  });

  function onBarcodeSubmit(e: FormEvent) {
    e.preventDefault();
    if (barcode.trim()) void lookup(barcode);
  }

  if (picked) {
    const preview = itemTotals({ amount: Number(amount.replace(',', '.')) || 0, weight_unit: unitId }, picked);
    return (
      <section className="card">
        <button className="ghost small" onClick={() => setPicked(null)}>
          ‹ Volver
        </button>
        <h1>{picked.name}</h1>
        {picked.brand && <p className="muted">{picked.brand}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="row">
            <label>
              Cantidad
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </label>
            <label>
              Unidad
              <select
                value={unitId ?? ''}
                onChange={(e) => setUnitId(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">gramos</option>
                {picked.weight_units?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.gram} g)
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p data-testid="preview-kcal">
            {Math.round(preview.energy)} kcal · P {Math.round(preview.protein)} g · H{' '}
            {Math.round(preview.carbohydrates)} g · G {Math.round(preview.fat)} g
          </p>
          {save.isError && <p className="error">No se pudo guardar.</p>}
          <button type="submit" disabled={save.isPending || !diary.data}>
            Añadir a {meal?.name ?? 'la comida'}
          </button>
        </form>
      </section>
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

      <section className="card">
        <form onSubmit={onBarcodeSubmit} className="row">
          <label className="grow">
            Código de barras
            <input inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value)} />
          </label>
          <button type="submit">Buscar</button>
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
        {barcodeMiss && (
          <p className="error" role="alert">
            No encontramos el código {barcodeMiss}. Búscalo por nombre.
          </p>
        )}
      </section>

      <section className="card">
        <label>
          Buscar alimento
          <input
            autoFocus
            placeholder="p. ej. yogur natural"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
        {results.isFetching && <p className="muted">Buscando…</p>}
        <ul className="results">
          {(results.data ?? []).map((ing) => (
            <li key={ing.id}>
              <button className="result" onClick={() => choose(ing)}>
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
      </section>
    </>
  );
}
