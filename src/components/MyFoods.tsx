import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getFoodShares, listMyFoods, removeFromMyFoods, setFoodShares, type FoodOrigin, type MyFood } from '../api/library';
import ShareWithClients from './ShareWithClients';
import type { Ingredient } from '../api/nutrition';
import { keys, useActingAs, useMyClients } from '../hooks';

type Show = FoodOrigin | '' | 'shared';

const ORIGINS: { value: Show; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'created', label: 'Creados' },
  { value: 'scanned', label: 'Escaneados' },
  { value: 'logged', label: 'Del diario' },
  { value: 'shared', label: 'Compartidos' },
];

const ORIGIN_TAG: Record<FoodOrigin, string> = {
  created: 'Creado',
  scanned: 'Escaneado',
  logged: 'Del diario',
};

const PAGE_SIZES = [10, 25, 50];

type Value = string | number | null | undefined;

/** Grams per 100 g with at most one decimal, or a dash when the food lacks it. */
export function g100(v: Value): string {
  if (v === null || v === undefined || v === '') return '—';
  return Number(v).toLocaleString('es-ES', { maximumFractionDigits: 1 });
}

/** Salt on Spanish labels is sodium × 2.5; wger stores sodium. */
function salt(v: Value): Value {
  return v === null || v === undefined || v === '' ? v : Number(v) * 2.5;
}

