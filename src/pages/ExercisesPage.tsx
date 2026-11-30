import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ExercisePicker from '../components/ExercisePicker';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  currentRoutine,
  deleteWorkoutLog,
  getDayWorkoutLogs,
  getExercise,
  getRoutineDays,
  listRoutines,
  logSet,
  recentSessions,
  type Exercise,
  type PlannedSet,
  type RoutineDay,
  type WorkoutLog,
} from '../api/training';
import { addDays, dayString, formatDay } from '../lib/date';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** Monday of the week that contains day. */
function mondayOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7;
  return addDays(day, -dow);
}

const num = (v: string | number | null | undefined) => (v === null || v === undefined ? null : Number(v));
const fmt = (n: number | null) => (n === null ? '' : String(Math.round(n * 100) / 100));

function useExercises(ids: number[]): Map<number, Exercise> {
  const unique = [...new Set(ids)];
  const results = useQueries({
    queries: unique.map((id) => ({ queryKey: ['exercise', id], queryFn: () => getExercise(id), staleTime: Infinity })),
  });
  const map = new Map<number, Exercise>();
  results.forEach((r) => r.data && map.set(r.data.id, r.data));
  return map;
}

/** Group the planned sets of a day by exercise, keeping the routine's order. */
function exercisesOf(day: RoutineDay): { exercise: number; sets: PlannedSet[] }[] {
  const out: { exercise: number; sets: PlannedSet[] }[] = [];
  for (const slot of day.slots)
    for (const set of slot.sets) {
      let group = out.find((g) => g.exercise === set.exercise);
      if (!group) out.push((group = { exercise: set.exercise, sets: [] }));
      group.sets.push(set);
    }
  return out;
}

const range = (a: number | null, b: number | null) => (a === null ? null : b !== null && b !== a ? `${fmt(a)}-${fmt(b)}` : fmt(a));

/** "8-12 rep × 40 kg", built here because wger's own text is in English. */
function targetText(set: PlannedSet | undefined): string | null {
  if (!set) return null;
  const reps = range(num(set.repetitions), num(set.max_repetitions));
  const kg = range(num(set.weight), num(set.max_weight));
  const rir = num(set.rir);
  const parts = [reps ? `${reps} rep` : null, kg ? `${kg} kg` : null].filter(Boolean).join(' × ');
  return [parts || null, rir !== null ? `RIR ${fmt(rir)}` : null].filter(Boolean).join(' · ') || null;
}

function planText(sets: PlannedSet[]): string {
  const first = sets[0];
  const parts = [`${sets.length} ${sets.length === 1 ? 'serie' : 'series'}`];
  const target = targetText(first);
  if (target) parts.push(target);
  const rest = num(first?.rest);
  if (rest) parts.push(`descanso ${fmt(rest)} s`);
  return parts.join(' · ');
}

function logText(l: WorkoutLog): string {
  const reps = num(l.repetitions);
  const kg = num(l.weight);
  return `${reps === null ? '–' : fmt(reps)} rep${kg ? ` × ${fmt(kg)} kg` : ''}`;
}

function ExerciseCard({
  name,
  sets,
  logs,
  canLog,
  onLog,
  onDelete,
  saving,
}: {
  name: string;
  sets: PlannedSet[];
  logs: WorkoutLog[];
  canLog: boolean;
  onLog: (set: PlannedSet | null, reps: number, kg: number | null) => void;
  onDelete: (id: string) => void;
  saving: boolean;
}) {
  // Exercises outside the plan have no planned sets.
  const next: PlannedSet | undefined = sets[Math.min(logs.length, sets.length - 1)];
  const last = logs[logs.length - 1];
  const [reps, setReps] = useState(fmt(num(last?.repetitions) ?? num(next?.repetitions)));
  const [kg, setKg] = useState(fmt(num(last?.weight) ?? num(next?.weight)));
  const planned = sets.length > 0;
  const done = planned && logs.length >= sets.length;
  // Two taps to delete, as elsewhere in the app.
  const [confirming, setConfirming] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const r = Number(reps.replace(',', '.'));
    if (!Number.isFinite(r) || r <= 0) return;
    const w = kg.trim() ? Number(kg.replace(',', '.')) : null;
    onLog(next ?? null, r, w !== null && Number.isFinite(w) ? w : null);
  }

  return (
    <section className="card" aria-label={name}>
      <div className="meal-head">
        <h2>{name}</h2>
        <span className={done ? 'ok small' : 'muted small'}>
          {planned ? `${logs.length}/${sets.length}` : logs.length}
        </span>
      </div>
      <p className="muted small">{planned ? planText(sets) : 'Fuera de la rutina'}</p>
      {sets[0]?.comment && <p className="small">{sets[0].comment}</p>}
      <ul className="results">
        {logs.map((l, i) => (
          <li key={l.id} className="draft">
            <span>
              Serie {i + 1}: {logText(l)}
            </span>
            {canLog &&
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
                <button className="ghost small" aria-label={`Quitar serie ${i + 1} de ${name}`} onClick={() => setConfirming(l.id)}>
                  ✕
                </button>
              ))}
          </li>
        ))}
      </ul>
      {canLog && (
        <form className="row" onSubmit={submit}>
          <label>
            Repeticiones
            <input inputMode="decimal" value={reps} onChange={(e) => setReps(e.target.value)} />
          </label>
          <label>
            Kg
            <input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} placeholder="sin peso" />
          </label>
          <button type="submit" disabled={saving} className={done ? 'ghost' : undefined}>
            {done ? '+ Serie extra' : `✓ Serie ${logs.length + 1}`}
          </button>
        </form>
      )}
    </section>
  );
}

