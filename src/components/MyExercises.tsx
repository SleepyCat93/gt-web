import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CATEGORIES,
  addToMyExercises,
  categoryName,
  equipmentName,
  exerciseName,
  getExerciseShares,
  listMyExercises,
  muscleName,
  removeFromMyExercises,
  setExerciseShares,
  type ExerciseOrigin,
  type MyExercise,
} from '../api/exerciseLibrary';
import { searchExercises } from '../api/training';
import { spanishLanguageId } from '../api/language';
import ShareWithClients from './ShareWithClients';
import ShareWithTrainers from './ShareWithTrainers';
import NewExercise from './NewExercise';
import { keys, useActingAs, useGymMembers, useMyClients } from '../hooks';

type Show = ExerciseOrigin | '' | 'shared';

const ORIGINS: { value: Show; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'imported', label: 'Importados' },
  { value: 'created', label: 'Creados' },
  { value: 'used', label: 'De mis rutinas' },
  { value: 'shared', label: 'Compartidos' },
];

const ORIGIN_TAG: Record<ExerciseOrigin, string> = {
  created: 'Creado',
  imported: 'Importado',
  used: 'En rutinas',
};

const PAGE_SIZES = [10, 25, 50];

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function useSpanish() {
  return useQuery({ queryKey: ['language-es'], queryFn: spanishLanguageId, staleTime: Infinity }).data;
}

function Thumb({ item, name }: { item: MyExercise; name: string }) {
  const img = item.exercise_info.images.find((i) => i.is_main) ?? item.exercise_info.images[0];
  if (img) return <img className="thumb" src={img.image} alt="" loading="lazy" />;
  return (
    <span className="thumb" aria-hidden="true">
      {(name.match(/\p{L}/u)?.[0] ?? name.trim().charAt(0)).toUpperCase()}
    </span>
  );
}

function Row({
  item,
  es,
  onRemove,
  onShare,
  onShareTrainers,
  busy,
}: {
  item: MyExercise;
  es: number | undefined;
  onRemove: () => void;
  onShare?: () => void;
  onShareTrainers?: () => void;
  busy: boolean;
}) {
  const ex = item.exercise_info;
  const name = exerciseName(ex, es);
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const muscles = ex.muscles.map(muscleName);
  const secondary = ex.muscles_secondary.map(muscleName);
  const equipment = ex.equipment.map(equipmentName);
  const text = (ex.translations.find((t) => t.language === es) ?? ex.translations[0])?.description.replace(/<[^>]+>/g, ' ').trim();
  return (
    <>
      <tr>
        <td className="food">
          <Thumb item={item} name={name} />
          <span>
            <button className="linklike" aria-expanded={details} onClick={() => setDetails(!details)}>
              <strong>{name}</strong>
            </button>
            <span className="meta muted sub">{[...new Set([categoryName(ex.category), ...muscles, ...equipment].filter(Boolean))].join(' · ')}</span>
            <span className="tags">
              {item.added_by_name ? (
                <span className="pill shared">Añadido por {item.added_by_name}</span>
              ) : (
                <span className={`pill origin-${item.origin}`}>{ORIGIN_TAG[item.origin]}</span>
              )}
            </span>
          </span>
        </td>
        <td data-label="Grupo" className="wide">{categoryName(ex.category) ?? '—'}</td>
        <td data-label="Músculos" className="wrap wide">
          {muscles.join(', ') || '—'}
        </td>
        <td data-label="Material" className="wrap wide">
          {equipment.join(', ') || '—'}
        </td>
        <td className="actions">
          <button className="ghost small" aria-label={`Opciones de ${name}`} aria-expanded={open} onClick={() => setOpen(!open)}>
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
              {onShareTrainers && (
                <button
                  role="menuitem"
                  className="ghost small"
                  onClick={() => {
                    setOpen(false);
                    onShareTrainers();
                  }}
                >
                  Compartir con entrenadores…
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
                Quitar de mi biblioteca
              </button>
            </div>
          )}
        </td>
      </tr>
      {details && (
        <tr className="detail">
          <td colSpan={5}>
            {secondary.length > 0 && (
              <p className="small">
                <span className="muted">Secundarios:</span> {secondary.join(', ')}
              </p>
            )}
            {text ? <p className="small pre">{text}</p> : <p className="muted small">Sin descripción.</p>}
            {ex.license_author && <p className="muted sub">Autoría: {ex.license_author} · CC BY-SA</p>}
          </td>
        </tr>
      )}
    </>
  );
}

/** Find an exercise in the whole catalogue and add it to the library. */
function AddFromCatalogue({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [term, setTerm] = useState('');
  const q = useDebounced(term);
  const found = useQuery({
    queryKey: ['exercise-search', q],
    queryFn: () => searchExercises(q),
    enabled: q.trim().length >= 2,
  });
  const add = useMutation({
    mutationFn: (id: number) => addToMyExercises(id, 'imported'),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.myExercises }),
  });
  return (
    <div className="share" aria-label="Añadir del catálogo">
      <p>
        <strong>Añadir del catálogo</strong>
        <br />
        <span className="muted sub">Busca entre todos los ejercicios del servidor y añádelos a tu biblioteca.</span>
      </p>
      <input type="search" aria-label="Buscar en el catálogo" placeholder="Nombre del ejercicio…" value={term} onChange={(e) => setTerm(e.target.value)} autoFocus />
      {found.isLoading && <p className="muted">Buscando…</p>}
      {found.data && found.data.length === 0 && <p className="muted">No hay ejercicios con ese nombre.</p>}
      <ul className="plain picklist">
        {found.data?.map((x) => (
          <li key={x.id} className="row spread">
            <span>
              {x.name} {x.category && <span className="muted sub">· {x.category}</span>}
            </span>
            <button
              className="ghost small"
              disabled={add.isPending}
              onClick={() => add.mutate(x.id)}
              aria-label={`Añadir ${x.name}`}
            >
              {add.isSuccess && add.variables === x.id ? '✓' : '+ Añadir'}
            </button>
          </li>
        ))}
      </ul>
      {add.isError && <p className="error">No se pudo añadir.</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={onDone}>
          Cerrar
        </button>
      </div>
    </div>
  );
}

