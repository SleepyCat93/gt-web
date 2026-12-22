import { useEffect, useRef, useState } from 'react';
import type { Exercise, WorkoutLog } from '../../api/training';
import { convertWeight, isTimed, setWeightUnit, toSeconds, type WeightUnit } from '../../lib/units';
import {
  SET_TYPES,
  bump,
  fmt,
  logWeight,
  num,
  plannedSeconds,
  plannedWeight,
  setText,
  targetText,
  timedSet,
  type Step,
} from '../../lib/workout';

export interface Row {
  step: Step;
  /** Position in the day's list of sets. */
  index: number;
  log: WorkoutLog | null;
  skipped: boolean;
}

export interface SetInput {
  reps: number;
  kg: number | null;
  timed: boolean;
  notes: string;
}

/** Repetitions (or seconds) of a log in the way the row shows them. */
function amountOf(l: WorkoutLog | null | undefined, timed: boolean): number | null {
  const v = num(l?.repetitions);
  if (!l || v === null || isTimed(l.repetitions_unit) !== timed) return null;
  return timed ? toSeconds(v, l.repetitions_unit) : v;
}

const parse = (s: string): number | null => {
  const v = Number(s.replace(',', '.'));
  return s.trim() && Number.isFinite(v) ? v : null;
};

/**
 * One exercise of the workout as a table of its sets: what was done last
 * time, the weight and repetitions to do (already filled in), and ✓. Every
 * set can be done in any order and changed afterwards.
 */
export default function ExerciseCard({
  exercise,
  rows,
  previous,
  unit,
  weightStep,
  current,
  savingIndex,
  onLog,
  onUpdate,
  onDelete,
  onRestore,
  onActions,
  onInfo,
  onHistory,
  onAddSet,
}: {
  exercise: Exercise | undefined;
  rows: Row[];
  /** The sets of the last day it was done, oldest first. */
  previous: WorkoutLog[];
  unit: WeightUnit;
  weightStep: number;
  /** The set to do next in the whole workout, to mark it. */
  current: number | null;
  savingIndex: number | null;
  /** False when the set was already logged: the note is then kept. */
  onLog: (row: Row, input: SetInput) => boolean;
  onUpdate: (log: WorkoutLog, input: SetInput) => void;
  onDelete: (log: WorkoutLog) => void;
  onRestore: (row: Row) => void;
  onActions: () => void;
  onInfo: () => void;
  onHistory: () => void;
  onAddSet: () => void;
}) {
  const name = exercise?.name ?? '…';
  const first = rows[0]?.step;
  const timed = timedSet(first?.set);
  const target = first ? targetText(rows.find((r) => r.step.type !== 'warmup')?.step.set ?? first.set, unit) : null;
  const image = exercise?.images?.[0];
  const swapped = rows.some((r) => r.step.original);
  const [note, setNote] = useState('');
  const [noting, setNoting] = useState(false);

  // What each row starts with: the set done just before it today, else the plan, else last time.
  const suggestions = rows.map((r, i) => {
    const before = rows
      .slice(0, i)
      .reverse()
      .find((x) => x.log && x.step.type === r.step.type)?.log;
    // Last time is compared set for set among the work sets; warm-ups have none to compare.
    const workNo = rows.slice(0, i + 1).filter((x) => x.step.type !== 'warmup').length;
    const last = r.step.type === 'warmup' ? undefined : (previous[workNo - 1] ?? previous[previous.length - 1]);
    const plannedAmount = timed ? plannedSeconds(r.step.set) : num(r.step.set.repetitions);
    const reps = amountOf(before, timed) ?? plannedAmount ?? amountOf(last, timed);
    const kg = (before && logWeight(before, unit)) ?? plannedWeight(r.step.set, unit) ?? (last ? logWeight(last, unit) : null);
    return { reps, kg, last: last ?? null };
  });

  return (
    <section className="card wk-card" aria-label={name}>
      <header className="wk-card-head">
        <button type="button" className="wk-thumb" onClick={onInfo} aria-label={`Cómo se hace: ${name}`}>
          {image ? <img src={image} alt="" loading="lazy" /> : <span aria-hidden="true">?</span>}
        </button>
        <div className="wk-card-title">
          <h2>
            <button type="button" className="link-button" onClick={onHistory} aria-label={`Historial de ${name}`}>
              {name}
            </button>
          </h2>
          <p className="muted small">
            {[exercise?.category, first?.superset ? 'Superserie' : null, swapped ? 'Cambiado hoy' : null, first?.free ? 'Añadido hoy' : null, target]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <button type="button" className="iconbtn" aria-label={`Opciones de ${name}`} onClick={onActions}>
          ⋯
        </button>
      </header>
      <table className="wk-sets">
        <thead>
          <tr>
            <th scope="col">Serie</th>
            <th scope="col">Anterior</th>
            <th scope="col">
              <button
                type="button"
                className="unit-toggle"
                aria-label={`Cambiar a ${unit === 'kg' ? 'libras' : 'kilos'}`}
                onClick={() => setWeightUnit(unit === 'kg' ? 'lb' : 'kg')}
              >
                {unit} ⇄
              </button>
            </th>
            <th scope="col">{timed ? 'Seg' : 'Reps'}</th>
            <th scope="col">
              <span className="sr-only">Hecha</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) =>
            r.skipped && !r.log ? (
              <tr key={r.step.key} className="wk-row skipped">
                <td colSpan={5}>
                  <button type="button" className="text-action" onClick={() => onRestore(r)}>
                    Serie {r.step.setNo} saltada · Recuperar
                  </button>
                </td>
              </tr>
            ) : (
              <SetRow
                key={r.step.key}
                row={r}
                name={name}
                timed={timed}
                unit={unit}
                weightStep={weightStep}
                suggestion={suggestions[i]}
                isCurrent={current === r.index}
                saving={savingIndex === r.index}
                onLog={(input) => {
                  // The note is stored with the set optimistically, so it is
                  // safe to clear it only once the set was actually logged.
                  if (onLog(r, { ...input, notes: note })) {
                    setNote('');
                    setNoting(false);
                  }
                }}
                onUpdate={onUpdate}
                onDelete={onDelete}
              />
            ),
          )}
        </tbody>
      </table>
      <div className="row wk-card-foot">
        <button type="button" className="add-set-btn" onClick={onAddSet}>
          + Serie
        </button>
        {!noting ? (
          <button type="button" className="text-action" onClick={() => setNoting(true)}>
            + Nota
          </button>
        ) : (
          <label className="set-notes grow">
            Nota para la próxima serie
            <input
              value={note}
              maxLength={500}
              autoFocus
              onChange={(e) => setNote(e.target.value)}
              placeholder="Técnica, sensaciones, molestias…"
            />
          </label>
        )}
      </div>
    </section>
  );
}

