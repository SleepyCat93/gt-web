import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  exercisesOfCategory,
  searchExercises,
  type Exercise,
  type WorkoutLog,
} from '../../api/training';
import { api, type Page } from '../../api/client';
import Sheet from '../Sheet';
import KeptImg from '../KeptImg';
import { LineChart } from '../Chart';
import { progressByExercise } from '../../lib/progress';
import { localDay } from '../../lib/reports';
import { shortDay } from '../../lib/date';
import { setText } from '../../lib/workout';
import { WEIGHT_STEPS, savedWeightStep, saveWeightStep } from '../../lib/workoutEdits';
import type { WeightUnit } from '../../lib/units';

const n = (v: number) => (Math.round(v * 10) / 10).toLocaleString('es-ES');

/** How it is done: pictures, video, steps and muscles, with the author of the pictures. */
export function ExerciseInfoSheet({ exercise, onClose }: { exercise: Exercise; onClose: () => void }) {
  const images = exercise.images ?? [];
  return (
    <Sheet title={exercise.name} onClose={onClose}>
      {exercise.video ? (
        <video className="wk-media" src={exercise.video} controls playsInline muted loop preload="metadata" poster={images[0]} />
      ) : (
        images[0] && <KeptImg className="wk-media" src={images[0]} alt={`Cómo se hace: ${exercise.name}`} loading="lazy" decoding="async" />
      )}
      {images.length > 1 && (
        <div className="wk-media-more">
          {images.slice(1, 4).map((src) => (
            <KeptImg key={src} src={src} alt="" loading="lazy" />
          ))}
        </div>
      )}
      {!images.length && !exercise.video && <p className="muted small">Este ejercicio aún no tiene foto ni vídeo.</p>}
      {exercise.description ? (
        <p className="wk-desc">{exercise.description}</p>
      ) : (
        <p className="muted small">Sin explicación todavía. Pregunta a tu entrenador.</p>
      )}
      {!!exercise.muscles?.length && (
        <p className="small">
          <strong>Músculos:</strong> {exercise.muscles.join(', ')}
          {!!exercise.musclesSecondary?.length && <span className="muted"> · secundarios: {exercise.musclesSecondary.join(', ')}</span>}
        </p>
      )}
      {!!exercise.equipment?.length && (
        <p className="small">
          <strong>Material:</strong> {exercise.equipment.join(', ')}
        </p>
      )}
      {exercise.author && <p className="muted sub">Autoría: {exercise.author} · CC BY-SA</p>}
    </Sheet>
  );
}

