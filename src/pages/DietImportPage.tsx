import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getIngredient, searchIngredients, type Ingredient } from '../api/nutrition';
import { learn, loadLearned, saveImportedDiet, type Learned, type Lesson } from '../api/dietImport';
import { readDietDocument, type DraftDiet, type DraftFood } from '../lib/dietReport';
import { aliasKey, searchTerms, standardGrams, storeKey } from '../lib/dietMatch';
import { docxLines } from '../lib/docxText';
import { pdfLines } from '../lib/pdfText';
import { itemTotals } from '../lib/nutrients';
import { useActingAs } from '../hooks';

const r = Math.round;

interface Row {
  draft: DraftFood;
  include: boolean;
  ingredient: Ingredient | null;
  how: 'learned' | 'suggested' | 'picked' | 'none';
  /** Grams for g/ml rows; grams of one piece for 'ud' rows. Text, as typed. */
  amount: string;
  perUnit: string;
  /** Where perUnit came from: what the trainer taught, the food's own unit, or a usual weight. */
  perUnitFrom: 'learned' | 'food' | 'standard' | null;
}

/** For 'ud' rows: grams of one piece, best source first. */
function pieceGrams(draft: DraftFood, ing: Ingredient | null, learned: number | null): Pick<Row, 'perUnit' | 'perUnitFrom'> {
  if (draft.unit !== 'ud') return { perUnit: '', perUnitFrom: null };
  if (learned) return { perUnit: String(learned), perUnitFrom: 'learned' };
  const own = ing?.weight_units?.[0]?.gram;
  if (own) return { perUnit: String(own), perUnitFrom: 'food' };
  const usual = standardGrams(draft.food, draft.unitName);
  return usual ? { perUnit: String(usual), perUnitFrom: 'standard' } : { perUnit: '', perUnitFrom: null };
}

interface MealState {
  name: string;
  time: string;
  rows: Row[];
  notes: string[];
}

interface DietState {
  include: boolean;
  name: string;
  meals: MealState[];
  notes: string[];
}

const num = (s: string) => Number(s.replace(',', '.')) || 0;

export function rowGrams(row: Row): number {
  return row.draft.unit === 'ud' ? row.draft.amount * num(row.perUnit) : num(row.amount);
}

/** "PLAN NUTRICIONAL Volumen 1.docx" → "Volumen 1". */
export function baseName(file: string): string {
  const name = file
    .replace(/\.(docx?|pdf)$/i, '')
    .replace(/plan\s+nutricional/gi, '')
    .replace(/[_\s]+/g, ' ')
    .trim();
  return name || 'Dieta importada';
}

/** Fill each row with what was learned, or the first search result as a suggestion. */
async function prepare(diets: DraftDiet[], file: string, learned: Map<string, Learned>): Promise<DietState[]> {
  const cache = new Map<string, Promise<{ ing: Ingredient | null; how: Row['how']; perUnit: number | null }>>();
  const find = (food: string) => {
    const key = storeKey(aliasKey(food));
    if (!cache.has(key))
      cache.set(
        key,
        (async () => {
          const known = learned.get(key);
          if (known) {
            const ing = await getIngredient(known.ingredientId).catch(() => null);
            if (ing) return { ing, how: 'learned' as const, perUnit: known.gramsPerUnit };
          }
          for (const term of searchTerms(food)) {
            const found = await searchIngredients(term).catch(() => []);
            if (found.length) return { ing: found[0], how: 'suggested' as const, perUnit: null };
          }
          return { ing: null, how: 'none' as const, perUnit: null };
        })(),
      );
    return cache.get(key)!;
  };
  const base = baseName(file);
  return Promise.all(
    diets.map(async (d) => ({
      include: true,
      name: (d.label ? `${base} – ${d.label}` : base).slice(0, 80),
      notes: d.notes,
      meals: await Promise.all(
        d.meals.map(async (m) => ({
          name: m.name,
          time: m.time,
          notes: m.notes,
          rows: await Promise.all(
            m.foods.map(async (f): Promise<Row> => {
              const { ing, how, perUnit } = await find(f.food);
              return {
                draft: f,
                include: true,
                ingredient: ing,
                how,
                amount: f.unit === 'ud' ? '' : String(f.amount),
                ...pieceGrams(f, ing, perUnit),
              };
            }),
          ),
        })),
      ),
    })),
  );
}

