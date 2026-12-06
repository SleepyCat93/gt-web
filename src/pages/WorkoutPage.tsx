import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  currentRoutine,
  pickedRoutine,
  deleteWorkoutLog,
  exerciseHistory,
  finishSession,
  getDayWorkoutLogs,
  getRoutineDays,
  listRoutines,
  logSet,
  recentSessions,
  startSession,
  type Impression,
  type WorkoutLog,
} from '../api/training';
import { getActingAs } from '../api/acting';
import { useExercises } from '../hooks';
import { convertWeight, isTimed, setWeightUnit, toSeconds, useWeightUnit, type WeightUnit } from '../lib/units';
import { dayString, dayToInstant } from '../lib/date';
import {
  bump,
  clock,
  fmt,
  lastDay,
  lastTime,
  loadWorkout,
  entryFor,
  matchLogs,
  nextPending,
  num,
  restAfter,
  saveWorkout,
  setText,
  stepsOf,
  targetText,
  timedSet,
  plannedSeconds,
  plannedWeight,
  logWeight,
  totals,
  type ActiveWorkout,
  type Step,
} from '../lib/workout';
import Loading from '../components/Loading';
import DoneSets from '../components/DoneSets';
import { RestAlertsAsk } from '../components/LockedAlerts';
import { setsLeftText } from '../lib/setsLeft';
import { playRestSound, unlockRestSound, useRestSound } from '../lib/restSound';
import { cancelRestEnd, scheduleRestEnd, type RestAlarm } from '../api/restAlarm';

/** One tap on − or +: the smallest usual plate pair. */
const WEIGHT_STEP: Record<WeightUnit, number> = { kg: 2.5, lb: 5 };

/** The current time, ticking every second while mounted. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** Keep the screen on during the workout where the browser allows it. */
function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } };
    let lock: Sentinel | null = null;
    let gone = false;
    const take = () => {
      if (!nav.wakeLock || document.visibilityState !== 'visible') return;
      nav.wakeLock
        .request('screen')
        .then((l) => {
          if (gone) l.release().catch(() => {});
          else lock = l;
        })
        .catch(() => {});
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', take);
      lock?.release().catch(() => {});
    };
  }, []);
}

function Stepper({
  label,
  value,
  onChange,
  step,
  placeholder,
  extra,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  step: number;
  placeholder?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="stepper">
      <span className="stepper-label">
        {label}
        {extra}
      </span>
      <div className="stepper-row">
        <button type="button" className="ghost" aria-label={`Menos ${label.toLowerCase()}`} onClick={() => onChange(bump(value, -step))}>
          −
        </button>
        <input aria-label={label} inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="ghost" aria-label={`Más ${label.toLowerCase()}`} onClick={() => onChange(bump(value, step))}>
          +
        </button>
      </div>
    </div>
  );
}

/** Weight in the unit chosen, with a switch between kg and lb that converts what is typed. */
function WeightStepper({ value, onChange, unit }: { value: string; onChange: (v: string) => void; unit: WeightUnit }) {
  const other: WeightUnit = unit === 'kg' ? 'lb' : 'kg';
  return (
    <Stepper
      label={unit === 'kg' ? 'Kg' : 'Lb'}
      value={value}
      onChange={onChange}
      step={WEIGHT_STEP[unit]}
      placeholder="sin peso"
      extra={
        <button
          type="button"
          className="unit-toggle"
          aria-label={`Cambiar a ${other}`}
          onClick={() => {
            const n = Number(value.replace(',', '.'));
            if (value.trim() && Number.isFinite(n)) onChange(fmt(convertWeight(n, unit, other)));
            setWeightUnit(other);
          }}
        >
          {unit} ⇄ {other}
        </button>
      }
    />
  );
}

