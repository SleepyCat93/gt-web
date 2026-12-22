import { useWeightUnit } from '../lib/units';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addDay,
  addExerciseToDay,
  createRoutine,
  deleteDay,
  deleteSlot,
  getExercise,
  getRoutineStructure,
  planOf,
  renameDay,
  savePlan,
  updateRoutine,
  type DayStructure,
  type EntryStructure,
  type Exercise,
  type ExercisePlan,
} from '../api/training';
import { addDays, dayString } from '../lib/date';
import ExercisePicker from '../components/ExercisePicker';
import DeleteRoutine from '../components/DeleteRoutine';
import Loading from '../components/Loading';

const DEFAULT_PLAN: ExercisePlan = { sets: 3, repetitions: 8, maxRepetitions: 12, weight: null, rest: 90 };

/** Next Monday (or today when it is Monday): routines repeat by weeks. */
function nextMonday(): string {
  const today = dayString();
  const dow = new Date().getDay();
  return dow === 1 ? today : addDays(today, (8 - dow) % 7);
}

const parse = (v: string): number | null => {
  const t = v.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const show = (n: number | null) => (n === null ? '' : String(n));

/** Inputs for sets, reps (range), kg and rest; calls onSave with the parsed plan. */
function PlanForm({
  initial,
  label,
  submitLabel,
  onSave,
  saving,
}: {
  initial: ExercisePlan;
  label: string;
  submitLabel: string;
  onSave: (p: ExercisePlan) => void;
  saving: boolean;
}) {
  const unit = useWeightUnit();
  const [timed, setTimed] = useState(!!initial.timed);
  const [f, setF] = useState({
    sets: show(initial.sets),
    repetitions: show(initial.repetitions),
    maxRepetitions: show(initial.maxRepetitions),
    weight: show(initial.weight),
    rest: show(initial.rest),
  });
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const plan: ExercisePlan = {
      sets: Math.round(parse(f.sets) ?? 0),
      repetitions: parse(f.repetitions),
      maxRepetitions: parse(f.maxRepetitions),
      weight: parse(f.weight),
      rest: f.rest.trim() ? Math.round(parse(f.rest) ?? 0) : null,
      timed,
    };
    if (plan.sets < 1) return setProblem('Pon al menos 1 serie.');
    if (plan.maxRepetitions !== null && plan.repetitions !== null && plan.maxRepetitions < plan.repetitions)
      return setProblem(
        timed ? 'El tiempo máximo no puede ser menor que el mínimo.' : 'El máximo de repeticiones no puede ser menor que el mínimo.',
      );
    if (plan.maxRepetitions !== null && plan.repetitions === null) plan.repetitions = plan.maxRepetitions;
    if (plan.maxRepetitions === plan.repetitions) plan.maxRepetitions = null;
    setProblem(null);
    onSave(plan);
  }

  return (
    <form className="plan" aria-label={label} onSubmit={submit}>
      <label>
        Series
        <input inputMode="numeric" value={f.sets} onChange={set('sets')} />
      </label>
      <label>
        Medir por
        <select value={timed ? 'time' : 'reps'} onChange={(e) => setTimed(e.target.value === 'time')}>
          <option value="reps">Repeticiones</option>
          <option value="time">Tiempo</option>
        </select>
      </label>
      <label>
        {timed ? 'Seg. mín.' : 'Reps mín.'}
        <input inputMode="numeric" value={f.repetitions} onChange={set('repetitions')} />
      </label>
      <label>
        {timed ? 'Seg. máx.' : 'Reps máx.'}
        <input inputMode="numeric" value={f.maxRepetitions} onChange={set('maxRepetitions')} />
      </label>
      <label>
        {unit === 'kg' ? 'Kg' : 'Lb'}
        <input inputMode="decimal" value={f.weight} onChange={set('weight')} placeholder="—" />
      </label>
      <label>
        Descanso (s)
        <input inputMode="numeric" value={f.rest} onChange={set('rest')} />
      </label>
      <button type="submit" className="small" disabled={saving}>
        {submitLabel}
      </button>
      {problem && (
        <p className="error small" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

function EntryRow({ entry, slotId, onChanged }: { entry: EntryStructure; slotId: number; onChanged: () => void }) {
  const unit = useWeightUnit();
  const exercise = useQuery({ queryKey: ['exercise', entry.exercise], queryFn: () => getExercise(entry.exercise), staleTime: Infinity });
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (p: ExercisePlan) => savePlan(entry, p, unit),
    onSuccess: () => {
      setSaved(true);
      onChanged();
    },
  });
  const remove = useMutation({ mutationFn: () => deleteSlot(slotId), onSuccess: onChanged });
  const name = exercise.data?.name ?? '…';

  return (
    <li className="entry">
      <div className="meal-head">
        <strong>{name}</strong>
        {confirming ? (
          <span className="row">
            <button className="small danger" onClick={() => remove.mutate()} disabled={remove.isPending}>
              Quitar
            </button>
            <button className="ghost small" onClick={() => setConfirming(false)}>
              No
            </button>
          </span>
        ) : (
          <button className="ghost small" aria-label={`Quitar ${name}`} onClick={() => setConfirming(true)}>
            ✕
          </button>
        )}
      </div>
      <PlanForm
        initial={planOf(entry, unit)}
        label={`Plan de ${name}`}
        submitLabel={saved && !save.isPending ? 'Guardado ✓' : 'Guardar'}
        saving={save.isPending}
        onSave={(p) => save.mutate(p)}
      />
      {save.isError && <p className="error small">No se pudo guardar.</p>}
    </li>
  );
}

function DayCard({ day, onChanged }: { day: DayStructure; onChanged: () => void }) {
  const unit = useWeightUnit();
  const [name, setName] = useState(day.name);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Exercise | null>(null);
  const [confirming, setConfirming] = useState(false);

  const rename = useMutation({ mutationFn: () => renameDay(day.id, name.trim()), onSuccess: onChanged });
  const remove = useMutation({ mutationFn: () => deleteDay(day.id), onSuccess: onChanged });
  const add = useMutation({
    mutationFn: (p: ExercisePlan) =>
      addExerciseToDay(day.id, Math.max(0, ...day.slots.map((s) => s.order)) + 1, picked!.id, p, unit),
    onSuccess: () => {
      setPicked(null);
      onChanged();
    },
  });

  return (
    <section className="card" aria-label={day.name}>
      <div className="meal-head">
        {day.is_rest ? (
          <h2>Descanso</h2>
        ) : (
          <label className="grow">
            <span className="muted small">Día {day.order}</span>
            <input
              value={name}
              aria-label={`Nombre del día ${day.order}`}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name.trim() !== day.name && rename.mutate()}
            />
          </label>
        )}
        {confirming ? (
          <span className="row">
            <button className="small danger" onClick={() => remove.mutate()} disabled={remove.isPending}>
              Borrar día
            </button>
            <button className="ghost small" onClick={() => setConfirming(false)}>
              No
            </button>
          </span>
        ) : (
          <button className="ghost small" aria-label={`Borrar ${day.is_rest ? 'descanso' : day.name}`} onClick={() => setConfirming(true)}>
            ✕
          </button>
        )}
      </div>

      {!day.is_rest && (
        <>
          <ul className="results">
            {day.slots.flatMap((slot) =>
              slot.entries.map((entry) => <EntryRow key={entry.id} entry={entry} slotId={slot.id} onChanged={onChanged} />),
            )}
          </ul>
          {picked ? (
            <div className="entry">
              <strong>{picked.name}</strong>
              <PlanForm
                initial={DEFAULT_PLAN}
                label={`Plan de ${picked.name}`}
                submitLabel="Añadir"
                saving={add.isPending}
                onSave={(p) => add.mutate(p)}
              />
              <button className="ghost small" onClick={() => setPicked(null)}>
                Cancelar
              </button>
              {add.isError && <p className="error small">No se pudo añadir.</p>}
            </div>
          ) : picking ? (
            <ExercisePicker
              onPick={(e) => {
                setPicked(e);
                setPicking(false);
              }}
              onCancel={() => setPicking(false)}
            />
          ) : (
            <button className="add" onClick={() => setPicking(true)}>
              + Añadir ejercicio
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** Create a routine, or edit its name, dates, days and exercises. Changes save as you go. */
export default function RoutineEditorPage() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const qc = useQueryClient();

  const structure = useQuery({
    queryKey: ['routine-structure', Number(id)],
    queryFn: () => getRoutineStructure(Number(id)),
    enabled: !isNew,
  });

  const [name, setName] = useState('');
  const [start, setStart] = useState(nextMonday());
  const [weeks, setWeeks] = useState('8');
  // The form is filled on the routine's first load only: a refetch (after
  // adding an exercise or a day, or a background refresh) must not erase
  // edits that have not been saved yet.
  const filledFor = useRef<number | null>(null);
  useEffect(() => {
    if (!structure.data || filledFor.current === Number(id)) return;
    filledFor.current = Number(id);
    setName(structure.data.name);
    setStart(structure.data.start);
    const days = (Date.parse(structure.data.end) - Date.parse(structure.data.start)) / 86_400_000;
    setWeeks(String(Math.max(1, Math.round((days + 1) / 7))));
  }, [structure.data, id]);

  const end = () => addDays(start, Math.max(1, Number(weeks) || 1) * 7 - 1);

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['routine-structure', Number(id)] }),
      qc.invalidateQueries({ queryKey: ['routine-days'] }),
      qc.invalidateQueries({ queryKey: ['routines'] }),
      qc.invalidateQueries({ queryKey: ['routine-library'] }),
    ]);

  const saveRoutine = useMutation({
    mutationFn: async () => {
      if (isNew) return createRoutine({ name: name.trim(), start, end: end() });
      return updateRoutine(Number(id), { name: name.trim(), start, end: end() });
    },
    onSuccess: async (r) => {
      await refresh();
      if (isNew) navigate(`/ejercicios/rutina/${r.id}`, { replace: true });
    },
  });

  const days = [...(structure.data?.days ?? [])].sort((a, b) => a.order - b.order);
  const nextOrder = Math.max(0, ...days.map((d) => d.order)) + 1;
  const newDay = useMutation({
    mutationFn: (rest: boolean) =>
      addDay(Number(id), nextOrder, rest ? 'Descanso' : `Día ${days.filter((d) => !d.is_rest).length + 1}`, rest),
    onSuccess: refresh,
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) saveRoutine.mutate();
  }

  return (
    <div className="desk-reading">
      <header className="topbar">
        <button className="ghost" onClick={() => navigate('/ejercicios')} aria-label="Volver">
          ‹
        </button>
        <h1 className="day">{isNew ? 'Nueva rutina' : 'Editar rutina'}</h1>
      </header>

      <form className="card" onSubmit={onSubmit} aria-label="Datos de la rutina">
        <label>
          Nombre
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="p. ej. Fuerza 3 días" />
        </label>
        <div className="row">
          <label>
            Empieza
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            Semanas
            <input inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value)} />
          </label>
        </div>
        <button type="submit" disabled={!name.trim() || saveRoutine.isPending}>
          {isNew ? 'Crear rutina' : 'Guardar datos'}
        </button>
        {saveRoutine.isError && <p className="error">No se pudo guardar la rutina.</p>}
      </form>

      {!isNew && (
        <>
          <p className="muted small">
            Los días se repiten en este orden desde la fecha de inicio, uno por día. Al acabar la lista se espera al lunes
            siguiente, así que empieza en lunes y pon días de descanso entre los de entreno.
          </p>
          {structure.isLoading && <Loading small />}
          {days.map((d) => (
            <DayCard key={d.id} day={d} onChanged={refresh} />
          ))}
          <div className="row">
            <button className="add grow" onClick={() => newDay.mutate(false)} disabled={newDay.isPending}>
              + Día de entreno
            </button>
            <button className="add grow" onClick={() => newDay.mutate(true)} disabled={newDay.isPending}>
              + Día de descanso
            </button>
          </div>
          {structure.data && (
            <section className="card" aria-label="Borrar rutina">
              <DeleteRoutine
                full
                routine={{ id: Number(id), name: structure.data.name }}
                onDeleted={() => navigate('/ejercicios', { replace: true })}
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}
