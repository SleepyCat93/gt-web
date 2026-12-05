import { useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import ExercisePicker from '../components/ExercisePicker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  currentRoutine,
  pickRoutine,
  pickedRoutine,
  deleteWorkoutLog,
  getDayWorkoutLogs,
  getRoutineDays,
  listRoutines,
  logSet,
  recentSessions,
  type PlannedSet,
  type RoutineDay,
  type WorkoutLog,
} from '../api/training';
import { addDays, dayString, formatDay } from '../lib/date';
import { WARM_UP, entryFor, planText, fmt, loadWorkout, trainingDays, workoutLink, logWeight, num, plannedSeconds, plannedWeight, setText, timedSet } from '../lib/workout';
import { isTimed, toSeconds, usuallyTimed, useWeightUnit, type WeightUnit } from '../lib/units';
import { getActingAs } from '../api/acting';
import { useExercises } from '../hooks';
import Loading from '../components/Loading';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** Monday of the week that contains day. */
function mondayOf(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7;
  return addDays(day, -dow);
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

function ExerciseCard({
  name,
  sets,
  logs,
  canLog,
  onLog,
  onDelete,
  saving,
  showForm = true,
}: {
  /** false while the guided workout is the way to log (the «Apuntar sin guía» switch shows it). */
  showForm?: boolean;
  name: string;
  sets: PlannedSet[];
  logs: WorkoutLog[];
  canLog: boolean;
  onLog: (set: PlannedSet | null, reps: number, kg: number | null, unit: WeightUnit, timed: boolean) => void;
  onDelete: (id: string) => void;
  saving: boolean;
}) {
  // Exercises outside the plan have no planned sets.
  const next: PlannedSet | undefined = sets[Math.min(logs.length, sets.length - 1)];
  const last = logs[logs.length - 1];
  const unit = useWeightUnit();
  const planned = sets.length > 0;
  // Planned sets say whether they are timed; outside the plan the person chooses.
  const [timedChoice, setTimedChoice] = useState(last ? isTimed(last.repetitions_unit) : usuallyTimed(name));
  const timed = planned ? timedSet(next) : timedChoice;
  const lastAmount = (() => {
    const v = num(last?.repetitions);
    return v === null || !last || isTimed(last.repetitions_unit) !== timed ? null : toSeconds(v, last.repetitions_unit);
  })();
  const [reps, setReps] = useState(fmt(lastAmount ?? (timed ? plannedSeconds(next) : num(next?.repetitions))));
  const [kg, setKg] = useState(fmt((last && logWeight(last, unit)) ?? plannedWeight(next, unit)));
  const done = planned && logs.length >= sets.length;
  // Two taps to delete, as elsewhere in the app.
  const [confirming, setConfirming] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const r = Number(reps.replace(',', '.'));
    if (!Number.isFinite(r) || r <= 0) return;
    const w = kg.trim() ? Number(kg.replace(',', '.')) : null;
    onLog(next ?? null, r, w !== null && Number.isFinite(w) ? w : null, unit, timed);
  }

  return (
    <section className="card" aria-label={name}>
      <div className="meal-head">
        <h2>{name}</h2>
        <span className={done ? 'ok small' : 'muted small'}>
          {planned ? `${logs.length}/${sets.length}` : logs.length}
        </span>
      </div>
      {/* A label every set shares: a short one (Back-off, Top set…) is a tag on the plan, a longer one a note. Per-set labels are already in the plan text. */}
      {(() => {
        const shared = sets.length > 0 && sets.every((x) => x.comment && x.comment === sets[0].comment) && !WARM_UP.test(sets[0].comment ?? '') ? sets[0].comment!.trim() : '';
        const tag = shared.length > 0 && shared.length <= 20;
        return (
          <>
            <p className="muted small">
              {planned ? planText(sets, unit) : 'Fuera de la rutina'}
              {tag && <span className="pill gap">{shared}</span>}
            </p>
            {shared && !tag && <p className="small note">Nota: {shared}</p>}
          </>
        );
      })()}
      <ul className="results">
        {logs.map((l, i) => (
          <li key={l.id} className="draft">
            <span>
              Serie {i + 1}: {setText(l, unit)}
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
      {canLog && showForm && (
        <form className="row" onSubmit={submit}>
          {!planned && (
            <label className="check inline-check">
              <input type="checkbox" checked={timedChoice} onChange={(e) => setTimedChoice(e.target.checked)} />
              Por tiempo
            </label>
          )}
          <label>
            {timed ? 'Segundos' : 'Repeticiones'}
            <input inputMode="decimal" value={reps} onChange={(e) => setReps(e.target.value)} />
          </label>
          <label>
            {unit === 'kg' ? 'Kg' : 'Lb'}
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

/**
 * Do another day of the routine today (plans change: a meeting on leg day…).
 * On a rest day it shows open; on a training day it is a small link.
 */
function OtherDay({ days, routineId, open = false }: { days: { id: number; name: string }[]; routineId: number; open?: boolean }) {
  const [shown, setShown] = useState(open);
  const [pick, setPick] = useState(days[0]?.id ?? 0);
  if (!days.length) return null;
  if (!shown)
    return (
      <button className="ghost small other-day" onClick={() => setShown(true)}>
        Otro día de la rutina
      </button>
    );
  return (
    <div className="other-day-pick" role="group" aria-label="Entrenar otro día">
      <p className="small">{open ? '¿Entrenas hoy igualmente? Elige qué día de la rutina hacer:' : 'Elige qué día de la rutina hacer hoy:'}</p>
      <div className="row">
        <select aria-label="Día de la rutina" value={pick} onChange={(e) => setPick(Number(e.target.value))}>
          {days.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <Link className="start grow" to={workoutLink(routineId, pick)}>
          ▶ Empezar entreno guiado
        </Link>
      </div>
    </div>
  );
}

/** Training: the routine's week, the selected day's exercises to log, and recent sessions. */
export default function ExercisesPage() {
  const qc = useQueryClient();
  const today = dayString();
  // Reports link here with ?day=YYYY-MM-DD.
  const [params] = useSearchParams();
  const saved = (useLocation().state as { workoutSaved?: boolean } | null)?.workoutSaved;
  const asked = params.get('day');
  const [startDay] = useState(asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today);
  const [selected, setSelected] = useState(startDay);
  const [chosen, setChosen] = useState<number | null>(null);

  const routines = useQuery({ queryKey: ['routines'], queryFn: listRoutines });
  const routine =
    routines.data?.find((r) => r.id === chosen) ?? (routines.data ? currentRoutine(routines.data, startDay, pickedRoutine(getActingAs()?.id ?? null)) : null);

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

  const plannedDay = days.data?.find((d) => d.date === selected);
  // A day done instead of the planned one (guided workout on another day): show that day.
  const doneSession = history.data?.find((x) => x.id === dayLogs.data?.find((l) => l.session)?.session);
  const swapped =
    days.data && doneSession?.day && doneSession.day !== plannedDay?.day?.id ? entryFor(days.data, doneSession.day, selected) : null;
  const entry = swapped ?? plannedDay;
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

  const inProgress = routine ? loadWorkout(getActingAs()?.id ?? null, routine.id, today) : null;
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['workout-logs', routine?.id] }),
      qc.invalidateQueries({ queryKey: ['sessions', routine?.id] }),
    ]);
  // Sets added later that day join the day's session (also one already finished).
  // Today the guided workout logs the sets; the quick form is one tap away.
  const [quick, setQuick] = useState(false);
  const daySession = (dayLogs.data ?? []).find((l) => l.session)?.session ?? null;
  const add = useMutation({ mutationFn: logSet, onSuccess: refresh });
  const remove = useMutation({ mutationFn: deleteWorkoutLog, onSuccess: refresh });

  if (routines.isLoading) return <Loading cards={3} />;
  if (routines.isError) return <p className="error">No se pudieron cargar las rutinas.</p>;
  if (!routine)
    return (
      <>
        <header className="topbar">
          <h1 className="sr-only">Ejercicios</h1>
        </header>
        <section className="card">
          <p>Aún no tienes ninguna rutina.</p>
          <p className="muted small">Crea la tuya o espera a que tu entrenador te prepare una.</p>
          <Link className="add" to="/ejercicios/rutina/nueva">
            + Nueva rutina
          </Link>{' '}
          <Link className="button-link" to="/ejercicios/biblioteca">
            Biblioteca
          </Link>{' '}
          <Link className="button-link" to="/ejercicios/progreso">
            Progreso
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
        <h1 className="sr-only">Ejercicios</h1>
      </header>
      {saved && (
        <p className="notice" role="status">
          ✓ Entreno guardado. ¡Buen trabajo!
        </p>
      )}

      {routines.data && routines.data.length > 1 ? (
        <label>
          Rutina
          <select value={routine.id} onChange={(e) => {
              const id = Number(e.target.value);
              setChosen(id);
              pickRoutine(getActingAs()?.id ?? null, id);
            }}>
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
      <div className="links pills">
        <Link to={`/ejercicios/rutina/${routine.id}`}>Editar rutina</Link>
        <Link to="/ejercicios/biblioteca">Biblioteca</Link>
        <Link to="/ejercicios/progreso">Progreso</Link>
        <Link to="/ejercicios/rutina/nueva">+ Nueva rutina</Link>
      </div>

      {/* On a desktop: the day's exercises on the left, the week and the history on the right. */}
      <div className="split">
        <section className="card split-side" aria-label="Semana">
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

        <div className="split-main">
          {days.isLoading && <Loading text="Cargando rutina…" />}
          {days.data && !entry && <p className="muted">Este día está fuera de la rutina.</p>}
          {entry && (!entry.day || entry.day.is_rest) && (
            <section className="card">
              <h2>Descanso</h2>
              <p className="muted small">
                {entry.day ? 'Este día no toca entrenar.' : 'Sin entreno: la rutina vuelve a empezar el lunes.'}
              </p>
              {selected === today &&
                days.data &&
                (inProgress ? (
                  <Link className="start" to={workoutLink(routine.id, inProgress.dayId)}>
                    ▶ Seguir con el entreno guiado
                  </Link>
                ) : (
                  <OtherDay days={trainingDays(days.data)} routineId={routine.id} open />
                ))}
            </section>
          )}
          {entry?.day && !entry.day.is_rest && (
            <>
              <h2 className="section-title">{entry.day.name}</h2>
              {swapped && (
                <p className="muted small">
                  Hecho en lugar {plannedDay?.day && !plannedDay.day.is_rest ? `de ${plannedDay.day.name}` : 'del descanso'}.
                </p>
              )}
              {entry.day.description && <p className="muted small">{entry.day.description}</p>}
              {selected > today && <p className="muted small">Podrás registrar las series ese día.</p>}
              {selected === today && groups.length > 0 && (
                <>
                  <Link className="start" to={workoutLink(routine.id, inProgress?.dayId ?? (swapped ? entry.day.id : null))}>
                    {inProgress
                      ? '▶ Seguir con el entreno guiado'
                      : (dayLogs.data ?? []).length > 0
                        ? '▶ Abrir el entreno guiado'
                        : '▶ Empezar entreno guiado'}
                  </Link>
                  <div className="row quick-row">
                    {!inProgress && !swapped && (dayLogs.data ?? []).length === 0 && days.data && (
                      <OtherDay days={trainingDays(days.data).filter((d) => d.id !== entry.day!.id)} routineId={routine.id} />
                    )}
                    <button className="ghost small quick-toggle" aria-pressed={quick} onClick={() => setQuick(!quick)}>
                      {quick ? 'Ocultar apuntar rápido' : '✎ Apuntar sin guía'}
                    </button>
                  </div>
                </>
              )}
              {groups.map((g) => (
                <ExerciseCard
                  key={`${selected}-${g.exercise}`}
                  name={names.get(g.exercise)?.name ?? '…'}
                  sets={g.sets}
                  logs={(dayLogs.data ?? []).filter((l) => l.exercise === g.exercise)}
                  canLog={canLog}
                  showForm={quick || !(selected === today && groups.length > 0)}
                  saving={add.isPending}
                  onLog={(set, reps, kg, weightUnit, timed) =>
                    add.mutate({
                      routineId: routine.id,
                      iteration: entry.iteration,
                      exercise: g.exercise,
                      set,
                      repetitions: reps,
                      weight: kg,
                      weightUnit,
                      timed,
                      session: daySession,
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
              onLog={(_set, reps, kg, weightUnit, timed) =>
                add.mutate({
                  routineId: routine.id,
                  iteration: entry?.iteration ?? null,
                  exercise: id,
                  repetitions: reps,
                  weight: kg,
                  weightUnit,
                  timed,
                  session: daySession,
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

        </div>

        <div className="split-after">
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
        </div>
      </div>
    </>
  );
}