/** Training: the routine's week, the selected day's exercises to log, and recent sessions. */
export default function ExercisesPage() {
  const qc = useQueryClient();
  const today = dayString();
  // Reports link here with ?day=YYYY-MM-DD.
  const [params] = useSearchParams();
  const asked = params.get('day');
  const [startDay] = useState(asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today);
  const [selected, setSelected] = useState(startDay);
  const [chosen, setChosen] = useState<number | null>(null);

  const routines = useQuery({ queryKey: ['routines'], queryFn: listRoutines });
  const routine =
    routines.data?.find((r) => r.id === chosen) ?? (routines.data ? currentRoutine(routines.data, startDay) : null);

  const days = useQuery({
    queryKey: ['routine-days', routine?.id],
    queryFn: () => getRoutineDays(routine!.id),
    enabled: !!routine,
  });
  const dayLogs = useQuery({
    queryKey: ['workout-logs', routine?.id, selected],
    queryFn: () => getDayWorkoutLogs(routine!.id, selected),
    enabled: !!routine,
  });
  const history = useQuery({
    queryKey: ['sessions', routine?.id],
    queryFn: () => recentSessions(routine!.id),
    enabled: !!routine,
  });

  const entry = days.data?.find((d) => d.date === selected);
  const groups = entry?.day && !entry.day.is_rest ? exercisesOf(entry) : [];
  // Exercises done that day outside the plan: logged ones plus the one just picked.
  const [picking, setPicking] = useState(false);
  const [added, setAdded] = useState<{ day: string; exercise: number }[]>([]);
  const planned = new Set(groups.map((g) => g.exercise));
  const extras = [
    ...new Set([
      ...(dayLogs.data ?? []).map((l) => l.exercise),
      ...added.filter((a) => a.day === selected).map((a) => a.exercise),
    ]),
  ].filter((id) => !planned.has(id));
  const names = useExercises([
    ...groups.map((g) => g.exercise),
    ...extras,
    ...(history.data ?? []).flatMap((s) => s.logs.map((l) => l.exercise)),
  ]);

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['workout-logs', routine?.id] }),
      qc.invalidateQueries({ queryKey: ['sessions', routine?.id] }),
    ]);
  const add = useMutation({ mutationFn: logSet, onSuccess: refresh });
  const remove = useMutation({ mutationFn: deleteWorkoutLog, onSuccess: refresh });

  if (routines.isLoading) return <p className="muted">Cargando…</p>;
  if (routines.isError) return <p className="error">No se pudieron cargar las rutinas.</p>;
  if (!routine)
    return (
      <>
        <header className="topbar">
          <h1 className="day">Ejercicios</h1>
        </header>
        <section className="card">
          <p>Aún no tienes ninguna rutina.</p>
          <p className="muted small">Crea la tuya o espera a que tu entrenador te prepare una.</p>
          <Link className="add" to="/ejercicios/rutina/nueva">
            + Nueva rutina
          </Link>
        </section>
      </>
    );

  const monday = mondayOf(selected);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const canLog = selected <= today && !!entry?.day && !entry.day.is_rest;
  const dayName = (id: number | null) => days.data?.find((d) => d.day?.id === id)?.day?.name;

  return (
    <>
      <header className="topbar">
        <h1 className="day">Ejercicios</h1>
      </header>

      {routines.data && routines.data.length > 1 ? (
        <label>
          Rutina
          <select value={routine.id} onChange={(e) => setChosen(Number(e.target.value))}>
            {routines.data.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="muted">{routine.name}</p>
      )}
      <div className="links">
        <Link to={`/ejercicios/rutina/${routine.id}`}>Editar rutina</Link>
        <Link to="/ejercicios/rutina/nueva">+ Nueva rutina</Link>
      </div>

      <section className="card" aria-label="Semana">
        <div className="cal-head">
          <button className="ghost small" aria-label="Semana anterior" onClick={() => setSelected(addDays(selected, -7))}>
            ‹
          </button>
          <strong>{formatDay(selected)}</strong>
          <span className="row">
            {selected !== today && (
              <button className="ghost small" onClick={() => setSelected(today)}>
                Ir a hoy
              </button>
            )}
            <button className="ghost small" aria-label="Semana siguiente" onClick={() => setSelected(addDays(selected, 7))}>
              ›
            </button>
          </span>
        </div>
        <div className="cal-grid">
          {week.map((d, i) => {
            const e = days.data?.find((x) => x.date === d);
            const training = !!e?.day && !e.day.is_rest;
            return (
              <button
                key={d}
                className={`cal-day${d === today ? ' today' : ''}${d === selected ? ' sel' : ''}`}
                aria-label={`${formatDay(d)}${training ? `: ${e!.day!.name}` : ''}`}
                onClick={() => setSelected(d)}
              >
                {WEEKDAYS[i]}
                <br />
                {Number(d.slice(8))}
                {training && <span className="dot" />}
              </button>
            );
          })}
        </div>
      </section>

      {days.isLoading && <p className="muted">Cargando rutina…</p>}
      {days.data && !entry && <p className="muted">Este día está fuera de la rutina.</p>}
      {entry && (!entry.day || entry.day.is_rest) && (
        <section className="card">
          <h2>Descanso</h2>
          <p className="muted small">
            {entry.day ? 'Este día no toca entrenar.' : 'Sin entreno: la rutina vuelve a empezar el lunes.'}
          </p>
        </section>
      )}
      {entry?.day && !entry.day.is_rest && (
        <>
          <h2 className="section-title">{entry.day.name}</h2>
          {entry.day.description && <p className="muted small">{entry.day.description}</p>}
          {selected > today && <p className="muted small">Podrás registrar las series ese día.</p>}
          {groups.map((g) => (
            <ExerciseCard
              key={`${selected}-${g.exercise}`}
              name={names.get(g.exercise)?.name ?? '…'}
              sets={g.sets}
              logs={(dayLogs.data ?? []).filter((l) => l.exercise === g.exercise)}
              canLog={canLog}
              saving={add.isPending}
              onLog={(set, reps, kg) =>
                add.mutate({
                  routineId: routine.id,
                  iteration: entry.iteration,
                  exercise: g.exercise,
                  set,
                  repetitions: reps,
                  weight: kg,
                  day: selected,
                })
              }
              onDelete={(id) => remove.mutate(id)}
            />
          ))}
        </>
      )}

      {extras.map((id) => (
        <ExerciseCard
          key={`${selected}-extra-${id}`}
          name={names.get(id)?.name ?? '…'}
          sets={[]}
          logs={(dayLogs.data ?? []).filter((l) => l.exercise === id)}
          canLog={selected <= today}
          saving={add.isPending}
          onLog={(_set, reps, kg) =>
            add.mutate({
              routineId: routine.id,
              iteration: entry?.iteration ?? null,
              exercise: id,
              repetitions: reps,
              weight: kg,
              day: selected,
            })
          }
          onDelete={(logId) => remove.mutate(logId)}
        />
      ))}
      {add.isError && (
        <p className="error" role="alert">
          No se pudo guardar la serie.
        </p>
      )}
      {selected <= today &&
        (picking ? (
          <section className="card" aria-label="Añadir ejercicio">
            <ExercisePicker
              onPick={(e) => {
                setAdded((a) => [...a, { day: selected, exercise: e.id }]);
                qc.setQueryData(['exercise', e.id], e);
                setPicking(false);
              }}
              onCancel={() => setPicking(false)}
            />
          </section>
        ) : (
          <button className="add" onClick={() => setPicking(true)}>
            + Añadir ejercicio
          </button>
        ))}

      <h2 className="section-title">Historial</h2>
      <section className="card" aria-label="Historial">
        {history.data?.every((s) => s.logs.length === 0) && <p className="muted">Aún no hay entrenamientos registrados.</p>}
        <ul className="results">
          {(history.data ?? []).filter((s) => s.logs.length > 0).map((s) => {
            const exercises = [...new Set(s.logs.map((l) => l.exercise))];
            return (
              <li key={s.id} className="draft">
                <span>
                  <strong>{formatDay(dayString(new Date(s.datetime_start)))}</strong>
                  {dayName(s.day) ? ` · ${dayName(s.day)}` : ''}
                  <br />
                  <span className="muted small">
                    {s.logs.length} {s.logs.length === 1 ? 'serie' : 'series'}
                    {exercises.length > 0 && ` · ${exercises.map((id) => names.get(id)?.name ?? '…').join(', ')}`}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