/** A stopwatch for timed sets; beeps when the planned time is reached. */
function Stopwatch({ target, onStop }: { target: number | null; onStop: (seconds: number) => void }) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const now = useNow();
  const elapsed = startedAt === null ? 0 : Math.max(0, (now - startedAt) / 1000);
  const beeped = useRef(false);
  useEffect(() => {
    if (startedAt !== null && target && elapsed >= target && !beeped.current) {
      beeped.current = true;
      playRestSound();
    }
  });
  return (
    <div className="stopwatch">
      <strong className="stopwatch-clock" role="timer" aria-label="Cronómetro">
        {clock(elapsed)}
      </strong>
      {target !== null && startedAt !== null && (
        <div className="bar">
          <div className="bar-fill ok-fill" style={{ width: `${Math.min(100, (elapsed / target) * 100)}%` }} />
        </div>
      )}
      {startedAt === null ? (
        <button
          type="button"
          className="ghost"
          onClick={() => {
            beeped.current = false;
            setStartedAt(Date.now());
          }}
        >
          ▶ Iniciar cronómetro
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            onStop(Math.round(elapsed));
            setStartedAt(null);
          }}
        >
          ■ Parar
        </button>
      )}
    </div>
  );
}

/** The set to do now: what is planned, what was done last time, and the numbers to save. */
function SetPanel({
  step,
  name,
  category,
  doneToday,
  previous,
  saving,
  unit,
  onDone,
  onSkip,
  onDelete,
  onUpdated,
}: {
  step: Step;
  name: string;
  category: string | null;
  doneToday: WorkoutLog[];
  previous: WorkoutLog[];
  saving: boolean;
  unit: WeightUnit;
  onDone: (reps: number, kg: number | null, timed: boolean, notes: string) => void;
  onSkip: () => void;
  onDelete: (id: string) => void;
  onUpdated: (log: WorkoutLog) => void;
}) {
  const timed = timedSet(step.set);
  const before = previous[step.setNo - 1] ?? previous[previous.length - 1];
  const lastToday = doneToday[doneToday.length - 1];
  const amount = (l: WorkoutLog | undefined) => {
    const v = num(l?.repetitions);
    if (!l || v === null || isTimed(l.repetitions_unit) !== timed) return null;
    return timed ? toSeconds(v, l.repetitions_unit) : v;
  };
  // Start from what was just done, else the plan, else last time.
  const [reps, setReps] = useState(
    fmt(amount(lastToday) ?? (timed ? plannedSeconds(step.set) : num(step.set.repetitions)) ?? amount(before)),
  );
  const startWeight =
    (lastToday && logWeight(lastToday, unit)) ?? plannedWeight(step.set, unit) ?? (before ? logWeight(before, unit) : null);
  const [kg, setKg] = useState(fmt(startWeight));
  // Timed sets (plank…) usually go without weight; show it only when there is one.
  const [withWeight, setWithWeight] = useState(!timed || startWeight !== null);
  const [notes, setNotes] = useState('');
  const [withNotes, setWithNotes] = useState(false);
  const target = targetText(step.set, unit);

  function submit(e: FormEvent) {
    e.preventDefault();
    const r = Number(reps.replace(',', '.'));
    if (!Number.isFinite(r) || r <= 0) return;
    const w = withWeight && kg.trim() ? Number(kg.replace(',', '.')) : null;
    // Browsers only play the end-of-rest sound later if it started after a tap.
    unlockRestSound();
    onDone(r, w !== null && Number.isFinite(w) && w > 0 ? w : null, timed, withNotes ? notes : '');
  }

  return (
    <section className="card now" aria-label="Serie actual">
      <p className="muted small now-kicker">
        {category ?? 'Ejercicio'}
        {step.superset && ' · Superserie'}
        {timed && ' · Por tiempo'}
      </p>
      <h2 className="now-title">{name}</h2>
      {/* The set's label (warm-up, back-off…) shares the line, so the buttons below never move */}
      <p className="now-set">
        Serie {step.setNo} de {step.setsOfExercise}
        {step.set.comment && <span className="pill gap">{step.set.comment}</span>}
      </p>
      {target && <p className="now-target">Objetivo: {target}</p>}
      {before && <p className="muted small">La última vez: {setText(before, unit)}</p>}
      <form onSubmit={submit}>
        {timed && <Stopwatch target={plannedSeconds(step.set)} onStop={(sec) => setReps(String(sec))} />}
        <div className={withWeight ? 'steppers' : 'steppers one'}>
          {withWeight && <WeightStepper value={kg} onChange={setKg} unit={unit} />}
          <Stepper label={timed ? 'Segundos' : 'Repeticiones'} value={reps} onChange={setReps} step={timed ? 5 : 1} />
        </div>
        {(!withWeight || !withNotes) && (
          <div className="row center">
            {!withWeight && (
              <button type="button" className="ghost small add-weight" onClick={() => setWithWeight(true)}>
                + Añadir peso
              </button>
            )}
            {!withNotes && (
              <button type="button" className="ghost small add-weight" onClick={() => setWithNotes(true)}>
                + Nota
              </button>
            )}
          </div>
        )}
        {withNotes && (
          <label className="set-notes">
            Nota de esta serie
            <input
              value={notes}
              maxLength={500}
              autoFocus
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Técnica, sensaciones, molestias…"
            />
          </label>
        )}
        <button type="submit" className="done-btn" disabled={saving}>
          {saving ? 'Guardando…' : '✓ Serie hecha'}
        </button>
      </form>
      <button className="ghost small skip" onClick={onSkip}>
        Saltar esta serie
      </button>
      <DoneSets logs={doneToday} unit={unit} editable onUpdated={onUpdated} onDelete={onDelete} />
    </section>
  );
}