/** The nutrient columns, all per 100 g. */
const COLUMNS: {
  label: string;
  title: string;
  value: (i: Ingredient) => string;
}[] = [
  {
    label: 'kcal',
    title: 'Calorías',
    value: (i) => String(Math.round(Number(i.energy))),
  },
  { label: 'Prot.', title: 'Proteínas (g)', value: (i) => g100(i.protein) },
  {
    label: 'Hidr.',
    title: 'Hidratos (g)',
    value: (i) => g100(i.carbohydrates),
  },
  {
    label: 'Azúc.',
    title: 'de ellos azúcares (g)',
    value: (i) => g100(i.carbohydrates_sugar),
  },
  { label: 'Grasa', title: 'Grasas (g)', value: (i) => g100(i.fat) },
  {
    label: 'Sat.',
    title: 'de ellas saturadas (g)',
    value: (i) => g100(i.fat_saturated),
  },
  { label: 'Fibra', title: 'Fibra (g)', value: (i) => g100(i.fiber) },
  { label: 'Sal', title: 'Sal (g)', value: (i) => g100(salt(i.sodium)) },
];

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Product photo, or the food's initial when it has none. */
export function FoodThumb({ ingredient }: { ingredient: Ingredient }) {
  const src = ingredient.thumbnails?.small ?? ingredient.image?.image;
  if (src) return <img className="thumb" src={src} alt="" loading="lazy" />;
  return (
    <span className="thumb" aria-hidden="true">
      {ingredient.name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function Row({ food, onRemove, onShare, busy }: { food: MyFood; onRemove: () => void; onShare?: () => void; busy: boolean }) {
  const ing = food.ingredient_info;
  const [open, setOpen] = useState(false);
  return (
    <tr>
      <td className="food">
        <FoodThumb ingredient={ing} />
        <span>
          <strong>{ing.name}</strong>
          <span className="tags">
            {ing.brand && <span className="pill">{ing.brand}</span>}
            {food.added_by_name ? (
              <span className="pill shared">Añadido por {food.added_by_name}</span>
            ) : (
              <span className={`pill origin-${food.origin}`}>{ORIGIN_TAG[food.origin]}</span>
            )}
          </span>
        </span>
      </td>
      {COLUMNS.map((c) => (
        <td key={c.label} className="num" data-label={c.label}>
          {c.value(ing)}
        </td>
      ))}
      <td className="actions">
        <button className="ghost small" aria-label={`Opciones de ${ing.name}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          ⋯
        </button>
        {open && (
          <div className="menu" role="menu">
            {onShare && (
              <button
                role="menuitem"
                className="ghost small"
                onClick={() => {
                  setOpen(false);
                  onShare();
                }}
              >
                Compartir con clientes…
              </button>
            )}
            <button
              role="menuitem"
              className="ghost small"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                onRemove();
              }}
            >
              Quitar de mis alimentos
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

/**
 * The user's own foods (created, scanned or eaten), searchable, with their
 * values per 100 g. A table on wide screens, one card per food on a phone.
 */
export default function MyFoods() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [origin, setOrigin] = useState<Show>('');
  const [size, setSize] = useState(PAGE_SIZES[0]);
  const [pageNo, setPageNo] = useState(0);
  const term = useDebounced(search);
  const [sharing, setSharing] = useState<MyFood | null>(null);
  // Trainers share their foods; never while working as one of their clients.
  const myClients = useMyClients();
  const acting = useActingAs();
  const clients = !acting && myClients.data?.length ? myClients.data : null;

  // A new search or filter starts again from the first page.
  useEffect(() => setPageNo(0), [term, origin, size]);

  const q = {
    search: term,
    ...(origin === 'shared' ? { shared: true } : { origin }),
    limit: size,
    offset: pageNo * size,
  };
  const foods = useQuery({
    queryKey: [...keys.myFoods, q],
    queryFn: () => listMyFoods(q),
    placeholderData: keepPreviousData,
  });
  const remove = useMutation({
    mutationFn: removeFromMyFoods,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.myFoods }),
  });

  if (foods.data === null) return null; // Plain wger: no personal list.

  const count = foods.data?.count ?? 0;
  const rows = foods.data?.results ?? [];
  const filtered = term.trim() !== '' || origin !== '';
  const first = count === 0 ? 0 : pageNo * size + 1;
  const last = Math.min(count, (pageNo + 1) * size);

  return (
    <>
      <h2 className="section-title">Mis alimentos</h2>
      <section className="card datacard" aria-label="Mis alimentos">
        <div className="toolbar">
          <input
            type="search"
            aria-label="Buscar en mis alimentos"
            placeholder="Buscar en mis alimentos…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select aria-label="Mostrar" value={origin} onChange={(e) => setOrigin(e.target.value as Show)}>
            {ORIGINS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        {sharing && clients && (
          <ShareWithClients
            key={sharing.id}
            name={sharing.ingredient_info.name}
            hint="Solo lo verán los clientes que marques, en su lista de alimentos."
            clients={clients}
            queryKey={[...keys.myFoods, 'share', sharing.id]}
            load={() => getFoodShares(sharing.id)}
            save={(ids) => setFoodShares(sharing.id, ids)}
            invalidate={keys.myFoods}
            onClose={() => setSharing(null)}
          />
        )}

        {foods.isError && <p className="error">No se pudo cargar la lista.</p>}
        {foods.isSuccess && count === 0 && (
          <p className="muted">
            {filtered
              ? 'Ningún alimento coincide con la búsqueda.'
              : 'Aún no tienes alimentos aquí. Los que crees, escanees o apuntes en el Diario aparecerán en esta lista.'}
          </p>
        )}

        {rows.length > 0 && (
          <>
            <p className="muted sub per100">Valores por 100 g</p>
            <table className="datatable foods">
              <thead>
                <tr>
                  <th scope="col">Alimento</th>
                  {COLUMNS.map((c) => (
                    <th key={c.label} scope="col" className="num" title={c.title}>
                      {c.label}
                    </th>
                  ))}
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f) => (
                  <Row
                    key={f.id}
                    food={f}
                    busy={remove.isPending}
                    onRemove={() => remove.mutate(f.id)}
                    onShare={clients ? () => setSharing(f) : undefined}
                  />
                ))}
              </tbody>
            </table>
          </>
        )}
        {remove.isError && <p className="error">No se pudo quitar.</p>}

        {count > 0 && (
          <div className="pager">
            <label className="inline">
              Filas
              <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <span className="muted small" aria-live="polite">
              {first}–{last} de {count}
            </span>
            <span className="row">
              <button className="ghost small" aria-label="Página anterior" disabled={pageNo === 0} onClick={() => setPageNo(pageNo - 1)}>
                ‹
              </button>
              <button className="ghost small" aria-label="Página siguiente" disabled={last >= count} onClick={() => setPageNo(pageNo + 1)}>
                ›
              </button>
            </span>
          </div>
        )}
      </section>
    </>
  );
}
