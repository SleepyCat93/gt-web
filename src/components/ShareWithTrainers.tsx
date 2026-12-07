import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getTrainerShares, setTrainerShares } from '../api/exerciseLibrary';
import { ApiError } from '../api/client';
import { keys } from '../hooks';

/** The server administrator picks which trainers get an exercise of their library. */
export default function ShareWithTrainers({ id, name, onClose }: { id: number; name: string; onClose: () => void }) {
  const qc = useQueryClient();
  const queryKey = [...keys.myExercises, 'share-trainers', id];
  const current = useQuery({ queryKey, queryFn: () => getTrainerShares(id), retry: false });
  const [chosen, setChosen] = useState<Set<number> | null>(null);
  const picked = chosen ?? new Set(current.data?.shared ?? []);
  const trainers = current.data?.trainers ?? [];
  const save = useMutation({
    mutationFn: () => setTrainerShares(id, [...picked]),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey });
      onClose();
    },
  });
  const all = trainers.length > 0 && trainers.every((t) => picked.has(t.id));
  const toggle = (t: number) => {
    const next = new Set(picked);
    if (next.has(t)) next.delete(t);
    else next.add(t);
    setChosen(next);
  };
  const refused = current.error instanceof ApiError && current.error.status === 403;

  return (
    <form
      className="share"
      aria-label={`Compartir ${name} con entrenadores`}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <p>
        <strong>Compartir «{name}» con entrenadores</strong>
        <br />
        <span className="muted sub">Lo encontrarán en su biblioteca y podrán usarlo y pasarlo a sus clientes.</span>
      </p>
      {current.isLoading && <p className="muted">Cargando…</p>}
      {refused && <p className="muted">Solo el administrador del servidor comparte ejercicios con entrenadores.</p>}
      {current.isSuccess &&
        (trainers.length === 0 ? (
          <p className="muted">No hay otros entrenadores.</p>
        ) : (
          <fieldset className="plain">
            <label className="check">
              <input type="checkbox" checked={all} onChange={() => setChosen(all ? new Set() : new Set(trainers.map((t) => t.id)))} />
              Todos los entrenadores
            </label>
            {trainers.map((t) => (
              <label key={t.id} className="check">
                <input type="checkbox" checked={picked.has(t.id)} onChange={() => toggle(t.id)} />
                {t.name}
              </label>
            ))}
          </fieldset>
        ))}
      {((current.isError && !refused) || save.isError) && <p className="error">No se pudo {save.isError ? 'guardar' : 'cargar'}.</p>}
      <div className="row">
        <button type="submit" disabled={save.isPending || !current.isSuccess}>
          Guardar
        </button>
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