function RestPanel({
  left,
  total,
  next,
  alarm,
  onAdd,
  onSkip,
  onAlertsOn,
}: {
  left: number;
  total: number;
  next: string | null;
  alarm: RestAlarm | undefined;
  onAdd: (s: number) => void;
  onSkip: () => void;
  /** Alerts were just allowed: set the alarm for this rest. */
  onAlertsOn: () => void;
}) {
  const r = 54;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? Math.min(1, Math.max(0, left / total)) : 0;
  return (
    <section className="card rest" aria-label="Descanso">
      <h2>Descanso</h2>
      <div className="rest-ring">
        <svg width="140" height="140" viewBox="0 0 140 140" aria-hidden="true">
          <circle className="ring-track" cx="70" cy="70" r={r} />
          <circle
            className="ring-fill"
            cx="70"
            cy="70"
            r={r}
            strokeDasharray={c}
            strokeDashoffset={c * (1 - frac)}
            transform="rotate(-90 70 70)"
          />
        </svg>
        <strong className="rest-clock" role="timer" aria-live="off">
          {clock(left)}
        </strong>
      </div>
      <div className="row center">
        <button className="ghost" onClick={() => onAdd(-15)}>
          −15 s
        </button>
        <button className="ghost" onClick={() => onAdd(15)}>
          +15 s
        </button>
        <button onClick={onSkip}>Saltar descanso</button>
      </div>
      {next && <p className="muted small center-text">Siguiente: {next}</p>}
      {alarm === 'none' && <RestAlertsAsk onEnabled={onAlertsOn} />}
    </section>
  );
}

const IMPRESSIONS: { value: Impression; label: string }[] = [
  { value: '1', label: '😣 Mal' },
  { value: '2', label: '😐 Normal' },
  { value: '3', label: '💪 Bien' },
];

/**
 * Guided workout: one set at a time in the gym order, the rest timer between
 * sets, and a summary at the end. Today only; other days use the plain list.
 */