/** The last days of one exercise and its estimated 1RM, without leaving the workout. */
export function ExerciseHistorySheet({
  exercise,
  before,
  unit,
  onClose,
}: {
  exercise: Exercise;
  /** Only days before today. */
  before: string;
  unit: WeightUnit;
  onClose: () => void;
}) {
  const logs = useQuery({
    queryKey: ['exercise-history-long', exercise.id, before],
    queryFn: () =>
      api<Page<WorkoutLog>>(
        `/api/v2/workoutlog/?exercise=${exercise.id}&date__lt=${encodeURIComponent(before)}&ordering=-date&limit=300`,
      ).then((p) => p.results),
  });
  const list = logs.data ?? [];
  const progress = progressByExercise(list, unit)[0];
  const byDay = new Map<string, WorkoutLog[]>();
  for (const l of list) {
    const d = localDay(l.date);
    byDay.set(d, [...(byDay.get(d) ?? []), l]);
  }
  const days = [...byDay.entries()].slice(0, 5);
  return (
    <Sheet title={`Historial · ${exercise.name}`} onClose={onClose}>
      {logs.isLoading && <p className="muted small">Cargando…</p>}
      {logs.isError && <p className="error small">No se pudo cargar el historial.</p>}
      {logs.data && !list.length && <p className="muted small">Es la primera vez que lo haces. ¡A por ello!</p>}
      {progress && (
        <div className="tiles">
          {progress.best && (
            <div className="tile">
              <span className="muted small">Mejor serie</span>
              <strong>
                {n(progress.best.weight)} {unit} × {progress.best.reps}
              </strong>
            </div>
          )}
          {progress.max && (
            <div className="tile">
              <span className="muted small">1RM estimado</span>
              <strong>
                {n(progress.max.value)} {unit}
              </strong>
            </div>
          )}
          <div className="tile">
            <span className="muted small">Días</span>
            <strong>{progress.days.length}</strong>
          </div>
        </div>
      )}
      {progress && progress.maxByDay.length >= 2 && (
        <LineChart
          title="1RM estimado por día"
          data={progress.maxByDay}
          format={(v) => `${n(v)} ${unit}`}
          empty="Sin datos"
        />
      )}
      {!!days.length && (
        <ul className="results wk-history">
          {days.map(([day, sets]) => (
            <li key={day}>
              <strong className="small">{shortDay(day)}</strong>
              <span className="small">{[...sets].reverse().map((s) => setText(s, unit)).join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Pick an exercise to do instead of another (or to add): first those of the
 * same group, then any by name.
 */
export function ExerciseChooser({
  title,
  like,
  exclude,
  onPick,
  onClose,
}: {
  title: string;
  /** Suggest exercises of this one's group. */
  like?: Exercise;
  exclude: number[];
  onPick: (e: Exercise) => void;
  onClose: () => void;
}) {
  const [term, setTerm] = useState('');
  const search = useDebounced(term);
  const searching = search.trim().length >= 2;
  const similar = useQuery({
    queryKey: ['exercise-category', like?.categoryId],
    queryFn: () => exercisesOfCategory(like!.categoryId!),
    enabled: !!like?.categoryId && !searching,
    staleTime: 10 * 60_000,
  });
  const results = useQuery({
    queryKey: ['exercise-search', search],
    queryFn: () => searchExercises(search),
    enabled: searching,
  });
  const list = (searching ? results.data : similar.data)?.filter((e) => !exclude.includes(e.id)) ?? [];
  return (
    <Sheet title={title} onClose={onClose}>
      <label>
        Buscar ejercicio
        <input autoFocus placeholder="p. ej. press con mancuernas" value={term} onChange={(e) => setTerm(e.target.value)} />
      </label>
      {!searching && like?.categoryId && <p className="muted small">Del mismo grupo ({like.category}):</p>}
      {(results.isFetching || similar.isFetching) && <p className="muted small">Buscando…</p>}
      {(results.isError || similar.isError) && <p className="error small">La búsqueda falló.</p>}
      <ul className="results">
        {list.map((ex) => (
          <li key={ex.id}>
            <button className="result wk-result" onClick={() => onPick(ex)}>
              {ex.images?.[0] ? <img src={ex.images[0]} alt="" loading="lazy" /> : <span className="wk-noimg" aria-hidden="true" />}
              <span>
                <span>{ex.name}</span>
                {ex.category && <span className="muted small"> · {ex.category}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {searching && results.data?.length === 0 && <p className="muted small">Sin resultados.</p>}
    </Sheet>
  );
}

/** What can be done with one exercise of today's workout. */
export function ExerciseActions({
  exercise,
  unit,
  autoStep,
  canMoveUp,
  canMoveDown,
  canRemoveSet,
  hasDoneSets,
  swapped,
  onSwap,
  onUndoSwap,
  onRemove,
  onMove,
  onRemoveSet,
  onStepChanged,
  onClose,
}: {
  exercise: Exercise | undefined;
  unit: WeightUnit;
  autoStep: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canRemoveSet: boolean;
  hasDoneSets: boolean;
  swapped: boolean;
  onSwap: () => void;
  onUndoSwap: () => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  onRemoveSet: () => void;
  onStepChanged: () => void;
  onClose: () => void;
}) {
  const id = exercise?.id ?? 0;
  const [step, setStep] = useState<number | null>(() => savedWeightStep(id, unit));
  return (
    <Sheet title={exercise?.name ?? 'Ejercicio'} onClose={onClose}>
      <div className="wk-actions">
        <button className="ghost" onClick={onSwap} disabled={hasDoneSets}>
          🔄 Cambiar por otro ejercicio
        </button>
        {hasDoneSets && <p className="muted sub">Ya tiene series hechas: añade el otro ejercicio en su lugar.</p>}
        {swapped && (
          <button className="ghost" onClick={onUndoSwap} disabled={hasDoneSets}>
            ↩ Volver al ejercicio del plan
          </button>
        )}
        <div className="row">
          <button className="ghost grow" onClick={() => onMove(-1)} disabled={!canMoveUp}>
            ↑ Subir
          </button>
          <button className="ghost grow" onClick={() => onMove(1)} disabled={!canMoveDown}>
            ↓ Bajar
          </button>
        </div>
        <button className="ghost" onClick={onRemoveSet} disabled={!canRemoveSet}>
          − Quitar una serie
        </button>
        <button className="ghost danger-text" onClick={onRemove} disabled={hasDoneSets}>
          Quitar de hoy
        </button>
        <label>
          Salto de peso con − / +
          <select
            value={step ?? ''}
            onChange={(e) => {
              const v = e.target.value ? Number(e.target.value) : null;
              setStep(v);
              saveWeightStep(id, unit, v);
              onStepChanged();
            }}
          >
            <option value="">
              Automático ({n(autoStep)} {unit})
            </option>
            {WEIGHT_STEPS[unit].map((s) => (
              <option key={s} value={s}>
                {n(s)} {unit}
              </option>
            ))}
          </select>
        </label>
        <p className="muted sub">Los cambios son solo para hoy: la rutina de tu entrenador no cambia.</p>
      </div>
    </Sheet>
  );
}

