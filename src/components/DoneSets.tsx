import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { updateWorkoutLog, type WorkoutLog } from '../api/training';
import { fmt, logWeight, num, setText } from '../lib/workout';
import { isTimed, toSeconds, type WeightUnit } from '../lib/units';

/**
 * The sets already done of one exercise. Tapping one opens it to change the
 * numbers or its note, without deleting it; ✕ deletes it (with a second tap).
 */
export default function DoneSets({
  logs,
  unit,
  name,
  editable,
  onUpdated,
  onDelete,
}: {
  logs: WorkoutLog[];
  unit: WeightUnit;
  /** The exercise, for screen readers. */
  name?: string;
  editable: boolean;
  onUpdated: (log: WorkoutLog) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  if (!logs.length) return null;
  const of = name ? ` de ${name}` : '';

  return (
    <ul className="results" aria-label={`Series hechas${of}`}>
      {logs.map((l, i) =>
        editing === l.id ? (
          <li key={l.id} className="draft set-edit">
            <SetEditForm
              log={l}
              unit={unit}
              label={`Serie ${i + 1}`}
              onSaved={(saved) => {
                setEditing(null);
                onUpdated(saved);
              }}
              onCancel={() => setEditing(null)}
            />
          </li>
        ) : (
          <li key={l.id} className="draft">
            {editable ? (
              <button
                type="button"
                className="set-line"
                aria-label={`Editar serie ${i + 1}${of}`}
                onClick={() => {
                  setConfirming(null);
                  setEditing(l.id);
                }}
              >
                <span className="small">
                  Serie {i + 1}: {setText(l, unit)}
                </span>{' '}
                <span className="muted small" aria-hidden="true">
                  ✎
                </span>
                {l.notes && <span className="small muted set-note">“{l.notes}”</span>}
              </button>
            ) : (
              <span className="set-line">
                <span className="small">
                  Serie {i + 1}: {setText(l, unit)}
                </span>
                {l.notes && <span className="small muted set-note">“{l.notes}”</span>}
              </span>
            )}
            {editable &&
              (confirming === l.id ? (
                <span className="row">
                  <button className="small danger" onClick={() => onDelete(l.id)}>
                    Borrar
                  </button>
                  <button className="ghost small" onClick={() => setConfirming(null)}>
                    No
                  </button>
                </span>
              ) : (
                <button className="ghost small" aria-label={`Quitar serie ${i + 1}${of}`} onClick={() => setConfirming(l.id)}>
                  ✕
                </button>
              ))}
          </li>
        ),
      )}
    </ul>
  );
}

function SetEditForm({
  log,
  unit,
  label,
  onSaved,
  onCancel,
}: {
  log: WorkoutLog;
  unit: WeightUnit;
  label: string;
  onSaved: (log: WorkoutLog) => void;
  onCancel: () => void;
}) {
  const timed = isTimed(log.repetitions_unit);
  const amount = num(log.repetitions);
  const [reps, setReps] = useState(fmt(amount === null ? null : timed ? toSeconds(amount, log.repetitions_unit) : amount));
  const [kg, setKg] = useState(fmt(logWeight(log, unit)));
  const [notes, setNotes] = useState(log.notes ?? '');
  const save = useMutation({
    mutationFn: (input: { repetitions: number; weight: number | null }) =>
      updateWorkoutLog(log.id, { ...input, weightUnit: unit, notes, timed }),
    onSuccess: onSaved,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const r = Number(reps.replace(',', '.'));
    if (!Number.isFinite(r) || r <= 0) return;
    const w = kg.trim() ? Number(kg.replace(',', '.')) : null;
    save.mutate({ repetitions: r, weight: w !== null && Number.isFinite(w) && w > 0 ? w : null });
  }

  return (
    <form aria-label={`Editar ${label.toLowerCase()}`} onSubmit={submit}>
      <p className="small">
        <strong>{label}</strong>
      </p>
      <div className="grid2">
        <label>
          {timed ? 'Segundos' : 'Repeticiones'}
          <input inputMode="decimal" value={reps} onChange={(e) => setReps(e.target.value)} />
        </label>
        <label>
          {unit === 'kg' ? 'Kg' : 'Lb'}
          <input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} placeholder="sin peso" />
        </label>
      </div>
      <label>
        Nota
        <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="Técnica, sensaciones, molestias…" />
      </label>
      {save.isError && <p className="error small">No se pudo guardar el cambio.</p>}
      <div className="row">
        <button type="submit" className="small" disabled={save.isPending}>
          {save.isPending ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" className="ghost small" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