function FoodSearch({ initial, onPick, onCancel }: { initial: string; onPick: (i: Ingredient) => void; onCancel: () => void }) {
  const [term, setTerm] = useState(initial);
  const [search, setSearch] = useState(initial);
  useEffect(() => {
    const t = setTimeout(() => setSearch(term), 300);
    return () => clearTimeout(t);
  }, [term]);
  const results = useQuery({
    queryKey: ['search', search],
    queryFn: () => searchIngredients(search),
    enabled: search.trim().length >= 2,
  });
  return (
    <div className="import-search">
      <label>
        Buscar alimento
        <input autoFocus value={term} onChange={(e) => setTerm(e.target.value)} />
      </label>
      {results.isFetching && <p className="muted small">Buscando…</p>}
      <ul className="results">
        {(results.data ?? []).slice(0, 8).map((ing) => (
          <li key={ing.id}>
            <button type="button" className="result" onClick={() => onPick(ing)}>
              <span>{ing.name}</span>
              <span className="muted small">
                {ing.brand ? `${ing.brand} · ` : ''}
                {r(Number(ing.energy))} kcal/100 g
              </span>
            </button>
          </li>
        ))}
      </ul>
      {results.data?.length === 0 && <p className="muted small">Sin resultados. Prueba con otra palabra.</p>}
      <button type="button" className="ghost small" onClick={onCancel}>
        Cancelar
      </button>
    </div>
  );
}

const HOW: Record<Row['how'], [string, string]> = {
  learned: ['✓ ya lo conoces', 'ok'],
  suggested: ['sugerido: compruébalo', 'warn'],
  picked: ['✓ elegido', 'ok'],
  none: ['elige el alimento', 'error'],
};

function RowEditor({ row, label, onChange }: { row: Row; label: string; onChange: (r: Partial<Row>) => void }) {
  const [searching, setSearching] = useState(false);
  const grams = rowGrams(row);
  const kcal = row.ingredient ? itemTotals({ amount: grams, weight_unit: null }, row.ingredient).energy : 0;
  const [howText, howClass] = HOW[row.how];
  const u = row.draft.unitName || 'unidad';
  return (
    <li className={row.include ? 'import-row' : 'import-row off'} aria-label={label}>
      <p className="muted small">
        «{row.draft.text}»
        {row.draft.alternatives.length > 0 && ` · en el documento también: ${row.draft.alternatives.join(', ')}`}
      </p>
      {searching ? (
        <FoodSearch
          initial={searchTerms(row.draft.food)[0] ?? row.draft.food}
          onCancel={() => setSearching(false)}
          onPick={(ing) => {
            setSearching(false);
            onChange({
              ingredient: ing,
              how: 'picked',
              // A food's own unit beats a usual weight; what the trainer typed or taught stays.
              ...(row.draft.unit === 'ud' && ing.weight_units?.[0] && row.perUnitFrom !== 'learned' && (row.perUnitFrom !== null || !row.perUnit)
                ? { perUnit: String(ing.weight_units[0].gram), perUnitFrom: 'food' as const }
                : {}),
            });
          }}
        />
      ) : (
        <div className="row import-food">
          <span>
            <strong>{row.ingredient?.name ?? row.draft.food}</strong> <span className={`small ${howClass}`}>{howText}</span>
          </span>
          <button type="button" className="ghost small" onClick={() => setSearching(true)}>
            Cambiar
          </button>
        </div>
      )}
      <div className="row import-amount">
        {row.draft.unit === 'ud' ? (
          <label>
            {row.draft.amount} × {u}, gramos por {u}
            <input
              inputMode="decimal"
              value={row.perUnit}
              onChange={(e) => onChange({ perUnit: e.target.value, perUnitFrom: null })}
              aria-label={`Gramos por ${u}`}
            />
            {row.perUnitFrom === 'standard' && <span className="warn sub">peso habitual: compruébalo</span>}
          </label>
        ) : (
          <label>
            {row.draft.unit === 'ml' ? 'Mililitros (≈ gramos)' : 'Gramos'}
            <input inputMode="decimal" value={row.amount} onChange={(e) => onChange({ amount: e.target.value })} aria-label="Gramos" />
          </label>
        )}
        <span className="muted small">
          {r(grams)} g · {r(kcal)} kcal
        </span>
        <label className="inline small">
          <input type="checkbox" checked={row.include} onChange={(e) => onChange({ include: e.target.checked })} /> Incluir
        </label>
      </div>
    </li>
  );
}

