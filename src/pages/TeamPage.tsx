import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import {
  assignClient,
  clientName,
  listAssignments,
  listGymMembers,
  memberName,
  unassignClient,
  type Client,
  type GymMember,
} from '../api/coach';
import { useActingAs } from '../hooks';
import { getProfile } from '../api/profile';
import { Accounts, NewAccount } from '../components/TeamAccounts';
import Loading from '../components/Loading';

function serverMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 400 && err.body && typeof err.body === 'object') {
    const first = Object.values(err.body as Record<string, unknown>).flat()[0];
    if (first === 'This client is already assigned.') return 'Ese cliente ya está con este entrenador.';
    if (first === "The client is not in the trainer's gym.") return 'Ese cliente es de otro gimnasio.';
    if (typeof first === 'string') return `El servidor no lo aceptó: ${first}`;
  }
  return 'No se pudo guardar.';
}

function TrainerCard({
  trainer,
  clients,
  candidates,
  onChanged,
}: {
  trainer: GymMember;
  clients: Client[];
  candidates: GymMember[];
  onChanged: () => Promise<unknown>;
}) {
  const [pick, setPick] = useState<number | ''>('');
  const [confirming, setConfirming] = useState<number | null>(null);
  const add = useMutation({
    mutationFn: () => assignClient(trainer.id, Number(pick)),
    onSuccess: async () => {
      setPick('');
      await onChanged();
    },
  });
  const remove = useMutation({
    mutationFn: unassignClient,
    onSuccess: async () => {
      setConfirming(null);
      await onChanged();
    },
  });
  const free = candidates.filter((m) => !clients.some((c) => c.client === m.id));

  return (
    <section className="card" aria-label={`Clientes de ${memberName(trainer)}`}>
      <div className="meal-head">
        <h2>{memberName(trainer)}</h2>
        <span className="muted small">
          {clients.length} cliente{clients.length === 1 ? '' : 's'}
        </span>
      </div>
      {trainer.processor_agreement && (
        <p className={trainer.processor_agreement.accepted ? 'muted small' : 'error small'}>
          {trainer.processor_agreement.accepted
            ? `Acuerdo de encargado aceptado el ${new Date(trainer.processor_agreement.accepted).toLocaleDateString('es-ES')} (versión ${trainer.processor_agreement.version}).`
            : 'Aún no ha aceptado el acuerdo de encargado: no puede trabajar con sus clientes.'}
        </p>
      )}
      {clients.length === 0 && <p className="muted small">Aún no tiene clientes.</p>}
      <ul className="results">
        {clients.map((c) => (
          <li key={c.id} className="draft">
            <span>
              {clientName(c)} <span className="muted small">{c.client_username}</span>
            </span>
            {confirming === c.id ? (
              <span className="row">
                <button className="small danger" onClick={() => remove.mutate(c.id)} disabled={remove.isPending}>
                  Quitar
                </button>
                <button className="ghost small" onClick={() => setConfirming(null)}>
                  No
                </button>
              </span>
            ) : (
              <button className="ghost small" aria-label={`Quitar ${clientName(c)} de ${memberName(trainer)}`} onClick={() => setConfirming(c.id)}>
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        className="row"
        aria-label={`Añadir cliente a ${memberName(trainer)}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (pick !== '') add.mutate();
        }}
      >
        <label className="grow">
          Añadir cliente
          <select value={pick} onChange={(e) => setPick(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Elige…</option>
            {free.map((m) => (
              <option key={m.id} value={m.id}>
                {memberName(m)}
                {memberName(m) !== m.username ? ` (${m.username})` : ''}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={pick === '' || add.isPending}>
          Añadir
        </button>
      </form>
      {(add.isError || remove.isError) && <p className="error small">{serverMessage(add.error ?? remove.error)}</p>}
    </section>
  );
}

/** For gym managers: new accounts, which clients each trainer looks after, and the accounts themselves. */
export default function TeamPage() {
  const acting = useActingAs();
  const qc = useQueryClient();
  const members = useQuery({ queryKey: ['gym-members'], queryFn: listGymMembers, enabled: !acting });
  const assignments = useQuery({ queryKey: ['assignments'], queryFn: listAssignments, enabled: !acting && !!members.data });
  const profile = useQuery({ queryKey: ['profile'], queryFn: getProfile, enabled: !acting });
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['assignments'] }),
      qc.invalidateQueries({ queryKey: ['my-clients'] }),
      qc.invalidateQueries({ queryKey: ['gym-members'] }),
    ]);

  if (acting)
    return (
      <section className="card">
        <h1>Equipo</h1>
        <p className="muted">Pulsa «Volver a mi cuenta» arriba para asignar clientes.</p>
      </section>
    );
  if (members.isLoading) return <Loading />;
  if (members.data === null)
    return (
      <section className="card">
        <h1>Equipo</h1>
        <p className="muted">Solo los gestores del gimnasio pueden asignar clientes a los entrenadores.</p>
      </section>
    );
  if (members.isError) return <p className="error">No se pudo cargar el equipo.</p>;

  const all = members.data ?? [];
  const trainers = all.filter((m) => m.is_trainer && m.is_active);
  const candidates = all.filter((m) => m.can_be_client);
  const rows = assignments.data ?? [];
  const unassigned = candidates.filter((m) => !rows.some((c) => c.client === m.id));

  return (
    <>
      <p className="muted small">
        Cada entrenador solo ve y puede «Trabajar como» los clientes que tiene aquí. Un cliente puede tener más de un
        entrenador.
      </p>
      <NewAccount trainers={trainers} onCreated={refresh} />
      {trainers.length === 0 && <p className="muted">No hay entrenadores en el gimnasio.</p>}
      <div className="desk-grid">
        {trainers.map((t) => (
          <TrainerCard key={t.id} trainer={t} clients={rows.filter((c) => c.trainer === t.id)} candidates={candidates} onChanged={refresh} />
        ))}
        {assignments.isSuccess && (
          <section className="card" aria-label="Sin entrenador">
            <h2>Sin entrenador</h2>
            {unassigned.length === 0 ? (
              <p className="muted small">Todos los clientes tienen entrenador.</p>
            ) : (
              <p>{unassigned.map(memberName).join(', ')}</p>
            )}
          </section>
        )}
      </div>
      <Accounts members={all} me={profile.data?.username ?? null} onChanged={refresh} />
    </>
  );
}
