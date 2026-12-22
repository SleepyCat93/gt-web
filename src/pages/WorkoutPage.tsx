import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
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
  heaviestSets,
  logSet,
  recentSessions,
  startSession,
  updateWorkoutLog,
  type Impression,
  type WorkoutLog,
} from '../api/training';
import { getActingAs } from '../api/acting';
import { useExercises } from '../hooks';
import { REP_UNIT, WEIGHT_UNIT_ID, convertWeight, isTimed, setWeightUnit, toSeconds, useWeightUnit, type WeightUnit } from '../lib/units';
import { dayString, dayToInstant, logInstant } from '../lib/date';
import { newId } from '../api/offline';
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
  SET_TYPES,
  type ActiveWorkout,
  type Step,
} from '../lib/workout';
import {
  addExercise,
  addSet,
  applyEdits,
  blocksOf,
  editsText,
  moveBlock,
  removeAddedSet,
  removeExercise,
  savedWeightStep,
  swapExercise,
  weightStep,
  type WorkoutEdits,
} from '../lib/workoutEdits';
import { recordOf, recordText } from '../lib/records';
import ExerciseCard, { type Row, type SetInput } from '../components/workout/ExerciseCard';
import { ExerciseActions, ExerciseChooser, ExerciseHistorySheet, ExerciseInfoSheet } from '../components/workout/ExerciseSheets';
import Loading from '../components/Loading';
import KeptImg from '../components/KeptImg';
import DoneSets from '../components/DoneSets';
import { RestAlertsAsk } from '../components/LockedAlerts';
import { setsLeftText } from '../lib/setsLeft';
import { playRestSound, unlockRestSound, useRestSound } from '../lib/restSound';
import { cancelRestEnd, scheduleRestEnd, type RestAlarm } from '../api/restAlarm';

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
function WeightStepper({
  value,
  onChange,
  unit,
  step,
}: {
  value: string;
  onChange: (v: string) => void;
  unit: WeightUnit;
  /** One tap on − or +, from the exercise's equipment. */
  step: number;
}) {
  const other: WeightUnit = unit === 'kg' ? 'lb' : 'kg';
  return (
    <Stepper
      label={unit === 'kg' ? 'Kg' : 'Lb'}
      value={value}
      onChange={onChange}
      step={step}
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
  image,
  exerciseIndex,
  exerciseCount,
  doneToday,
  previous,
  unit,
  weightStep,
  onDone,
  onSkip,
  onInfo,
  onActions,
  onDelete,
  onUpdated,
}: {
  step: Step;
  name: string;
  category: string | null;
  image: string | null;
  exerciseIndex: number;
  exerciseCount: number;
  doneToday: WorkoutLog[];
  previous: WorkoutLog[];
  unit: WeightUnit;
  weightStep: number;
  onDone: (reps: number, kg: number | null, timed: boolean, notes: string) => void;
  onSkip: () => void;
  onInfo: () => void;
  onActions: () => void;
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
      {image && <KeptImg className="now-img" src={image} alt="" loading="lazy" />}
      <div className="now-head">
        <button type="button" className="wk-thumb" onClick={onInfo} aria-label={`Cómo se hace: ${name}`}>
          {image ? <KeptImg src={image} alt="" loading="lazy" /> : <span aria-hidden="true">?</span>}
        </button>
        <div className="grow">
          <p className="muted small now-kicker">
            {category ?? 'Ejercicio'}
            {step.superset && ' · Superserie'}
            {timed && ' · Por tiempo'}
            {step.original && ' · Cambiado hoy'}
          </p>
          <h2 className="now-title">{name}</h2>
        </div>
        <button type="button" className="iconbtn" aria-label={`Opciones de ${name}`} onClick={onActions}>
          ⋯
        </button>
      </div>
      {/* The set's label (warm-up, back-off…) shares the line, so the buttons below never move */}
      <p className="now-set">
        Ejercicio {exerciseIndex} de {exerciseCount} · Serie {step.setNo} de {step.setsOfExercise}
        {step.type !== 'normal' && !step.set.comment && <span className="pill gap">{SET_TYPES[step.type].label}</span>}
        {step.set.comment && <span className="pill gap">{step.set.comment}</span>}
      </p>
      {(target || before) && (
        <p className="now-context">
          {target && <span>Objetivo: <strong>{target}</strong></span>}
          {target && before && <span aria-hidden="true"> · </span>}
          {before && <span className="now-prev">Última vez: {setText(before, unit)}</span>}
        </p>
      )}
      <form onSubmit={submit}>
        {timed && <Stopwatch target={plannedSeconds(step.set)} onStop={(sec) => setReps(String(sec))} />}
        <div className={withWeight ? 'steppers' : 'steppers one'}>
          {withWeight && <WeightStepper value={kg} onChange={setKg} unit={unit} step={weightStep} />}
          <Stepper label={timed ? 'Segundos' : 'Repeticiones'} value={reps} onChange={setReps} step={timed ? 5 : 1} />
        </div>
        {(!withWeight || !withNotes) && (
          <div className="row center">
            {!withWeight && (
              <button type="button" className="text-action add-weight" onClick={() => setWithWeight(true)}>
                + Añadir peso
              </button>
            )}
            {!withNotes && (
              <button type="button" className="text-action add-weight" onClick={() => setWithNotes(true)}>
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
        <button type="submit" className="done-btn">
          ✓ Serie hecha
        </button>
      </form>
      <button className="text-action skip" onClick={onSkip}>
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

type View = 'lista' | 'guiado';
const VIEW_KEY = 'gt.workoutView';
function loadView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'guiado' ? 'guiado' : 'lista';
  } catch {
    return 'lista';
  }
}

/** Which panel is open over the workout. */
type Open =
  | { kind: 'info'; exercise: number }
  | { kind: 'history'; exercise: number }
  | { kind: 'actions'; exercise: number }
  | { kind: 'swap'; exercise: number }
  | { kind: 'add' }
  | null;

/**
 * Today's workout: every set of every exercise in a table (or one set at a
 * time, in the gym order), the rest timer between sets, and a summary at the
 * end. Exercises can be swapped, added, taken off or moved for today only.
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
  const [view, setViewState] = useState<View>(loadView);
  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Private mode: the choice lasts until reload.
    }
  };
  const [open, setOpen] = useState<Open>(null);
  const [stepsVersion, setStepsVersion] = useState(0);

  const routines = useQuery({ queryKey: ['routines'], queryFn: listRoutines, staleTime: 60_000 });
  const routine =
    routines.data?.find((r) => r.id === asked) ?? (routines.data ? currentRoutine(routines.data, today, pickedRoutine(owner)) : null);
  const days = useQuery({
    queryKey: ['routine-days', routine?.id],
    queryFn: () => getRoutineDays(routine!.id),
    enabled: !!routine,
    staleTime: 60_000,
  });
  const logsKey = ['workout-logs', routine?.id, today];
  const dayLogs = useQuery({
    queryKey: logsKey,
    queryFn: () => getDayWorkoutLogs(routine!.id, today),
    enabled: !!routine,
    staleTime: 30_000,
  });
  const history = useQuery({
    queryKey: ['sessions', routine?.id],
    queryFn: () => recentSessions(routine!.id),
    enabled: !!routine,
    staleTime: 60_000,
  });

  // Today's planned day, or the one chosen to do instead (?dia=, or the one left half done).
  const askedDay = Number(params.get('dia')) || null;
  const chosenDay = askedDay ?? (routine ? loadWorkout(owner, routine.id, today)?.dayId ?? null : null);
  const planned = days.data?.find((d) => d.date === today);
  const entry = days.data && chosenDay ? entryFor(days.data, chosenDay, today) : planned;
  const plan = entry?.day && !entry.day.is_rest ? stepsOf(entry) : [];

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
  // Locally marked sets stay visible until the server's list carries them,
  // even when a refetch answers from the kept copy or the queue.
  const logs = useMemo(() => {
    const server = dayLogs.data ?? [];
    const pending = state?.pending ?? [];
    if (!pending.length) return server;
    const ids = new Set(server.map((l) => l.id));
    return [...server, ...pending.filter((l) => !ids.has(l.id))];
  }, [dayLogs.data, state?.pending]);
  // The server has them now: forget the local copies.
  useEffect(() => {
    if (!dayLogs.data?.length || !state?.pending?.length) return;
    const ids = new Set(dayLogs.data.map((l) => l.id));
    if (state.pending.some((l) => ids.has(l.id))) {
      update({ pending: state.pending.filter((l) => !ids.has(l.id)) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayLogs.data, state?.pending]);
  const edits = state?.edits ?? {};
  const edit = (next: WorkoutEdits) => update({ edits: next });

  const steps = applyEdits(plan, state?.edits, logs);
  const done = matchLogs(steps, logs, state?.placed);
  const allExercises = [...new Set([...steps.map((s) => s.exercise), ...plan.map((s) => s.exercise)])];
  const names = useExercises(allExercises);
  const stepExercises = [...new Set(steps.map((s) => s.exercise))].sort((a, b) => a - b);
  const startOfToday = dayToInstant(today, '00:00');
  const pastByExercise = useQuery({
    queryKey: ['exercise-history', stepExercises, today],
    queryFn: () => exerciseHistory(stepExercises, startOfToday),
    enabled: stepExercises.length > 0,
    staleTime: 5 * 60_000,
  });
  const heaviest = useQuery({
    queryKey: ['exercise-heaviest', stepExercises, today],
    queryFn: () => heaviestSets(stepExercises, startOfToday),
    enabled: stepExercises.length > 0,
    staleTime: 5 * 60_000,
  });

  const [cursor, setCursor] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const [impression, setImpression] = useState<Impression>('2');
  const [notes, setNotes] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [records, setRecords] = useState<{ exercise: number; text: string }[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const skippedKeys = state?.skipped ?? [];
  const skipped = steps.map((s, i) => (skippedKeys.includes(s.key) ? i : -1)).filter((i) => i >= 0);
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
  // The session being started, shared by sets logged while it is in flight,
  // keyed by the client-made session id so one id never opens two sessions.
  const starting = useRef<{ id: string; promise: Promise<string> } | null>(null);
  // Step keys whose send is in flight: a second tap never creates a second set.
  const syncing = useRef<Set<string>>(new Set());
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
  function moveRest(s: number) {
    const until = Math.max(Date.now(), (state!.restUntil ?? Date.now()) + s * 1000);
    if (until - Date.now() < 1000) return stopRest();
    restUntilNow.current = until;
    update({ restUntil: until });
    armRest(until);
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
  }, [current, finishing, view]);

  const previousOf = (exercise: number): WorkoutLog[] =>
    pastByExercise.data?.has(exercise)
      ? lastDay(pastByExercise.data.get(exercise)!)
      : lastTime(history.data ?? [], exercise, startOfToday);

  /** A set done today that beats every earlier one, if any. */
  function checkRecord(step: Step, log: WorkoutLog, before: WorkoutLog[]) {
    if (step.type === 'warmup') return;
    const earlier = [
      ...(heaviest.data?.get(step.exercise) ?? []),
      ...(pastByExercise.data?.get(step.exercise) ?? []),
      ...before.filter((l) => l.exercise === step.exercise),
    ];
    const r = recordOf(log, earlier, unit);
    if (!r) return;
    const text = `${names.get(step.exercise)?.name ?? 'Ejercicio'}: ${recordText(r, unit)}`;
    setRecords((rs) => [...rs.filter((x) => x.exercise !== step.exercise), { exercise: step.exercise, text }]);
    setToast(`🏆 ${text}`);
  }

  // Warm-ups are left out of the totals and the records.
  const warmLogIds = new Set(done.filter((l, i) => l && steps[i].type === 'warmup').map((l) => l!.id));
  const workLogs = logs.filter((l) => !warmLogIds.has(l.id));

  type AddInput = { step: Step; index: number; reps: number; kg: number | null; timed: boolean; notes: string };
  type AddJob = AddInput & { localId: string; sessionId: string };

  /**
   * Mark a set done on this device at once: its check, note and rest timer do
   * not wait for the backend. The log carries a client-made id, is kept in
   * `state.pending` (persisted with the workout), and is sent in the
   * background by the mutation below. A set already done, pending or being
   * sent is never logged twice.
   */
  function logStep(input: AddInput): boolean {
    const key = input.step.key;
    if (syncing.current.has(key) || done[input.index] || Object.values(state?.placed ?? {}).includes(key)) return false;
    const sessionId = state?.sessionId ?? newId();
    const local: WorkoutLog = {
      id: newId(),
      date: logInstant(today, '18:00'),
      session: sessionId,
      routine: routine!.id,
      iteration: entry?.iteration ?? null,
      slot_entry: input.step.free ? null : input.step.set.slot_entry_id,
      exercise: input.step.exercise,
      repetitions: input.reps,
      weight: input.kg,
      repetitions_unit: input.timed ? REP_UNIT.seconds : REP_UNIT.repetitions,
      weight_unit: input.kg !== null ? WEIGHT_UNIT_ID[unit] : null,
      notes: input.notes.trim() || null,
    };
    // Optimistic: cache, pending copy, cursor and rest start now.
    qc.setQueryData<WorkoutLog[]>(logsKey, (old) => (old?.some((l) => l.id === local.id) ? old : [...(old ?? []), local]));
    setState((st) =>
      st
        ? {
            ...st,
            sessionId,
            placed: { ...(st.placed ?? {}), [local.id]: key },
            pending: [...(st.pending ?? []).filter((l) => l.id !== local.id), local],
          }
        : st,
    );
    const rest = restAfter(steps, input.index);
    setCursor(input.index + 1);
    const until = rest > 0 ? Date.now() + rest * 1000 : null;
    restUntilNow.current = until;
    update({ restUntil: until, restTotal: rest, restAlarm: undefined });
    if (until) armRest(until);
    // Background send: the user never sees it wait.
    syncing.current.add(key);
    add.mutate({ ...input, localId: local.id, sessionId });
    return true;
  }

  const add = useMutation({
    mutationFn: async (input: AddJob) => {
      // Sets tapped together share the one startSession for this session id.
      if (!starting.current || starting.current.id !== input.sessionId) {
        const promise = startSession({
          id: input.sessionId,
          routineId: routine!.id,
          dayId: entry?.day?.id ?? null,
          start: new Date(state?.startedAt ?? Date.now()),
        }).then(
          (s) => {
            // The server may keep the client-made id or assign its own:
            // finish must close the session the server knows.
            setState((st) => (st ? { ...st, sessionId: s.id } : st));
            return s.id;
          },
          (e: unknown) => {
            if (starting.current?.id === input.sessionId) starting.current = null;
            throw e;
          },
        );
        starting.current = { id: input.sessionId, promise };
      }
      // The session the server knows (it may reassign the client-made id);
      // when queued, the answer carries the client-made id, as sent.
      const serverSessionId = await starting.current.promise;
      return logSet({
        id: input.localId,
        routineId: routine!.id,
        iteration: entry?.iteration ?? null,
        exercise: input.step.exercise,
        set: input.step.free ? null : input.step.set,
        repetitions: input.reps,
        weight: input.kg,
        weightUnit: unit,
        timed: input.timed,
        day: today,
        session: serverSessionId,
        notes: input.notes,
      });
    },
    onSuccess: (log, input) => {
      syncing.current.delete(input.step.key);
      // The server's version (same id, or a new one) replaces the local copy;
      // the pending copy is pruned once the day's list carries the set.
      qc.setQueryData<WorkoutLog[]>(logsKey, (old) => {
        const rest = (old ?? []).filter((l) => l.id !== input.localId && l.id !== log.id);
        return [...rest, log];
      });
      if (log.id !== input.localId) {
        setState((st) =>
          st
            ? {
                ...st,
                placed: { ...(st.placed ?? {}), [log.id]: input.step.key },
                pending: (st.pending ?? []).map((l) => (l.id === input.localId ? log : l)),
              }
            : st,
        );
      }
      // `workLogs` already holds the optimistic copy: the new set is not
      // "before" itself, or it never beats the record.
      checkRecord(input.step, log, workLogs.filter((l) => l.id !== input.localId && l.id !== log.id));
      qc.invalidateQueries({ queryKey: ['sessions', routine?.id] });
    },
    // A failed send never un-marks the set: the local copy stays in `pending`
    // (and in the outbox when the client queued it) and the check stays on.
    onError: (_e, input) => {
      syncing.current.delete(input.step.key);
    },
  });
  const change = useMutation({
    mutationFn: (input: { log: WorkoutLog; reps: number; kg: number | null; timed: boolean; notes: string }) =>
      updateWorkoutLog(input.log.id, { repetitions: input.reps, weight: input.kg, weightUnit: unit, notes: input.notes, timed: input.timed }),
    onSuccess: (log) => {
      const merge = (l: WorkoutLog) => (l.id === log.id ? { ...l, ...log } : l);
      qc.setQueryData<WorkoutLog[]>(logsKey, (old) => (old ?? []).map(merge));
      // A set still on its way is shown from its local copy: that one changes too.
      setState((st) => (st?.pending?.length ? { ...st, pending: st.pending.map(merge) } : st));
    },
  });
  const remove = useMutation({
    mutationFn: deleteWorkoutLog,
    onSuccess: (_v, id) => {
      qc.setQueryData<WorkoutLog[]>(logsKey, (old) => (old ?? []).filter((l) => l.id !== id));
      setState((st) =>
        st
          ? {
              ...st,
              pending: (st.pending ?? []).filter((l) => l.id !== id),
              placed: Object.fromEntries(Object.entries(st.placed ?? {}).filter(([logId]) => logId !== id)),
            }
          : st,
      );
      qc.invalidateQueries({ queryKey: ['workout-logs', routine?.id] });
    },
  });
  const changes = editsText(plan, steps, (id) => names.get(id)?.name ?? `Ejercicio ${id}`);
  const finish = useMutation({
    mutationFn: async () => {
      const sessionId = state?.sessionId ?? logs[0]?.session ?? null;
      const text = [notes.trim(), changes ? `Cambios de hoy: ${changes}` : ''].filter(Boolean).join('\n');
      if (sessionId && logs.length) await finishSession(sessionId, { end: new Date(), impression, notes: text });
    },
    onSuccess: () => {
      saveWorkout(null);
      starting.current = null;
      qc.invalidateQueries({ queryKey: ['sessions', routine?.id] });
      qc.invalidateQueries({ queryKey: ['workout-logs', routine?.id] });
      navigate('/ejercicios', { state: { workoutSaved: true } });
    },
  });

  if (routines.isLoading || days.isLoading || dayLogs.isLoading) return <Loading />;
  if (routines.isError || days.isError) return <p className="error">No se pudo cargar la rutina.</p>;
  if (!routine || !entry?.day || entry.day.is_rest || plan.length === 0)
    return (
      <section className="card">
        <h2>Hoy no toca entrenar</h2>
        <p className="muted small">En Ejercicios puedes elegir otro día de la rutina para hacerlo hoy, o apuntar series sueltas.</p>
        <Link to="/ejercicios">Volver a Ejercicios</Link>
      </section>
    );

  const doneCount = done.filter(Boolean).length;
  const countable = steps.filter((_, i) => done[i] || !skipped.includes(i)).length;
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
  const showSummary = finishing || (view === 'guiado' && current === null);
  const stepOf = (exercise: number) => {
    const auto = weightStep(names.get(exercise)?.equipment, nameOf(exercise), unit);
    return savedWeightStep(exercise, unit) ?? auto;
  };
  const rowsOf = (exercise: number): Row[] =>
    steps
      .map((s, i) => ({ step: s, index: i, log: done[i], skipped: skipped.includes(i) }))
      .filter((r) => r.step.exercise === exercise);

  /** Take off one set: the last one added today, else the last planned one not done. */
  function removeOneSet(exercise: number) {
    const next = removeAddedSet(edits, exercise);
    if (next) return edit(next);
    const last = rowsOf(exercise)
      .filter((r) => !r.log && !r.skipped)
      .pop();
    if (last) update({ skipped: [...skippedKeys, last.step.key] });
  }
  function closeAndRefresh() {
    setOpen(null);
    setFinishing(false);
    setConfirmEnd(false);
  }

  const logRow = (r: Row, input: SetInput): boolean => {
    unlockRestSound();
    return logStep({ step: r.step, index: r.index, ...input });
  };

  const sheet = (() => {
    if (!open) return null;
    if (open.kind === 'add')
      return (
        <ExerciseChooser
          title="Añadir ejercicio"
          exclude={order}
          onPick={(ex) => {
            qc.setQueryData(['exercise', ex.id], ex);
            edit(addExercise(edits, ex.id));
            closeAndRefresh();
          }}
          onClose={() => setOpen(null)}
        />
      );
    const ex = names.get(open.exercise);
    const rows = rowsOf(open.exercise);
    const first = rows[0]?.step;
    if (open.kind === 'info') return ex ? <ExerciseInfoSheet exercise={ex} onClose={() => setOpen(null)} /> : null;
    if (open.kind === 'history')
      return ex ? <ExerciseHistorySheet exercise={ex} before={startOfToday} unit={unit} onClose={() => setOpen(null)} /> : null;
    if (open.kind === 'swap')
      return (
        <ExerciseChooser
          title={`Cambiar ${ex?.name ?? 'ejercicio'} por…`}
          like={ex}
          exclude={order}
          onPick={(to) => {
            qc.setQueryData(['exercise', to.id], to);
            if (first) edit(swapExercise(edits, first, to.id));
            closeAndRefresh();
          }}
          onClose={() => setOpen(null)}
        />
      );
    const blocks = blocksOf(steps);
    const b = first ? blocks.indexOf(first.slot) : -1;
    return (
      <ExerciseActions
        exercise={ex}
        unit={unit}
        autoStep={weightStep(ex?.equipment, ex?.name ?? '', unit)}
        canMoveUp={b > 0}
        canMoveDown={b >= 0 && b < blocks.length - 1}
        canRemoveSet={rows.filter((r) => !r.log && !r.skipped).length > 0}
        hasDoneSets={rows.some((r) => r.log)}
        swapped={!!first?.original}
        onSwap={() => setOpen({ kind: 'swap', exercise: open.exercise })}
        onUndoSwap={() => {
          if (first?.original) edit(swapExercise(edits, first, first.original));
          setOpen(null);
        }}
        onRemove={() => {
          edit(removeExercise(edits, open.exercise));
          setOpen(null);
        }}
        onMove={(dir) => first && edit(moveBlock(steps, edits, first.slot, dir))}
        onRemoveSet={() => removeOneSet(open.exercise)}
        onStepChanged={() => setStepsVersion((v) => v + 1)}
        onClose={() => setOpen(null)}
      />
    );
  })();

  return (
    <div className={`workout${resting && view === 'lista' ? ' with-restbar' : ''}`} data-steps={stepsVersion}>
      <header className="wk-top">
        <Link to="/ejercicios" className="ghost-link" aria-label="Salir del entreno">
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

      <div className="wk-progress" aria-label={`${doneCount} de ${countable} series`}>
        <div className="bar">
          <div className="bar-fill ok-fill" style={{ width: `${countable ? (doneCount / countable) * 100 : 0}%` }} />
        </div>
        <span className="muted small">
          {doneCount} de {countable} series
        </span>
      </div>

      {!showSummary && (
        <div className="tabs wk-view" role="group" aria-label="Cómo ver el entreno">
          <button className={`tab${view === 'lista' ? ' on' : ''}`} aria-pressed={view === 'lista'} onClick={() => setView('lista')}>
            Lista
          </button>
          <button className={`tab${view === 'guiado' ? ' on' : ''}`} aria-pressed={view === 'guiado'} onClick={() => setView('guiado')}>
            Paso a paso
          </button>
        </div>
      )}

      {view === 'guiado' && !showSummary && (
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
                    update({ skipped: skippedKeys.filter((k) => !idx.some(([s]) => s.key === k)) });
                  }
                }}
              >
                {nameOf(id)} <span className="small">{n}/{idx.length}</span>
              </button>
            );
          })}
        </nav>
      )}

      {showSummary ? (
        <Summary
          logs={workLogs}
          unit={unit}
          elapsed={elapsed}
          pending={current !== null}
          previous={(history.data ?? []).find(
            (s) => s.day === entry.day!.id && s.datetime_start < startOfToday && s.logs.length > 0,
          )?.logs}
          records={records.map((r) => r.text)}
          changes={changes}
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
            starting.current = null;
            navigate('/ejercicios');
          }}
        />
      ) : view === 'lista' ? (
        <>
          {blocksOf(steps).map((slot) =>
            [...new Set(steps.filter((s) => s.slot === slot).map((s) => s.exercise))].map((id) => (
              <ExerciseCard
                key={`${slot}:${id}`}
                exercise={names.get(id)}
                rows={rowsOf(id)}
                previous={previousOf(id)}
                unit={unit}
                weightStep={stepOf(id)}
                current={current}
                onLog={logRow}
                onUpdate={(log, input) => change.mutate({ log, ...input })}
                onDelete={(log) => remove.mutate(log.id)}
                onRestore={(r) => update({ skipped: skippedKeys.filter((k) => k !== r.step.key) })}
                onActions={() => setOpen({ kind: 'actions', exercise: id })}
                onInfo={() => setOpen({ kind: 'info', exercise: id })}
                onHistory={() => setOpen({ kind: 'history', exercise: id })}
                onAddSet={() => edit(addSet(edits, id))}
              />
            )),
          )}
          <button className="add" onClick={() => setOpen({ kind: 'add' })}>
            + Añadir ejercicio
          </button>
          <button className="done-btn" onClick={() => setFinishing(true)}>
            Terminar entreno
          </button>
          {resting && <RestBar left={restLeft} next={nextText} alarm={state!.restAlarm} onAdd={moveRest} onSkip={stopRest} onAlertsOn={() => state?.restUntil && armRest(state.restUntil)} />}
        </>
      ) : resting ? (
        <RestPanel
          left={restLeft}
          total={state!.restTotal}
          next={nextText}
          alarm={state!.restAlarm}
          onAdd={moveRest}
          onSkip={stopRest}
          onAlertsOn={() => state?.restUntil && armRest(state.restUntil)}
        />
      ) : (
        step &&
        current !== null && (
          <SetPanel
            key={`${current}:${step.key}:${step.exercise}`}
            step={step}
            name={nameOf(step.exercise)}
            category={names.get(step.exercise)?.category ?? null}
            image={names.get(step.exercise)?.images?.[0] ?? null}
            exerciseIndex={order.indexOf(step.exercise) + 1}
            exerciseCount={order.length}
            doneToday={logs.filter((l) => l.exercise === step.exercise)}
            previous={previousOf(step.exercise)}
            unit={unit}
            weightStep={stepOf(step.exercise)}
            onDone={(reps, kg, timed, notes) => logStep({ step, index: current, reps, kg, timed, notes })}
            onSkip={() => {
              update({ skipped: [...skippedKeys, step.key] });
              setCursor(current + 1);
            }}
            onInfo={() => setOpen({ kind: 'info', exercise: step.exercise })}
            onActions={() => setOpen({ kind: 'actions', exercise: step.exercise })}
            onDelete={(id) => remove.mutate(id)}
            onUpdated={(log) => qc.setQueryData<WorkoutLog[]>(logsKey, (old) => (old ?? []).map((l) => (l.id === log.id ? log : l)))}
          />
        )
      )}
      {view === 'guiado' && !showSummary && step && (
        <UpNext order={order} steps={steps} done={done} current={step.exercise} nameOf={nameOf} unit={unit} />
      )}
      {view === 'guiado' && !showSummary && (
        <button className="add" onClick={() => setOpen({ kind: 'add' })}>
          + Añadir ejercicio
        </button>
      )}
      {(change.isError || remove.isError) && (
        <p className="error" role="alert">
          No se pudo guardar la serie. Revisa la conexión y vuelve a pulsar.
        </p>
      )}
      {add.isError && (
        <p className="error" role="alert">
          No se pudo guardar la serie. Desmárcala y vuelve a marcarla.
        </p>
      )}
      {toast && (
        <div className="toast wk-record" role="status">
          {toast}
        </div>
      )}
      {sheet}
    </div>
  );
}