function SetRow({
  row,
  name,
  timed,
  unit,
  weightStep,
  suggestion,
  isCurrent,
  saving,
  onLog,
  onUpdate,
  onDelete,
}: {
  row: Row;
  name: string;
  timed: boolean;
  unit: WeightUnit;
  weightStep: number;
  suggestion: { reps: number | null; kg: number | null; last: WorkoutLog | null };
  isCurrent: boolean;
  saving: boolean;
  onLog: (input: Omit<SetInput, 'notes'>) => void;
  onUpdate: (log: WorkoutLog, input: SetInput) => void;
  onDelete: (log: WorkoutLog) => void;
}) {
  const { step, log } = row;
  const fromLog = () => ({ kg: fmt(log ? logWeight(log, unit) : null), reps: fmt(amountOf(log, timed)) });
  const fromSuggestion = () => ({ kg: fmt(suggestion.kg), reps: fmt(suggestion.reps) });
  const [v, setV] = useState(log ? fromLog() : fromSuggestion());
  const touched = useRef(false);
  const [focus, setFocus] = useState(false);
  const shownIn = useRef(unit);
  // The hint hides a moment after the field loses focus (so a tap reaching a
  // button still counts); the pending timer is cleared on unmount, or on a
  // new focus, so it cannot hide the hint while the field is focused again.
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (focusTimer.current) clearTimeout(focusTimer.current);
    },
    [],
  );
  const cancelFocusTimer = () => {
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = null;
  };

  // A weight typed before switching kg ⇄ lb is converted, so it is not saved in the wrong unit.
  useEffect(() => {
    const from = shownIn.current;
    shownIn.current = unit;
    if (from === unit || log || !touched.current) return;
    setV((x) => {
      const n = parse(x.kg);
      return n === null ? x : { ...x, kg: fmt(convertWeight(n, from, unit)) };
    });
  }, [unit, log]);

  // Until the person types here, the row follows the set before it (the same as the last one).
  useEffect(() => {
    if (!log && !touched.current) setV(fromSuggestion());
  }, [suggestion.kg, suggestion.reps, log]);
  useEffect(() => {
    if (log) {
      touched.current = false;
      setV(fromLog());
    }
  }, [log?.id, log?.weight, log?.repetitions, unit]);

  const change = (k: 'kg' | 'reps', value: string) => {
    touched.current = true;
    setV((x) => ({ ...x, [k]: value }));
  };
  const reps = parse(v.reps);
  const kg = parse(v.kg);
  const valid = reps !== null && reps > 0;
  const dirty = !!log && (v.kg !== fromLog().kg || v.reps !== fromLog().reps);
  const type = SET_TYPES[step.type];
  const label = `serie ${step.setNo} de ${name}`;
  const input = { reps: reps ?? 0, kg: kg !== null && kg > 0 ? kg : null, timed };

  function tick() {
    if (log && !dirty) return onDelete(log);
    if (!valid) return;
    if (log) onUpdate(log, { ...input, notes: log.notes ?? '' });
    else onLog(input);
  }

  return (
    <>
      <tr className={`wk-row${log ? ' done' : ''}${isCurrent ? ' current' : ''}`} aria-current={isCurrent ? 'step' : undefined}>
        <th scope="row" className={`wk-setno${step.type !== 'normal' ? ` t-${step.type}` : ''}`} title={type.label}>
          {type.short || step.setNo}
          {type.short && <span className="sr-only"> {type.label}</span>}
        </th>
        <td>
          {suggestion.last ? (
            <button
              type="button"
              className="wk-prev"
              aria-label={`Copiar la última vez: ${setText(suggestion.last, unit)}`}
              onClick={() => {
                touched.current = true;
                setV({ kg: fmt(logWeight(suggestion.last!, unit)), reps: fmt(amountOf(suggestion.last, timed)) });
              }}
            >
              {setText(suggestion.last, unit).replace(' rep', '')}
            </button>
          ) : (
            <span className="muted">—</span>
          )}
        </td>
        <td>
          <input
            aria-label={`${unit === 'kg' ? 'Kg' : 'Lb'} ${label}`}
            inputMode="decimal"
            value={v.kg}
            placeholder="—"
            onFocus={(e) => {
              cancelFocusTimer();
              setFocus(true);
              e.target.select();
            }}
            onBlur={() => {
              cancelFocusTimer();
              focusTimer.current = setTimeout(() => setFocus(false), 150);
            }}
            onChange={(e) => change('kg', e.target.value)}
          />
        </td>
        <td>
          <input
            aria-label={`${timed ? 'Segundos' : 'Repeticiones'} ${label}`}
            inputMode="numeric"
            value={v.reps}
            placeholder="—"
            onFocus={(e) => e.target.select()}
            onChange={(e) => change('reps', e.target.value)}
          />
        </td>
        <td>
          <button
            type="button"
            className={`check${log && !dirty ? ' on' : ''}`}
            aria-pressed={!!log && !dirty}
            aria-label={log ? (dirty ? `Guardar cambios de la ${label}` : `Desmarcar ${label}`) : `Hecha ${label}`}
            disabled={saving || (!log && !valid)}
            onClick={tick}
          >
            {saving && !log ? '…' : dirty ? '💾' : '✓'}
          </button>
        </td>
      </tr>
      {focus && (
        <tr className="wk-steps-row">
          <td colSpan={5}>
            <div className="row center">
              {[-weightStep, weightStep].map((d) => (
                <button
                  key={d}
                  type="button"
                  className="ghost small"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => change('kg', bump(v.kg, d))}
                >
                  {d > 0 ? '+' : '−'}
                  {fmt(Math.abs(d))} {unit}
                </button>
              ))}
            </div>
          </td>
        </tr>
      )}
      {log?.notes && (
        <tr className="wk-note-row">
          <td colSpan={5} className="muted small">
            📝 {log.notes}
          </td>
        </tr>
      )}
    </>
  );
}
