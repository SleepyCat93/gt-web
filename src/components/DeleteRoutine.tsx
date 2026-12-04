import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deleteRoutine, type Routine } from '../api/training';

/**
 * Delete a routine after asking: a ✕ (or a full button) that turns into
 * «Borrar» / «No». Logged workouts stay, only the plan goes.
 */
export default function DeleteRoutine({
  routine,
  full = false,
  onDeleted,
}: {
  routine: Pick<Routine, 'id' | 'name'>;
  /** A labelled button (the editor) instead of a small ✕ (a list row). */
  full?: boolean;
  onDeleted?: () => void;
}) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteRoutine(routine.id),
    onSuccess: () => {
      setConfirming(false);
      // Leave the routine's screens first, so nothing refetches what is gone.
      onDeleted?.();
      qc.removeQueries({ queryKey: ['routine-structure', routine.id] });
      qc.removeQueries({ queryKey: ['routine-days', routine.id] });
      void qc.invalidateQueries({ queryKey: ['routines'] });
      void qc.invalidateQueries({ queryKey: ['routine-library'] });
      void qc.invalidateQueries({ queryKey: ['client-routines'] });
    },
  });

  if (!confirming)
    return (
      <button
        type="button"
        className={full ? 'ghost danger-text' : 'ghost small'}
        aria-label={`Borrar ${routine.name}`}
        title="Borrar rutina"
        onClick={() => {
          remove.reset();
          setConfirming(true);
        }}
      >
        {full ? 'Borrar rutina' : '✕'}
      </button>
    );

  return (
    <span className={full ? 'confirm' : 'row'} role="group" aria-label={`Confirmar borrar ${routine.name}`}>
      {full && (
        <span className="muted small">
          ¿Borrar «{routine.name}»? Los entrenos ya registrados se conservan en el historial.
        </span>
      )}
      <span className="row">
        <button type="button" className="small danger" onClick={() => remove.mutate()} disabled={remove.isPending}>
          Borrar
        </button>
        <button type="button" className="ghost small" onClick={() => setConfirming(false)} disabled={remove.isPending}>
          No
        </button>
      </span>
      {remove.isError && <span className="error small">No se pudo borrar.</span>}
    </span>
  );
}