export default function WorkoutPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const today = dayString();
  const [params] = useSearchParams();
  const asked = Number(params.get('rutina'));
  const owner = getActingAs()?.id ?? null;
  const now = useNow();
  const unit = useWeightUnit();
  const sound = useRestSound();
  useWakeLock();

  const routines = useQuery({ queryKey: ['routines'], queryFn: listRoutines });
  const routine =
    routines.data?.find((r) => r.id === asked) ?? (routines.data ? currentRoutine(routines.data, today, pickedRoutine(owner)) : null);
  const days = useQuery({
    queryKey: ['routine-days', routine?.id],
    queryFn: () => getRoutineDays(routine!.id),
    enabled: !!routine,
  });
  const logsKey = ['workout-logs', routine?.id, today];
  const dayLogs = useQuery({
    queryKey: logsKey,
    queryFn: () => getDayWorkoutLogs(routine!.id, today),
    enabled: !!routine,
  });
  const history = useQuery({
    queryKey: ['sessions', routine?.id],
    queryFn: () => recentSessions(routine!.id),
    enabled: !!routine,
  });

  // Today's planned day, or the one chosen to do instead (?dia=, or the one left half done).
  const askedDay = Number(params.get('dia')) || null;
  const chosenDay = askedDay ?? (routine ? loadWorkout(owner, routine.id, today)?.dayId ?? null : null);
  const planned = days.data?.find((d) => d.date === today);
  const entry = days.data && chosenDay ? entryFor(days.data, chosenDay, today) : planned;
  const steps = entry?.day && !entry.day.is_rest ? stepsOf(entry) : [];
  const logs = dayLogs.data ?? [];
  const done = matchLogs(steps, logs);
  const names = useExercises(steps.map((s) => s.exercise));
  const stepExercises = [...new Set(steps.map((s) => s.exercise))].sort((a, b) => a - b);
  const pastByExercise = useQuery({
    queryKey: ['exercise-history', stepExercises, today],
    queryFn: () => exerciseHistory(stepExercises, dayToInstant(today, '00:00')),
    enabled: stepExercises.length > 0,
    staleTime: 5 * 60_000,
  });

  // The workout in progress survives a reload or the app going to the background.
  const [state, setState] = useState<ActiveWorkout | null>(null);
  useEffect(() => {
    if (!routine || !dayLogs.data || !days.data || state) return;
    const kept = loadWorkout(owner, routine.id, today);
    // Opening another routine day starts that one instead of the one left open.
    const saved = kept && askedDay && kept.dayId !== askedDay && !dayLogs.data.length ? null : kept;
    const first = dayLogs.data[0];
    setState(
      saved ?? {
        owner,
        routineId: routine.id,
        day: today,
        dayId: chosenDay && chosenDay !== planned?.day?.id ? chosenDay : null,
        // Sets already saved today count as the start.
        sessionId: first?.session ?? null,
        startedAt: first ? new Date(first.date).getTime() : Date.now(),
        restUntil: null,
        restTotal: 0,
        skipped: [],
      },
    );
  }, [routine, dayLogs.data, days.data, state, owner, today, askedDay, chosenDay, planned]);
  useEffect(() => {
    if (state) saveWorkout(state);
  }, [state]);
  const update = (patch: Partial<ActiveWorkout>) => setState((s) => (s ? { ...s, ...patch } : s));

  const [cursor, setCursor] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const [impression, setImpression] = useState<Impression>('2');
  const [notes, setNotes] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);

  const skipped = state?.skipped ?? [];
  const current = nextPending(done, skipped, cursor);
  const resting = !!state?.restUntil && state.restUntil > now;
  const restLeft = state?.restUntil ? (state.restUntil - now) / 1000 : 0;

  // Rest over: signal once and go back to the set. In the Android app the
  // notification set for this moment rings instead (it also lowers music).
  const signalled = useRef<number | null>(null);
  useEffect(() => {
    if (state?.restUntil && state.restUntil <= now && signalled.current !== state.restUntil) {
      signalled.current = state.restUntil;
      if (state.restAlarm !== 'native') playRestSound(sound);
      update({ restUntil: null });
    }
  });

  // The alarm for the screen locked: set with each rest, moved with ±15 s, cancelled when skipped.
  const restUntilNow = useRef<number | null>(null);
  restUntilNow.current = state?.restUntil ?? null;
  function armRest(until: number) {
    const seconds = Math.round((until - Date.now()) / 1000);
    void scheduleRestEnd(seconds, sound).then((alarm) => {
      // Skipped or moved meanwhile: this one is not wanted any more.
      if (restUntilNow.current !== until) {
        if (restUntilNow.current === null) void cancelRestEnd(alarm);
        return;
      }
      update({ restAlarm: alarm });
    });
  }
  function stopRest() {
    if (state?.restUntil && state.restUntil > Date.now() && state.restAlarm) void cancelRestEnd(state.restAlarm);
    update({ restUntil: null });
  }
  // Leaving the workout in the middle of a rest: nothing should ring later.
  const restOnLeave = useRef<{ until: number | null; alarm?: RestAlarm }>({ until: null });
  restOnLeave.current = { until: state?.restUntil ?? null, alarm: state?.restAlarm };
  useEffect(
    () => () => {
      const r = restOnLeave.current;
      if (r.until && r.until > Date.now() && r.alarm) void cancelRestEnd(r.alarm);
    },
    [],
  );

  // Keep the chip of the exercise in progress in view.
  const chips = useRef<HTMLElement>(null);
  const [chipsMore, setChipsMore] = useState({ left: false, right: false });
  const measureChips = () => {
    const el = chips.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setChipsMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  };
  // Only when the set in progress changes: the clock re-renders every second, and scrolling
  // on every render snapped the strip back while the person was swiping it.
  useEffect(() => {
    chips.current?.querySelector<HTMLElement>('.wk-chip.on')?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
    measureChips();
  }, [current, finishing]);

  const add = useMutation({
    mutationFn: async (input: { step: Step; index: number; reps: number; kg: number | null; timed: boolean; notes: string }) => {
      let sessionId = state?.sessionId ?? null;
      if (!sessionId) {
        const s = await startSession({
          routineId: routine!.id,
          dayId: entry?.day?.id ?? null,
          start: new Date(state?.startedAt ?? Date.now()),
        });
        sessionId = s.id;
        update({ sessionId });
      }
      return logSet({
        routineId: routine!.id,
        iteration: entry?.iteration ?? null,
        exercise: input.step.exercise,
        set: input.step.set,
        repetitions: input.reps,
        weight: input.kg,
        weightUnit: unit,
        timed: input.timed,
        day: today,
        session: sessionId,
        notes: input.notes,
      });
    },
    onSuccess: (log, input) => {
      qc.setQueryData<WorkoutLog[]>(logsKey, (old) => [...(old ?? []), log]);
      const rest = restAfter(steps, input.index);
      setCursor(input.index + 1);
      const until = rest > 0 ? Date.now() + rest * 1000 : null;
      restUntilNow.current = until;
      update({ restUntil: until, restTotal: rest, restAlarm: undefined });
      if (until) armRest(until);
      qc.invalidateQueries({ queryKey: ['sessions', routine?.id] });
    },
  });
  const remove = useMutation({
    mutationFn: deleteWorkoutLog,
    onSuccess: (_v, id) => {
      qc.setQueryData<WorkoutLog[]>(logsKey, (old) => (old ?? []).filter((l) => l.id !== id));
      qc.invalidateQueries({ queryKey: ['workout-logs', routine?.id] });
    },
  });
  const finish = useMutation({
    mutationFn: async () => {
      const sessionId = state?.sessionId ?? logs[0]?.session ?? null;
      if (sessionId && logs.length) await finishSession(sessionId, { end: new Date(), impression, notes: notes.trim() });
    },
    onSuccess: () => {
      saveWorkout(null);
      qc.invalidateQueries({ queryKey: ['sessions', routine?.id] });
      qc.invalidateQueries({ queryKey: ['workout-logs', routine?.id] });
      navigate('/ejercicios', { state: { workoutSaved: true } });
    },
  });

  if (routines.isLoading || days.isLoading || dayLogs.isLoading) return <Loading cards={1} />;
  if (routines.isError || days.isError) return <p className="error">No se pudo cargar la rutina.</p>;
  if (!routine || !entry?.day || entry.day.is_rest || steps.length === 0)
    return (
      <section className="card">
        <h2>Hoy no toca entrenar</h2>
        <p className="muted small">En Ejercicios puedes elegir otro día de la rutina para hacerlo hoy, o apuntar series sueltas.</p>
        <Link to="/ejercicios">Volver a Ejercicios</Link>
      </section>
    );

  const doneCount = done.filter(Boolean).length;
  const elapsed = state ? (now - state.startedAt) / 1000 : 0;
  const order = [...new Set(steps.map((s) => s.exercise))];
  const step = current !== null ? steps[current] : null;
  const nameOf = (id: number) => names.get(id)?.name ?? '…';
  const nextText = (() => {
    if (current === null) return null;
    const s = steps[current];
    const t = targetText(s.set, unit);
    return `${nameOf(s.exercise)} · serie ${s.setNo} de ${s.setsOfExercise}${t ? ` · ${t}` : ''}`;
  })();
  const showSummary = finishing || current === null;

  return (
    <div className="workout">
      <header className="wk-top">
        <Link to="/ejercicios" className="ghost-link" aria-label="Salir del entreno guiado">
          ‹ Salir
        </Link>
        <div className="wk-title">
          <strong>{entry.day.name}</strong>
          <span className="muted small" role="timer" aria-label="Tiempo de entreno">
            {clock(elapsed)}
          </span>
        </div>
        {!showSummary ? (
          <button className="ghost small" onClick={() => setFinishing(true)}>
            Terminar
          </button>
        ) : (
          <span />
        )}
      </header>

      <div className="wk-progress" aria-label={`${doneCount} de ${steps.length} series`}>
        <div className="bar">
          <div className="bar-fill ok-fill" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </div>
        <span className="muted small">
          {doneCount} de {steps.length} series
        </span>
      </div>

      <nav
        className={`wk-chips${chipsMore.left ? ' more-left' : ''}${chipsMore.right ? ' more-right' : ''}`}
        ref={chips}
        onScroll={measureChips}
        aria-label="Ejercicios del día"
      >
        {order.map((id) => {
          const idx = steps.map((s, i) => [s, i] as const).filter(([s]) => s.exercise === id);
          const n = idx.filter(([, i]) => done[i]).length;
          const on = step?.exercise === id && !showSummary;
          return (
            <button
              key={id}
              className={`wk-chip${on ? ' on' : ''}${n === idx.length ? ' full' : ''}`}
              aria-current={on ? 'step' : undefined}
              onClick={() => {
                // Jump to its first set not done; sets skipped earlier come back.
                const first = idx.find(([, i]) => !done[i]);
                if (first) {
                  setCursor(first[1]);
                  setFinishing(false);
                  setConfirmEnd(false);
                  stopRest();
                  update({ skipped: skipped.filter((i) => steps[i]?.exercise !== id) });
                }
              }}
            >
              {nameOf(id)} <span className="small">{n}/{idx.length}</span>
            </button>
          );
        })}
      </nav>

      {showSummary ? (
        <Summary
          logs={logs}
          unit={unit}
          elapsed={elapsed}
          pending={current !== null}
          previous={(history.data ?? []).find(
            (s) => s.day === entry.day!.id && s.datetime_start < dayToInstant(today, '00:00') && s.logs.length > 0,
          )?.logs}
          impression={impression}
          setImpression={setImpression}
          notes={notes}
          setNotes={setNotes}
          saving={finish.isPending}
          error={finish.isError}
          confirmEnd={confirmEnd}
          onBack={() => {
            setFinishing(false);
            setConfirmEnd(false);
          }}
          onSave={() => {
            if (current !== null && !confirmEnd) setConfirmEnd(true);
            else finish.mutate();
          }}
          onDiscard={() => {
            saveWorkout(null);
            navigate('/ejercicios');
          }}
        />
      ) : resting ? (
        <RestPanel
          left={restLeft}
          total={state!.restTotal}
          next={nextText}
          alarm={state!.restAlarm}
          onAdd={(s) => {
            const until = Math.max(Date.now(), (state!.restUntil ?? Date.now()) + s * 1000);
            if (until - Date.now() < 1000) return stopRest();
            restUntilNow.current = until;
            update({ restUntil: until });
            armRest(until);
          }}
          onSkip={stopRest}
          onAlertsOn={() => state?.restUntil && armRest(state.restUntil)}
        />
      ) : (
        step &&
        current !== null && (
          <SetPanel
            key={current}
            step={step}
            name={nameOf(step.exercise)}
            category={names.get(step.exercise)?.category ?? null}
            doneToday={logs.filter((l) => l.exercise === step.exercise)}
            previous={
              pastByExercise.data?.has(step.exercise)
                ? lastDay(pastByExercise.data.get(step.exercise)!)
                : lastTime(history.data ?? [], step.exercise, dayToInstant(today, '00:00'))
            }
            saving={add.isPending}
            unit={unit}
            onDone={(reps, kg, timed, notes) => add.mutate({ step, index: current, reps, kg, timed, notes })}
            onSkip={() => {
              update({ skipped: [...skipped, current] });
              setCursor(current + 1);
            }}
            onDelete={(id) => remove.mutate(id)}
            onUpdated={(log) => qc.setQueryData<WorkoutLog[]>(logsKey, (old) => (old ?? []).map((l) => (l.id === log.id ? log : l)))}
          />
        )
      )}
      {!showSummary && step && <UpNext order={order} steps={steps} done={done} current={step.exercise} nameOf={nameOf} unit={unit} />}
      {add.isError && (
        <p className="error" role="alert">
          No se pudo guardar la serie. Revisa la conexión y vuelve a pulsar.
        </p>
      )}
    </div>
  );
}