/**
 * The user's exercise library (created, imported or used in routines),
 * searchable by name and muscle group. A trainer shares exercises with clients.
 */
export default function MyExercises() {
  const qc = useQueryClient();
  const es = useSpanish();
  const [search, setSearch] = useState('');
  const [origin, setOrigin] = useState<Show>('');
  const [category, setCategory] = useState<number | null>(null);
  const [size, setSize] = useState(PAGE_SIZES[1]);
  const [pageNo, setPageNo] = useState(0);
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [toTrainers, setToTrainers] = useState<MyExercise | null>(null);
  const term = useDebounced(search);
  const [sharing, setSharing] = useState<MyExercise | null>(null);
  const myClients = useMyClients();
  const acting = useActingAs();
  const clients = !acting && myClients.data?.length ? myClients.data : null;
  const members = useGymMembers();
  // Trainers and gym managers create their own exercises; clients do not.
  const canCreate = !acting && (myClients.data != null || members.data != null);
  const isManager = !acting && members.data != null;

  useEffect(() => setPageNo(0), [term, origin, category, size]);

  const q = {
    search: term,
    category,
    ...(origin === 'shared' ? { shared: true } : { origin }),
    limit: size,
    offset: pageNo * size,
  };
  const list = useQuery({
    queryKey: [...keys.myExercises, q],
    queryFn: () => listMyExercises(q),
    placeholderData: keepPreviousData,
  });
  const remove = useMutation({
    mutationFn: removeFromMyExercises,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.myExercises }),
  });

  if (list.data === null)
    return <p className="muted">Este servidor no tiene biblioteca de ejercicios.</p>;

  const count = list.data?.count ?? 0;
  const rows = list.data?.results ?? [];
  const filtered = term.trim() !== '' || origin !== '' || category !== null;
  const first = count === 0 ? 0 : pageNo * size + 1;
  const last = Math.min(count, (pageNo + 1) * size);

  return (
    <section className="card datacard" aria-label="Mis ejercicios">
      <div className="toolbar">
        <input
          type="search"
          aria-label="Buscar en mis ejercicios"
          placeholder="Buscar…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select aria-label="Grupo muscular" value={category ?? ''} onChange={(e) => setCategory(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Todos los grupos</option>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select aria-label="Mostrar" value={origin} onChange={(e) => setOrigin(e.target.value as Show)}>
          {ORIGINS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {!acting && (
          <button
            className="small"
            onClick={() => {
              setAdding(!adding);
              setCreating(false);
            }}
            aria-expanded={adding}
          >
            + Añadir
          </button>
        )}
        {canCreate && (
          <button
            className="small"
            onClick={() => {
              setCreating(!creating);
              setAdding(false);
            }}
            aria-expanded={creating}
          >
            + Crear ejercicio
          </button>
        )}
      </div>

      {adding && <AddFromCatalogue onDone={() => setAdding(false)} />}
      {creating && (
        <NewExercise
          onDone={() => {
            setCreating(false);
            setOrigin('');
            setSearch('');
            setCategory(null);
          }}
        />
      )}
      {toTrainers && (
        <ShareWithTrainers
          key={toTrainers.id}
          id={toTrainers.id}
          name={exerciseName(toTrainers.exercise_info, es)}
          onClose={() => setToTrainers(null)}
        />
      )}

      {sharing && clients && (
        <ShareWithClients
          key={sharing.id}
          name={exerciseName(sharing.exercise_info, es)}
          hint="Solo lo verán los clientes que marques, en su biblioteca de ejercicios."
          clients={clients}
          queryKey={[...keys.myExercises, 'share', sharing.id]}
          load={() => getExerciseShares(sharing.id)}
          save={(ids) => setExerciseShares(sharing.id, ids)}
          invalidate={keys.myExercises}
          onClose={() => setSharing(null)}
        />
      )}

      {list.isError && <p className="error">No se pudo cargar la biblioteca.</p>}
      {list.isSuccess && count === 0 && (
        <p className="muted">
          {filtered
            ? 'Ningún ejercicio coincide con la búsqueda.'
            : canCreate
              ? 'Tu biblioteca está vacía. Los ejercicios que crees, uses en tus rutinas o añadas del catálogo aparecerán aquí.'
              : 'Tu biblioteca está vacía. Los ejercicios que uses en tus rutinas o añadas del catálogo aparecerán aquí.'}
        </p>
      )}

      {rows.length > 0 && (
        <table className="datatable exercises">
          <thead>
            <tr>
              <th scope="col">Ejercicio</th>
              <th scope="col">Grupo</th>
              <th scope="col">Músculos</th>
              <th scope="col">Material</th>
              <th scope="col">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <Row
                key={x.id}
                item={x}
                es={es}
                busy={remove.isPending}
                onRemove={() => remove.mutate(x.id)}
                onShare={clients ? () => setSharing(x) : undefined}
                onShareTrainers={isManager ? () => setToTrainers(x) : undefined}
              />
            ))}
          </tbody>
        </table>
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
  );
}