/** Problems that stop saving, in plain words. */
export function pending(diets: DietState[]): number {
  return diets
    .filter((d) => d.include)
    .flatMap((d) => d.meals.flatMap((m) => m.rows))
    .filter((row) => row.include && (!row.ingredient || !(rowGrams(row) > 0))).length;
}

/**
 * Import a trainer's diet from a Word (.docx) or PDF document. The file is read
 * on the device; plain rules find meals and foods; every row is shown for the
 * trainer to check, and nothing is saved until they confirm. Their choices are
 * remembered for the next import.
 */
export default function DietImportPage() {
  const acting = useActingAs();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const learned = useQuery({ queryKey: ['diet-learned'], queryFn: loadLearned, enabled: !acting, staleTime: 0 });
  const [state, setState] = useState<'idle' | 'reading' | 'none' | 'error' | 'saving' | 'save-error'>('idle');
  const [why, setWhy] = useState('');
  const [diets, setDiets] = useState<DietState[] | null>(null);

  if (acting)
    return (
      <section className="card">
        <p className="muted">Las dietas se importan a tu biblioteca. Pulsa «Volver a mi cuenta» arriba.</p>
      </section>
    );

  async function read(file: File) {
    setState('reading');
    setDiets(null);
    // A new document starts a fresh import: names saved by an earlier attempt
    // must not make the new file's diets skip silently.
    savedNames.current.clear();
    try {
      const lines = /\.pdf$/i.test(file.name) || file.type === 'application/pdf' ? await pdfLines(file) : await docxLines(file);
      const found = readDietDocument(lines);
      if (!found.length) return setState('none');
      const known = learned.data ?? (await loadLearned().catch(() => new Map<string, Learned>()));
      setDiets(await prepare(found, file.name, known));
      setState('idle');
    } catch (e) {
      setWhy(e instanceof Error ? e.message : String(e));
      setState('error');
    }
  }

  const setDiet = (di: number, p: Partial<DietState>) => setDiets((ds) => ds!.map((d, i) => (i === di ? { ...d, ...p } : d)));
  const setMeal = (di: number, mi: number, p: Partial<MealState>) =>
    setDiets((ds) => ds!.map((d, i) => (i !== di ? d : { ...d, meals: d.meals.map((m, j) => (j === mi ? { ...m, ...p } : m)) })));
  const setRow = (di: number, mi: number, ri: number, p: Partial<Row>) =>
    setDiets((ds) =>
      ds!.map((d, i) =>
        i !== di
          ? d
          : { ...d, meals: d.meals.map((m, j) => (j !== mi ? m : { ...m, rows: m.rows.map((row, k) => (k === ri ? { ...row, ...p } : row)) })) },
      ),
    );

  const left = diets ? pending(diets) : 0;
  const chosen = (diets ?? []).filter((d) => d.include && d.name.trim());

  // Diets a failed attempt already sent: «Guardar» then skips them instead
  // of duplicating them on the server.
  const savedNames = useRef(new Set<string>());
  async function save() {
    if (!diets) return;
    setState('saving');
    // Names saved by an *earlier* attempt. Checking against a snapshot means a
    // batch containing two diets with the same name saves both: only a diet
    // saved before this run is skipped.
    const savedBefore = new Set(savedNames.current);
    try {
      const lessons: Lesson[] = [];
      for (const d of chosen) {
        // The choices are remembered for every chosen diet, including one
        // that an earlier attempt already saved.
        for (const m of d.meals)
          for (const row of m.rows)
            if (row.include && row.ingredient)
              lessons.push({
                key: aliasKey(row.draft.food),
                ingredientId: row.ingredient.id,
                gramsPerUnit: row.draft.unit === 'ud' ? num(row.perUnit) || null : null,
              });
        if (savedBefore.has(d.name)) continue;
        await saveImportedDiet({
          name: d.name,
          meals: d.meals.map((m) => ({
            name: m.name,
            time: m.time,
            foods: m.rows
              .filter((row) => row.include && row.ingredient)
              .map((row) => ({ ingredientId: row.ingredient!.id, grams: rowGrams(row) })),
          })),
        });
        savedNames.current.add(d.name);
      }
      // The diets are saved; a failure to remember the choices must not undo that.
      await learn(lessons, learned.data ?? new Map()).catch(() => undefined);
      await Promise.all([qc.invalidateQueries({ queryKey: ['diet-library'] }), qc.invalidateQueries({ queryKey: ['diet-learned'] })]);
      navigate('/dietas', {
        state: { notice: `${chosen.length === 1 ? 'Dieta importada' : `${chosen.length} dietas importadas`}: ${chosen.map((d) => `«${d.name.trim()}»`).join(', ')}.` },
      });
    } catch {
      setState('save-error');
    }
  }

  return (
    <>
      <header className="topbar">
        <button className="ghost" onClick={() => navigate('/dietas')} aria-label="Volver">
          ‹
        </button>
        <h1 className="day">Importar dieta</h1>
      </header>
      <section className="card">
        <label className="button-link small">
          {state === 'reading' ? 'Leyendo…' : '📄 Elegir documento (Word .docx o PDF)'}
          <input
            type="file"
            accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            aria-label="Elegir documento"
            disabled={state === 'reading' || state === 'saving'}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void read(f);
              e.target.value = '';
            }}
          />
        </label>
        <p className="muted sub">
          El documento se lee en tu dispositivo: no se sube a ningún sitio. Nada se guarda hasta que pulses «Guardar». Los .doc
          antiguos, guárdalos antes como .docx o PDF.
        </p>
        {state === 'none' && (
          <p className="muted small" role="status">
            No he encontrado comidas con alimentos y cantidades («COMIDA 1», «200gr de pollo»…). Puedes crear la dieta a mano.
          </p>
        )}
        {state === 'error' && (
          <p className="error small">
            No se pudo leer el documento.{why && <span className="muted sub"> ({why})</span>}
          </p>
        )}
      </section>

      {diets && (
        <>
          <p className="notice small" role="status">
            {diets.length === 1 ? 'He encontrado 1 dieta' : `He encontrado ${diets.length} dietas`}. Revisa cada alimento y su cantidad
            con el documento. Lo que elijas se recordará para la próxima vez.
          </p>
          {diets.map((d, di) => {
            const kcal = d.meals
              .flatMap((m) => m.rows)
              .filter((row) => row.include && row.ingredient)
              .reduce((t, row) => t + itemTotals({ amount: rowGrams(row), weight_unit: null }, row.ingredient!).energy, 0);
            return (
              <section key={di} className="card" aria-label={`Dieta ${di + 1}`}>
                <label className="inline">
                  <input type="checkbox" checked={d.include} onChange={(e) => setDiet(di, { include: e.target.checked })} /> Importar esta dieta
                </label>
                <label>
                  Nombre en tu biblioteca
                  <input value={d.name} maxLength={80} onChange={(e) => setDiet(di, { name: e.target.value })} />
                </label>
                <p className="muted small">
                  Quita el nombre del cliente si lo lleva: la biblioteca es para plantillas. Total: {r(kcal)} kcal/día.
                </p>
                {d.include &&
                  d.meals.map((m, mi) => (
                    <fieldset key={mi} className="plain import-meal" aria-label={m.name}>
                      <div className="row">
                        <label>
                          Comida
                          <input value={m.name} maxLength={25} onChange={(e) => setMeal(di, mi, { name: e.target.value })} />
                        </label>
                        <label>
                          Hora
                          <input type="time" value={m.time} onChange={(e) => setMeal(di, mi, { time: e.target.value })} />
                        </label>
                      </div>
                      <ul className="plain-list import-rows">
                        {m.rows.map((row, ri) => (
                          <RowEditor key={ri} row={row} label={`${m.name}: ${row.draft.text}`} onChange={(p) => setRow(di, mi, ri, p)} />
                        ))}
                      </ul>
                      {m.notes.length > 0 && <p className="muted sub">No se importa: {m.notes.join(' · ')}</p>}
                    </fieldset>
                  ))}
                {d.include && d.notes.length > 0 && (
                  <details>
                    <summary className="small">Suplementos y observaciones del documento (no se importan)</summary>
                    <ul className="plain-list small">
                      {d.notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            );
          })}
          {left > 0 && (
            <p className="warn small" role="note">
              Falta{left === 1 ? '' : 'n'} {left} alimento{left === 1 ? '' : 's'} por elegir o sin gramos. Complétalo o desmarca «Incluir».
            </p>
          )}
          {state === 'save-error' && <p className="error small">No se pudo guardar. Inténtalo otra vez.</p>}
          <button type="button" onClick={() => void save()} disabled={left > 0 || chosen.length === 0 || state === 'saving'}>
            {state === 'saving' ? 'Guardando…' : chosen.length > 1 ? `Guardar ${chosen.length} dietas` : 'Guardar dieta'}
          </button>
        </>
      )}
    </>
  );
}