/** The exercises still to do after the current one, so the empty half of the screen says what comes next. */
function UpNext({
  order,
  steps,
  done,
  current,
  nameOf,
  unit,
}: {
  order: number[];
  steps: ReturnType<typeof stepsOf>;
  done: unknown[];
  current: number;
  nameOf: (id: number) => string;
  unit: WeightUnit;
}) {
  const rest = order
    .filter((id) => id !== current)
    .map((id) => {
      const mine = steps.map((s, i) => [s, i] as const).filter(([s]) => s.exercise === id);
      const left = mine.filter(([, i]) => !done[i]);
      return { id, left: left.length, total: mine.length, target: left[0] ? targetText(left[0][0].set, unit) : '' };
    })
    .filter((e) => e.left > 0);
  if (!rest.length) return null;
  return (
    <section className="card wk-upnext" aria-label="Lo que queda">
      <h2 className="muted small">Lo que queda</h2>
      <ol>
        {rest.slice(0, 4).map((e) => (
          <li key={e.id}>
            <strong>{nameOf(e.id)}</strong>
            <span className="muted small">
              {setsLeftText(e.left, e.total)}{e.target ? ` · ${e.target}` : ''}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Summary({
  logs,
  unit,
  elapsed,
  pending,
  previous,
  impression,
  setImpression,
  notes,
  setNotes,
  saving,
  error,
  confirmEnd,
  onBack,
  onSave,
  onDiscard,
}: {
  logs: WorkoutLog[];
  unit: WeightUnit;
  elapsed: number;
  pending: boolean;
  previous: WorkoutLog[] | undefined;
  impression: Impression;
  setImpression: (i: Impression) => void;
  notes: string;
  setNotes: (s: string) => void;
  saving: boolean;
  error: boolean;
  confirmEnd: boolean;
  onBack: () => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const t = totals(logs, unit);
  const before = previous ? totals(previous, unit) : null;
  const diff = before && before.volume > 0 ? Math.round(((t.volume - before.volume) / before.volume) * 100) : null;

  if (logs.length === 0)
    return (
      <section className="card wk-summary" aria-label="Resumen">
        <h2>Aún no has hecho ninguna serie</h2>
        <p className="muted small">Si sales ahora no se guarda nada.</p>
        <div className="row">
          {pending && (
            <button className="ghost" onClick={onBack}>
              Seguir entrenando
            </button>
          )}
          <button onClick={onDiscard}>Salir sin guardar</button>
        </div>
      </section>
    );

  return (
    <section className="card wk-summary" aria-label="Resumen">
      <h2>{pending ? 'Terminar el entreno' : '¡Entreno completado!'}</h2>
      <div className="tiles">
        <div className="tile">
          <span className="muted small">Duración</span>
          <strong>{clock(elapsed)}</strong>
        </div>
        <div className="tile">
          <span className="muted small">Series</span>
          <strong>{t.sets}</strong>
        </div>
        <div className="tile">
          <span className="muted small">Repeticiones</span>
          <strong>{fmt(t.reps)}</strong>
        </div>
        <div className="tile">
          <span className="muted small">Volumen</span>
          <strong>{Math.round(t.volume).toLocaleString('es-ES')} {unit}</strong>
          {diff !== null && (
            <span className={`small ${diff >= 0 ? 'ok' : 'warn'}`}>
              {diff >= 0 ? '+' : ''}
              {diff} % frente a la última vez
            </span>
          )}
        </div>
      </div>
      <fieldset className="plain">
        <legend className="small muted">¿Qué tal ha ido?</legend>
        <div className="tabs">
          {IMPRESSIONS.map((i) => (
            <button
              key={i.value}
              type="button"
              className={`tab${impression === i.value ? ' on' : ''}`}
              aria-pressed={impression === i.value}
              onClick={() => setImpression(i.value)}
            >
              {i.label}
            </button>
          ))}
        </div>
      </fieldset>
      <label>
        Notas (opcional)
        <textarea value={notes} rows={2} onChange={(e) => setNotes(e.target.value)} placeholder="Cómo te has sentido, molestias, cambios…" />
      </label>
      <div className="row">
        {pending && (
          <button className="ghost" onClick={onBack}>
            Seguir entrenando
          </button>
        )}
        <button className="grow" onClick={onSave} disabled={saving}>
          {saving ? 'Guardando…' : confirmEnd ? 'Sí, terminar' : 'Guardar y terminar'}
        </button>
      </div>
      {/* Below the buttons, so the second tap lands on the same place. */}
      {confirmEnd && <p className="warn small">Quedan series sin hacer. Pulsa otra vez para terminar igualmente.</p>}
      {error && (
        <p className="error" role="alert">
          No se pudo guardar el entreno.
        </p>
      )}
    </section>
  );
}
