import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { createIngredient, type Ingredient, type NewIngredient } from '../api/nutrition';
import { rememberFood } from '../api/library';
import { keys } from '../hooks';

type Field = keyof NewIngredient;

const NUMBERS: { key: Field; label: string; required?: boolean }[] = [
  { key: 'energy', label: 'Calorías (kcal)', required: true },
  { key: 'protein', label: 'Proteínas (g)', required: true },
  { key: 'carbohydrates', label: 'Hidratos (g)', required: true },
  { key: 'carbohydrates_sugar', label: 'de ellos azúcares (g)' },
  { key: 'fat', label: 'Grasas (g)', required: true },
  { key: 'fat_saturated', label: 'de ellas saturadas (g)' },
  { key: 'fiber', label: 'Fibra (g)' },
  { key: 'sodium', label: 'Sodio (g)' },
];

/** Parse a number typed with a comma or a dot; undefined when empty. */
function num(v: string): number | undefined {
  const t = v.trim().replace(',', '.');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** The same checks the server makes, so the user sees them before sending. */
export function checkIngredient(f: Partial<Record<Field, number | string | undefined>>): string | null {
  if (String(f.name ?? '').trim().length < 3) return 'El nombre necesita al menos 3 letras.';
  for (const { key, label, required } of NUMBERS) {
    const v = f[key] as number | undefined;
    if (v === undefined) {
      if (required) return `Falta: ${label}.`;
      continue;
    }
    if (Number.isNaN(v) || v < 0) return `${label}: escribe un número positivo.`;
    if (key !== 'energy' && v > 100) return `${label}: no puede pasar de 100 g.`;
  }
  const n = (k: Field) => (f[k] as number | undefined) ?? 0;
  if (n('protein') + n('carbohydrates') + n('fat') + n('fiber') > 100)
    return 'Proteínas, hidratos, grasas y fibra suman más de 100 g.';
  if (n('carbohydrates_sugar') > n('carbohydrates')) return 'Los azúcares no pueden ser más que los hidratos.';
  if (n('fat_saturated') > n('fat')) return 'Las saturadas no pueden ser más que las grasas.';
  return null;
}

function serverMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 405) return 'El servidor no tiene activado crear alimentos. Pídeselo a tu entrenador.';
    if (err.status === 403) return 'Tu cuenta no puede crear alimentos.';
    if (err.status === 400 && err.body && typeof err.body === 'object') {
      const first = Object.values(err.body as Record<string, unknown>).flat()[0];
      if (typeof first === 'string') return `El servidor no lo aceptó: ${first}`;
    }
  }
  return 'No se pudo guardar el alimento.';
}

/** Form to add a new food, with values per 100 g. */
export default function IngredientForm({
  code = '',
  onCreated,
  onCancel,
}: {
  code?: string;
  onCreated: (ing: Ingredient) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState<Record<string, string>>({ code });
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setText((t) => ({ ...t, [k]: e.target.value }));

  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: async (input: NewIngredient) => {
      const ing = await createIngredient(input);
      // Foods typed in by the user go to their own list as well, without
      // blocking the confirmation on that convenience call.
      void rememberFood(ing.id, 'created');
      return ing;
    },
    onSuccess: (ing) => {
      void qc.invalidateQueries({ queryKey: keys.myFoods });
      onCreated(ing);
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const values: Partial<Record<Field, number | string | undefined>> = {
      name: (text.name ?? '').trim(),
      brand: (text.brand ?? '').trim() || undefined,
      code: (text.code ?? '').trim() || undefined,
    };
    for (const { key } of NUMBERS) values[key] = num(text[key] ?? '');
    const bad = checkIngredient(values);
    setProblem(bad);
    if (!bad) save.mutate({ ...values, energy: Math.round(values.energy as number) } as NewIngredient);
  }

  return (
    <form className="card" aria-label="Nuevo alimento" onSubmit={onSubmit} noValidate>
      <h2>Nuevo alimento</h2>
      <p className="muted small">Valores por 100 g, como en la etiqueta. Lo verán todos los usuarios de este servidor.</p>
      <label>
        Nombre
        <input value={text.name ?? ''} onChange={set('name')} placeholder="p. ej. Pan integral" />
      </label>
      <div className="row">
        <label>
          Marca
          <input value={text.brand ?? ''} onChange={set('brand')} />
        </label>
        <label>
          Código de barras
          <input inputMode="numeric" value={text.code ?? ''} onChange={set('code')} />
        </label>
      </div>
      <div className="nutrients">
        {NUMBERS.map(({ key, label }) => (
          <label key={key}>
            {label}
            <input inputMode="decimal" value={text[key] ?? ''} onChange={set(key)} />
          </label>
        ))}
      </div>
      {(problem || save.isError) && (
        <p className="error" role="alert">
          {problem ?? serverMessage(save.error)}
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={save.isPending}>
          Guardar alimento
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