/** The rest timer as a bar at the bottom, so the list stays in view. */
function RestBar({
  left,
  next,
  alarm,
  onAdd,
  onSkip,
  onAlertsOn,
}: {
  left: number;
  next: string | null;
  alarm: RestAlarm | undefined;
  onAdd: (s: number) => void;
  onSkip: () => void;
  onAlertsOn: () => void;
}) {
  return (
    <section className="card wk-restbar" aria-label="Descanso">
      <div className="row">
        <strong className="rest-clock-small" role="timer" aria-live="off">
          {clock(left)}
        </strong>
        <button className="ghost small" onClick={() => onAdd(-15)}>
          −15 s
        </button>
        <button className="ghost small" onClick={() => onAdd(15)}>
          +15 s
        </button>
        <button className="small" onClick={onSkip}>
          Saltar descanso
        </button>
      </div>
      {next && <p className="muted small">Siguiente: {next}</p>}
      {alarm === 'none' && <RestAlertsAsk onEnabled={onAlertsOn} />}
    </section>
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
  records,
  changes,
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
  /** New records of today, one line each. */
  records: string[];
  /** Exercises swapped, added or taken off today. */
  changes: string;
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
      {records.length > 0 && (
        <div className="wk-records" aria-label="Récords de hoy">
          <h3 className="small">🏆 Récords de hoy</h3>
          <ul>
            {records.map((r) => (
              <li key={r} className="small">
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}
      {changes && <p className="muted small">Cambios de hoy (los verá tu entrenador): {changes}</p>}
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
