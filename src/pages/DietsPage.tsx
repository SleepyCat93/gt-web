import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  WEEKDAYS,
  assignDiet,
  assignedDays,
  createDiet,
  deleteDiet,
  isActiveOn,
  listAssigned,
  listLibrary,
  weekdaysText,
  type Diet,
} from '../api/diets';
import { clientName } from '../api/coach';
import { useActingAs, useIngredients, useMyClients } from '../hooks';
import { itemTotals, sum } from '../lib/nutrients';
import { addDays, dayRange, dayString } from '../lib/date';
import Loading from '../components/Loading';

function AssignForm({ diet, onDone }: { diet: Diet; onDone: (text: string) => void }) {
  const clients = useMyClients();
  const [client, setClient] = useState<number | ''>('');
  const [start, setStart] = useState(dayString());
  const [end, setEnd] = useState(addDays(dayString(), 6));
  const [days, setDays] = useState<number[]>(WEEKDAYS.map((w) => w.n));
  const weekdays = days.length === 7 ? null : days;
  const covered = start <= end ? assignedDays(start, end, weekdays) : [];

  // What the client already has, to warn before doubling up a day.
  const current = useQuery({
    queryKey: ['assigned-diets', 'client', client],
    queryFn: () => listAssigned(Number(client)),
    enabled: client !== '',
  });
  const clashes = (current.data ?? []).filter((d) => covered.some((day) => isActiveOn(d, day)));

  const assign = useMutation({
    mutationFn: () => assignDiet(diet, Number(client), start, end, weekdays),
    onSuccess: () => {
      const c = clients.data?.find((x) => x.client === client);
      const when = weekdays ? ` (${weekdaysText(weekdays)})` : '';
      onDone(`«${diet.name}» asignada a ${c ? clientName(c) : 'tu cliente'}: ${dayRange(start, end)}${when}.`);
    },
  });

  const toggle = (n: number) => setDays((d) => (d.includes(n) ? d.filter((x) => x !== n) : [...d, n].sort()));
  const problem =
    start > end
      ? 'La fecha final no puede ser anterior a la inicial.'
      : days.length === 0
        ? 'Elige al menos un día de la semana.'
        : covered.length === 0
          ? 'Ninguno de los días elegidos cae entre esas fechas.'
          : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (client !== '' && !problem) assign.mutate();
  }

  return (
    <form className="assign" onSubmit={submit} aria-label={`Asignar ${diet.name}`}>
      <label>
        Cliente
        <select value={client} onChange={(e) => setClient(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Elige cliente…</option>
          {(clients.data ?? []).map((c) => (
            <option key={c.id} value={c.client}>
              {clientName(c)}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <label>
          Desde
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          Hasta
          <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <fieldset className="weekdays">
        <legend>Qué días</legend>
        {WEEKDAYS.map((w) => (
          <label key={w.n} className={days.includes(w.n) ? 'chip on' : 'chip'} title={w.name}>
            <input type="checkbox" checked={days.includes(w.n)} onChange={() => toggle(w.n)} aria-label={w.name} />
            {w.short}
          </label>
        ))}
      </fieldset>
      <p className="muted small">
        Para alternar, asigna la dieta de entreno en sus días y la de descanso en el resto. Para un día suelto, pon la misma
        fecha en Desde y Hasta.
        {covered.length > 0 && ` Se aplicará ${covered.length} día${covered.length === 1 ? '' : 's'}.`}
      </p>
      {problem && <p className="error small">{problem}</p>}
      {!problem && clashes.length > 0 && (
        <p className="warn small" role="note">
          Ojo: ese cliente ya tiene {clashes.map((d) => `«${d.name}»`).join(', ')} en alguno de esos días. Si asignas
          esta, verá las dos.
        </p>
      )}
      <button type="submit" disabled={client === '' || !!problem || assign.isPending}>
        {assign.isPending ? 'Asignando…' : 'Asignar'}
      </button>
      {assign.isError && <p className="error small">No se pudo asignar la dieta.</p>}
    </form>
  );
}

/** The trainer's private diet library: create, edit, delete and assign to clients. */
export default function DietsPage() {
  const acting = useActingAs();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const library = useQuery({ queryKey: ['diet-library'], queryFn: listLibrary, enabled: !acting });
  const ingredients = useIngredients((library.data ?? []).flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.ingredient))));

  const [name, setName] = useState('');
  const [assigning, setAssigning] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  // After an import, its page sends what it saved.
  const [notice, setNotice] = useState<string | null>((location.state as { notice?: string } | null)?.notice ?? null);

  const create = useMutation({
    mutationFn: () => createDiet(name),
    onSuccess: (p) => navigate(`/dietas/${p.id}`),
  });
  const remove = useMutation({
    mutationFn: deleteDiet,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['diet-library'] }),
  });

  if (acting)
    return (
      <section className="card">
        <h1 className="sr-only">Dietas</h1>
        <p className="muted">Tu biblioteca de dietas está en tu cuenta. Pulsa «Volver a mi cuenta» arriba para verla.</p>
      </section>
    );

  const kcal = (d: Diet) => sum(d.meals.flatMap((m) => m.items.map((i) => itemTotals(i, ingredients.get(i.ingredient))))).energy;

  return (
    <>
      <header className="topbar">
        <h1 className="day">Biblioteca de dietas</h1>
      </header>
      <p className="muted small">Solo las ves tú. Al asignar una a un cliente se le copia con las fechas que elijas; si luego cambias la dieta aquí, la suya no cambia.</p>

      <form
        className="card row"
        aria-label="Crear dieta"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate();
        }}
      >
        <label>
          Nueva dieta
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="p. ej. Definición 2000 kcal" />
        </label>
        <button type="submit" disabled={!name.trim() || create.isPending}>
          Crear
        </button>
        {create.isError && (
          <p className="error small" role="alert">
            No se pudo crear la dieta.
          </p>
        )}
      </form>
      <Link className="ghost button-link small" to="/dietas/importar">
        📄 Importar de un documento (Word o PDF)
      </Link>

      {notice && (
        <p className="ok" role="status">
          {notice}
        </p>
      )}
      {library.isLoading && <Loading cards={1} />}
      {library.data?.length === 0 && <p className="muted">Aún no tienes dietas guardadas.</p>}
      <div className="desk-grid">
      {(library.data ?? []).map((d) => (
        <section key={d.id} className="card" aria-label={d.name}>
          <div className="meal-head">
            <h2>{d.name}</h2>
            <span className="muted small">{Math.round(kcal(d))} kcal/día</span>
          </div>
          <p className="muted small">
            {d.meals.length} comida{d.meals.length === 1 ? '' : 's'}
            {d.meals.length > 0 && `: ${d.meals.map((m) => m.name).join(', ')}`}
          </p>
          <div className="row">
            <Link className="ghost button-link" to={`/dietas/${d.id}`}>
              Editar
            </Link>
            <button className="small" onClick={() => setAssigning(assigning === d.id ? null : d.id)}>
              Asignar a un cliente
            </button>
            {confirming === d.id ? (
              <>
                <button className="small danger" onClick={() => remove.mutate(d.id)} disabled={remove.isPending}>
                  Borrar
                </button>
                <button className="ghost small" onClick={() => setConfirming(null)}>
                  No
                </button>
              </>
            ) : (
              <button className="ghost small" aria-label={`Borrar ${d.name}`} onClick={() => setConfirming(d.id)}>
                ✕
              </button>
            )}
          </div>
          {remove.isError && confirming === d.id && (
            <p className="error small" role="alert">
              No se pudo borrar la dieta.
            </p>
          )}
          {assigning === d.id && (
            <AssignForm
              diet={d}
              onDone={(text) => {
                setAssigning(null);
                setNotice(text);
              }}
            />
          )}
        </section>
      ))}
      </div>
    </>
  );
}
