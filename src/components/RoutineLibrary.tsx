import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listRoutineLibrary, type Routine } from '../api/training';
import { assignRoutine, type AssignResult } from '../api/exerciseLibrary';
import type { Client } from '../api/coach';
import { clientName } from './ShareWithClients';
import DeleteRoutine from './DeleteRoutine';
import { addDays, dayRange, dayString, shortDay } from '../lib/date';
import { useActingAs, useMyClients } from '../hooks';

type Status = 'template' | 'next' | 'now' | 'past';
const STATUS: Record<Status, string> = { template: 'Plantilla', next: 'Próxima', now: 'En curso', past: 'Terminada' };

function statusOf(r: Routine, today: string): Status {
  if (r.is_template) return 'template';
  if (today < r.start) return 'next';
  if (today > r.end) return 'past';
  return 'now';
}

const daysBetween = (a: string, b: string) =>
  Math.round((new Date(`${b}T12:00`).getTime() - new Date(`${a}T12:00`).getTime()) / 86_400_000);

/** Copy a routine to some clients, each with their own dates and progress. */
function AssignForm({ routine, clients, onClose }: { routine: Routine; clients: Client[]; onClose: () => void }) {
  const qc = useQueryClient();
  const today = dayString();
  const length = Math.max(daysBetween(routine.start, routine.end), 6);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(addDays(today, length));
  const [name, setName] = useState(routine.name);
  const [result, setResult] = useState<AssignResult | null>(null);
  const can = (c: Client) => c.client_consented !== false;
  const open = clients.filter(can);
  const all = open.length > 0 && open.every((c) => picked.has(c.client));
  const save = useMutation({
    mutationFn: () => assignRoutine(routine.id, { clients: [...picked], start, end, name: name.trim() || routine.name }),
    onSuccess: (r) => {
      setResult(r);
      void qc.invalidateQueries({ queryKey: ['client-routines'] });
    },
  });
  const toggle = (id: number) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  // Opened from a row far down the list: bring it into view.
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => box.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), []);
  const who = (id: number) => {
    const c = clients.find((x) => x.client === id);
    return c ? clientName(c) : `#${id}`;
  };

  if (result)
    return (
      <div className="share" role="status" aria-label={`Asignar ${routine.name}`}>
        {result.created.length > 0 && (
          <p>
            ✓ «{name.trim() || routine.name}» asignada a {result.created.map((c) => who(c.client)).join(', ')}, del{' '}
            {shortDay(start)} al {shortDay(end)}.
          </p>
        )}
        {result.refused.length > 0 && (
          <p className="error">No se pudo asignar a {result.refused.map(who).join(', ')} (sin consentimiento o ya no es tu cliente).</p>
        )}
        <p className="muted sub">Cada cliente tiene su propia copia: puedes ajustarla desde «Trabajar como» sin tocar la tuya.</p>
        <div className="row">
          <button type="button" onClick={onClose}>
            Hecho
          </button>
        </div>
      </div>
    );

  return (
    <form
      ref={box}
      className="share"
      aria-label={`Asignar ${routine.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <p>
        <strong>Asignar «{routine.name}»</strong>
        <br />
        <span className="muted sub">Cada cliente recibe su propia copia, con las fechas que elijas.</span>
      </p>
      <fieldset className="plain">
        <label className="check">
          <input type="checkbox" checked={all} onChange={() => setPicked(all ? new Set() : new Set(open.map((c) => c.client)))} />
          Todos mis clientes
        </label>
        {clients.map((c) => (
          <label key={c.client} className={`check${can(c) ? '' : ' muted'}`}>
            <input type="checkbox" disabled={!can(c)} checked={picked.has(c.client)} onChange={() => toggle(c.client)} />
            {clientName(c)} {!can(c) && <span className="sub">(aún no ha aceptado la privacidad)</span>}
          </label>
        ))}
      </fieldset>
      <div className="grid2">
        <label>
          Empieza
          <input
            type="date"
            value={start}
            onChange={(e) => {
              const s = e.target.value;
              setStart(s);
              if (s) setEnd(addDays(s, length));
            }}
            required
          />
        </label>
        <label>
          Termina
          <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} required />
        </label>
      </div>
      {start && end && end >= start && <p className="muted sub">Del {shortDay(start)} al {shortDay(end)}</p>}
      <label>
        Nombre para el cliente
        <input value={name} maxLength={25} onChange={(e) => setName(e.target.value)} />
      </label>
      {save.isError && <p className="error">No se pudo asignar.</p>}
      <div className="row">
        <button type="submit" disabled={save.isPending || picked.size === 0 || !start || !end || end < start}>
          Asignar{picked.size ? ` a ${picked.size}` : ''}
        </button>
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

/** The user's routines as a library: edit them, delete them, or give a copy to clients. */
export default function RoutineLibrary() {
  const today = dayString();
  const routines = useQuery({ queryKey: ['routine-library'], queryFn: listRoutineLibrary });
  const myClients = useMyClients();
  const acting = useActingAs();
  const clients = !acting && myClients.data?.length ? myClients.data : null;
  const [assigning, setAssigning] = useState<Routine | null>(null);
  const [search, setSearch] = useState('');

  const rows = (routines.data ?? [])
    .filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(!a.is_template) - Number(!b.is_template) || a.name.localeCompare(b.name, 'es'));

  return (
    <section className="card datacard" aria-label="Mis rutinas">
      <div className="toolbar">
        <input type="search" aria-label="Buscar rutina" placeholder="Buscar rutina…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Link className="add small" to="/ejercicios/rutina/nueva">
          + Nueva rutina
        </Link>
      </div>
      {assigning && clients && <AssignForm key={assigning.id} routine={assigning} clients={clients} onClose={() => setAssigning(null)} />}
      {routines.isLoading && <p className="muted">Cargando…</p>}
      {routines.isError && <p className="error">No se pudieron cargar las rutinas.</p>}
      {routines.isSuccess && rows.length === 0 && (
        <p className="muted">{search ? 'Ninguna rutina coincide.' : 'Aún no tienes rutinas. Crea la primera.'}</p>
      )}
      {rows.length > 0 && (
        <table className="datatable routines">
          <thead>
            <tr>
              <th scope="col">Rutina</th>
              <th scope="col">Fechas</th>
              <th scope="col">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const s = statusOf(r, today);
              return (
                <tr key={r.id}>
                  <td className="food">
                    <span>
                      <strong>{r.name}</strong>
                      <span className="tags">
                        <span className={`pill status-${s}`}>{STATUS[s]}</span>
                      </span>
                    </span>
                  </td>
                  <td data-label="Fechas">{r.is_template ? '—' : dayRange(r.start, r.end)}</td>
                  <td className="actions">
                    <span className="row">
                      <Link className="button-link" to={`/ejercicios/rutina/${r.id}`} aria-label={`Editar ${r.name}`}>
                        Editar
                      </Link>
                      {clients && (
                        <button className="small" onClick={() => setAssigning(r)} aria-label={`Asignar ${r.name}`}>
                          Asignar…
                        </button>
                      )}
                      <DeleteRoutine routine={r} onDeleted={() => assigning?.id === r.id && setAssigning(null)} />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
