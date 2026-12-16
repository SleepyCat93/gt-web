import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { logout } from '../api/auth';
import CycleSettingsCard from '../components/CycleSettingsCard';
import HealthConnectCard from '../components/HealthConnect';
import PasskeysCard from '../components/PasskeysCard';
import { AppLockCard } from '../components/AppLock';
import { InstallCard } from '../components/InstallHint';
import { deleteAccount, WrongPassword } from '../api/consent';
import { getAgreement, getMyTrainers, trainerName } from '../api/agreement';
import { collectMyData, downloadJson } from '../api/export';
import { ApiError } from '../api/client';
import { OfflineError } from '../api/net';
import { confirmSignOut } from '../api/offline';
import { updateGoals, type Goals } from '../api/nutrition';
import {
  changePassword,
  getClientGoal,
  getProfile,
  PasswordChangedSignInAgain,
  PasswordError,
  TIME_ZONES,
  updateClientGoal,
  updateProfile,
  type ClientGoal,
  type Profile,
} from '../api/profile';
import { keys, useActingAs, useDiary, useMyClients } from '../hooks';
import { dayString } from '../lib/date';
import { setWeightUnit, useWeightUnit } from '../lib/units';
import Footer from '../components/Footer';
import { APP_NAME } from '../legal/holder';
import { Wordmark } from '../components/Logo';
import Loading from '../components/Loading';
import ReportProblem from '../components/ReportProblem';
import RestAlarmCard from '../components/RestAlarmCard';

const toNumber = (v: string): number | null => {
  const t = v.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

function age(birthdate: string): number {
  const [y, m, d] = birthdate.split('-').map(Number);
  const now = new Date();
  return now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
}

function profileMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 403) return 'Los datos del perfil solo los cambia el propio cliente.';
  if (err instanceof ApiError && err.status === 400 && err.body && typeof err.body === 'object') {
    const first = Object.values(err.body as Record<string, unknown>).flat()[0];
    if (typeof first === 'string') return `El servidor no lo aceptó: ${first}`;
  }
  return 'No se pudo guardar el perfil.';
}

/** Birthdate, height, sex and time zone. Read-only while a trainer works as the client. */
function ProfileCard({ profile, readOnly }: { profile: Profile; readOnly: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    birthdate: profile.birthdate ?? '',
    height: profile.height ? String(profile.height) : '',
    gender: profile.gender ?? '',
    time_zone: profile.time_zone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid',
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF((x) => ({ ...x, [k]: e.target.value }));
  };
  const save = useMutation({
    mutationFn: updateProfile,
    onSuccess: (p) => {
      qc.setQueryData(['profile'], p);
      setSaved(true);
    },
  });
  const zones = TIME_ZONES.some((z) => z.id === f.time_zone) ? TIME_ZONES : [...TIME_ZONES, { id: f.time_zone, label: f.time_zone }];

  function submit(e: FormEvent) {
    e.preventDefault();
    const height = toNumber(f.height);
    if (height !== null && (Number.isNaN(height) || height < 140 || height > 230)) return setProblem('La altura va de 140 a 230 cm.');
    if (f.birthdate && (f.birthdate > dayString() || age(f.birthdate) < 10 || age(f.birthdate) > 100))
      return setProblem('Revisa la fecha de nacimiento (entre 10 y 100 años).');
    setProblem(null);
    save.mutate({
      birthdate: f.birthdate || null,
      height: height === null ? null : Math.round(height),
      gender: (f.gender || null) as Profile['gender'],
      time_zone: f.time_zone,
    });
  }

  return (
    <form className="card" aria-label="Perfil" onSubmit={submit}>
      <h2>Perfil</h2>
      <p className="muted small">
        Usuario <strong>{profile.username}</strong>
        {profile.email && ` · ${profile.email}`}
      </p>
      <fieldset disabled={readOnly} className="plain">
        <div className="row">
          <label>
            Fecha de nacimiento
            <input type="date" value={f.birthdate} max={dayString()} onChange={set('birthdate')} />
          </label>
          <label>
            Altura (cm)
            <input inputMode="numeric" value={f.height} onChange={set('height')} placeholder="p. ej. 175" />
          </label>
        </div>
        <div className="row">
          <label>
            Sexo
            <select value={f.gender} onChange={set('gender')}>
              <option value="">Sin indicar</option>
              <option value="1">Hombre</option>
              <option value="2">Mujer</option>
            </select>
          </label>
          <label>
            Zona horaria
            <select value={f.time_zone} onChange={set('time_zone')}>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>
      {f.birthdate && <p className="muted small">Edad: {age(f.birthdate)} años.</p>}
      {readOnly ? (
        <p className="muted small">Solo el cliente puede cambiar su perfil.</p>
      ) : (
        <button type="submit" disabled={save.isPending}>
          {saved && !save.isPending ? 'Guardado ✓' : 'Guardar perfil'}
        </button>
      )}
      {(problem || save.isError) && (
        <p className="error small" role="alert">
          {problem ?? profileMessage(save.error)}
        </p>
      )}
    </form>
  );
}

type GoalKey = keyof Goals | 'steps' | 'cardio' | 'water';

const MACROS: { key: 'protein' | 'carbohydrates' | 'fat'; label: string; max: number }[] = [
  { key: 'protein', label: 'Proteína (g)', max: 1000 },
  { key: 'carbohydrates', label: 'Hidratos (g)', max: 1500 },
  { key: 'fat', label: 'Grasa (g)', max: 1000 },
];

const LIMITS: Record<GoalKey, { label: string; max: number }> = {
  energy: { label: 'Kcal al día', max: 10000 },
  steps: { label: 'Pasos al día', max: 100000 },
  cardio: { label: 'Cardio (min a la semana)', max: 5000 },
  water: { label: 'Agua al día (ml)', max: 10000 },
  protein: MACROS[0],
  carbohydrates: MACROS[1],
  fat: MACROS[2],
};

const thousands = (n: number) => n.toLocaleString('es-ES', { useGrouping: true });

/**
 * The trainer's goals for the client: kcal, steps and cardio, and macros only
 * when the trainer works with them. A client only sees the ones that are set.
 */
function GoalsCard({
  planId,
  goals,
  activity,
  editable,
}: {
  planId: string;
  goals: Goals;
  /** null when the server cannot keep steps and cardio. */
  activity: ClientGoal | null;
  editable: boolean;
}) {
  const qc = useQueryClient();
  const show = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
  const [f, setF] = useState<Record<GoalKey, string>>({
    energy: show(goals.energy),
    protein: show(goals.protein),
    carbohydrates: show(goals.carbohydrates),
    fat: show(goals.fat),
    steps: show(activity?.steps_per_day),
    cardio: show(activity?.cardio_minutes_week),
    water: show(activity?.water_ml_day),
  });
  const hadMacros = goals.protein !== null || goals.carbohydrates !== null || goals.fat !== null;
  const [macros, setMacros] = useState(activity?.use_macros ?? hadMacros);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async ({ g, a }: { g: Goals; a: Partial<ClientGoal> | null }) => {
      await updateGoals(planId, g);
      if (a) await updateClientGoal(a);
    },
    onSuccess: async () => {
      setSaved(true);
      await Promise.all([qc.invalidateQueries({ queryKey: keys.diary }), qc.invalidateQueries({ queryKey: ['client-goal'] })]);
    },
  });
  const edit = (k: GoalKey) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF((x) => ({ ...x, [k]: e.target.value }));
  };

  const macroKcal = MACROS.reduce((a, { key }) => {
    const v = toNumber(f[key]);
    return a + (v && !Number.isNaN(v) ? v * (key === 'fat' ? 9 : 4) : 0);
  }, 0);
  // «0» is a typed goal too: only an empty or invalid field hides the hint.
  const energyTarget = toNumber(f.energy);
  const hasEnergyTarget = energyTarget !== null && Number.isFinite(energyTarget);

  function submit(e: FormEvent) {
    e.preventDefault();
    const out = {} as Record<GoalKey, number | null>;
    for (const key of Object.keys(LIMITS) as GoalKey[]) {
      const { label, max } = LIMITS[key];
      const v = toNumber(f[key]);
      if (v !== null && (Number.isNaN(v) || v < 0 || v > max)) return setProblem(`${label}: escribe un número entre 0 y ${thousands(max)}.`);
      out[key] = v === null ? null : Math.round(v);
    }
    setProblem(null);
    save.mutate({
      // Without macros the diary shows kcal only; the numbers stay saved for
      // when the trainer works with macros again (without the goals server, clear them).
      g: {
        energy: out.energy,
        protein: macros || activity ? out.protein : null,
        carbohydrates: macros || activity ? out.carbohydrates : null,
        fat: macros || activity ? out.fat : null,
      },
      a: activity ? { steps_per_day: out.steps, cardio_minutes_week: out.cardio, water_ml_day: out.water, use_macros: macros } : null,
    });
  }

  if (!editable) {
    const lines = [
      goals.energy != null && `${thousands(goals.energy)} kcal al día`,
      activity?.steps_per_day != null && `${thousands(activity.steps_per_day)} pasos al día`,
      activity?.cardio_minutes_week != null && `${activity.cardio_minutes_week} min de cardio a la semana`,
      activity?.water_ml_day != null && `${thousands(activity.water_ml_day)} ml de agua al día`,
      (activity?.use_macros ?? hadMacros) &&
        hadMacros &&
        `Proteína ${goals.protein ?? '—'} g · hidratos ${goals.carbohydrates ?? '—'} g · grasa ${goals.fat ?? '—'} g`,
    ].filter(Boolean) as string[];
    return (
      <section className="card" aria-label="Objetivos">
        <h2>Objetivos</h2>
        {lines.length ? (
          <ul className="plain-list">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">Tu entrenador aún no ha puesto objetivos.</p>
        )}
        <p className="muted small">Los pone tu entrenador.</p>
      </section>
    );
  }

  return (
    <form className="card" aria-label="Objetivos" onSubmit={submit}>
      <h2>Objetivos</h2>
      <p className="muted small">Rellena solo los que uses; los vacíos no se muestran al cliente.</p>
      <div className="nutrients">
        <label>
          {LIMITS.energy.label}
          <input inputMode="numeric" value={f.energy} placeholder="—" onChange={edit('energy')} />
        </label>
        {activity && (
          <>
            <label>
              {LIMITS.steps.label}
              <input inputMode="numeric" value={f.steps} placeholder="—" onChange={edit('steps')} />
            </label>
            <label>
              {LIMITS.cardio.label}
              <input inputMode="numeric" value={f.cardio} placeholder="—" onChange={edit('cardio')} />
            </label>
            <label>
              {LIMITS.water.label}
              <input inputMode="numeric" value={f.water} placeholder="—" onChange={edit('water')} />
            </label>
          </>
        )}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={macros}
          onChange={(e) => {
            setSaved(false);
            setMacros(e.target.checked);
          }}
        />
        Trabajo con macros (proteína, hidratos y grasa)
      </label>
      {macros && (
        <>
          <div className="nutrients">
            {MACROS.map(({ key, label }) => (
              <label key={key}>
                {label}
                <input inputMode="numeric" value={f[key]} placeholder="—" onChange={edit(key)} />
              </label>
            ))}
          </div>
          {macroKcal > 0 && (
            <p className="muted small">
              Los macros suman {Math.round(macroKcal)} kcal
              {hasEnergyTarget ? ` (objetivo ${f.energy} kcal)` : ''}.
            </p>
          )}
        </>
      )}
      <button type="submit" disabled={save.isPending}>
        {saved && !save.isPending ? 'Guardado ✓' : 'Guardar objetivos'}
      </button>
      {(problem || save.isError) && (
        <p className="error small" role="alert">
          {problem ?? 'No se pudieron guardar los objetivos.'}
        </p>
      )}
    </form>
  );
}

function PasswordCard({ username }: { username: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState({ current: '', next: '', repeat: '' });
  const [problem, setProblem] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: () => changePassword(username, f.current, f.next),
    onSuccess: () => setF({ current: '', next: '', repeat: '' }),
    onError: (err) => {
      // Changed, but this device must sign in again (the email code of trainers).
      if (err instanceof PasswordChangedSignInAgain) {
        logout();
        qc.clear();
        navigate('/login', { state: { notice: err.message } });
      }
    },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.current) return setProblem('Escribe tu contraseña actual.');
    if (f.next.length < 8) return setProblem('La nueva contraseña necesita al menos 8 caracteres.');
    if (f.next !== f.repeat) return setProblem('Las dos contraseñas nuevas no coinciden.');
    if (f.next === f.current) return setProblem('La nueva contraseña es igual a la actual.');
    setProblem(null);
    change.mutate();
  }

  const error =
    problem ??
    (change.error instanceof PasswordError
      ? change.error.message
      : change.error instanceof OfflineError
        ? 'Sin conexión con el servidor. Tu contraseña no ha cambiado.'
        : change.error instanceof ApiError
          ? `No se pudo cambiar la contraseña (el servidor respondió ${change.error.status}).`
          : change.isError
            ? 'No se pudo cambiar la contraseña.'
            : null);

  return (
    <form className="card" aria-label="Cambiar contraseña" onSubmit={submit} noValidate>
      <h2>Cambiar contraseña</h2>
      <label>
        Contraseña actual
        <input type="password" autoComplete="current-password" value={f.current} onChange={set('current')} />
      </label>
      <div className="row">
        <label>
          Nueva contraseña
          <input type="password" autoComplete="new-password" value={f.next} onChange={set('next')} />
        </label>
        <label>
          Repítela
          <input type="password" autoComplete="new-password" value={f.repeat} onChange={set('repeat')} />
        </label>
      </div>
      <button type="submit" disabled={change.isPending}>
        {change.isPending ? 'Cambiando…' : 'Cambiar contraseña'}
      </button>
      {change.isSuccess && (
        <p className="ok small" role="status">
          Contraseña cambiada.
        </p>
      )}
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * Who answers for the user's data: their trainers, the controllers (GDPR
 * art. 13), and for a trainer, the processing agreement they accepted.
 */
function DataRoles() {
  const trainers = useQuery({ queryKey: ['my-trainers'], queryFn: getMyTrainers });
  const agreement = useQuery({ queryKey: ['processor-agreement'], queryFn: getAgreement, staleTime: Infinity });
  const a = agreement.data;
  return (
    <>
      {!!trainers.data?.length && (
        <p className="small" aria-label="Responsable de tus datos">
          <strong>Responsable de tus datos:</strong>{' '}
          {trainers.data.map((t, i) => (
            <span key={t.username}>
              {i > 0 && ', '}
              {trainerName(t)}
              {t.email && (
                <>
                  {' '}
                  (<a href={`mailto:${t.email}`}>{t.email}</a>)
                </>
              )}
            </span>
          ))}
          , tu entrenador. {APP_NAME} trata tus datos por su cuenta.
        </p>
      )}
      {a?.required_version && (
        <p className="small" aria-label="Acuerdo de encargado">
          <strong>Acuerdo de encargado:</strong>{' '}
          {a.accepted && a.accepted_version === a.required_version
            ? `aceptado el ${longDate(a.accepted)} (versión ${a.accepted_version}).`
            : 'pendiente de aceptar.'}{' '}
          <Link to="/acuerdo-encargado">Leer el acuerdo</Link>
        </p>
      )}
    </>
  );
}

/** Rights of access and erasure: download everything, or delete the account. */
function MyDataCard({ username }: { username: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const download = useMutation({
    mutationFn: async () => downloadJson(await collectMyData(), `mis-datos-${username}-${dayString()}.json`),
  });
  const remove = useMutation({
    mutationFn: () => deleteAccount(password),
    onSuccess: () => {
      qc.clear();
      navigate('/login', { replace: true, state: { deleted: true } });
    },
  });

  return (
    <section className="card" aria-label="Tus datos">
      <h2 className="section-title">Tus datos</h2>
      <p className="muted small">
        Puedes descargar todo lo que guardamos de ti o borrar tu cuenta. Borrarla retira tu consentimiento y elimina tus datos; no
        se puede deshacer. Más en la <Link to="/privacidad">política de privacidad</Link>.
      </p>
      <DataRoles />
      <div className="row">
        <button type="button" className="ghost" onClick={() => download.mutate()} disabled={download.isPending}>
          {download.isPending ? 'Preparando…' : 'Descargar mis datos'}
        </button>
        {!confirming && (
          <button type="button" className="ghost danger" onClick={() => setConfirming(true)}>
            Borrar mi cuenta
          </button>
        )}
      </div>
      {download.isSuccess && (
        <p className="muted small" role="status">
          Descargado.
        </p>
      )}
      {download.isError && (
        <p className="error" role="alert">
          No se pudieron reunir tus datos. Prueba otra vez.
        </p>
      )}
      {confirming && (
        <form
          aria-label="Borrar mi cuenta"
          onSubmit={(e) => {
            e.preventDefault();
            if (password) remove.mutate();
          }}
        >
          <p>Se borrarán tu cuenta, tu diario, tus pesos, medidas y entrenamientos. Escribe tu contraseña para confirmarlo.</p>
          <label>
            Contraseña
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {remove.isError && (
            <p className="error" role="alert">
              {remove.error instanceof WrongPassword ? remove.error.message : 'No se pudo borrar la cuenta. Prueba otra vez.'}
            </p>
          )}
          <div className="row">
            <button type="submit" className="danger" disabled={!password || remove.isPending}>
              Borrar definitivamente
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setConfirming(false);
                setPassword('');
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Profile, daily targets, password and sign-out. */
export default function SettingsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const acting = useActingAs();
  const clients = useMyClients();
  const profile = useQuery({ queryKey: ['profile'], queryFn: getProfile });
  const diary = useDiary();
  const activity = useQuery({ queryKey: ['client-goal'], queryFn: getClientGoal });
  // Targets are the trainer's call: editable by a trainer, for a client or for themselves.
  const canSetGoals = !!acting || !!clients.data;

  // The forms keep what was typed; start them again when the account changes.
  const key = acting?.id ?? 'me';

  return (
    <>
      <header className="topbar">
        <h1 className={acting ? 'day' : 'sr-only'}>Ajustes{acting ? ` de ${acting.name}` : ''}</h1>
      </header>
      {profile.isLoading && <Loading />}
      {profile.isError && <p className="error">No se pudo cargar el perfil.</p>}
      {/* On a desktop the cards flow in two columns. */}
      <div className="desk-cols">
        {profile.data && <ProfileCard key={`p${key}`} profile={profile.data} readOnly={!!acting} />}
        {diary.data && activity.isFetched && (
          <GoalsCard
            key={`g${key}${diary.data.planId}`}
            planId={diary.data.planId}
            goals={diary.data.goals}
            activity={activity.data ?? null}
            editable={canSetGoals}
          />
        )}
        {!acting && <HealthConnectCard />}
        <CycleSettingsCard key={`c${key}`} readOnly={!!acting} owner={acting?.id ?? 'me'} />
        {!acting && profile.data && <PasswordCard username={profile.data.username} />}
        {!acting && <PasskeysCard />}
        {!acting && <AppLockCard />}
        {!acting && <InstallCard />}
        {!acting && profile.data && <MyDataCard username={profile.data.username} />}
        {!acting && (
          <section className="card">
            <button
              className="ghost"
              onClick={() => {
                if (!confirmSignOut()) return;
                logout();
                qc.clear();
                navigate('/login');
              }}
            >
              Cerrar sesión
            </button>
          </section>
        )}
        <TrainingUnits />
        <RestAlarmCard />
        {!acting && <ReportProblem />}
        <p className="muted small">Peso corporal en kg y medidas en cm. Idioma: español.</p>
        <section className="card about" aria-label={`Acerca de ${APP_NAME}`}>
          <h2>Acerca de</h2>
          <p className="about-brand">
            <Wordmark size={36} />
          </p>
          <Footer />
        </section>
      </div>
    </>
  );
}

/** kg or lb for the weights lifted; each set keeps the unit it was saved in. */
function TrainingUnits() {
  const unit = useWeightUnit();
  return (
    <section className="card" aria-label="Unidades de entrenamiento">
      <h2>Peso en los entrenos</h2>
      <div className="tabs spaced">
        {(['kg', 'lb'] as const).map((u) => (
          <button key={u} type="button" className={`tab${unit === u ? ' on' : ''}`} aria-pressed={unit === u} onClick={() => setWeightUnit(u)}>
            {u === 'kg' ? 'Kilos (kg)' : 'Libras (lb)'}
          </button>
        ))}
      </div>
      <p className="muted small">
        Se usa en rutinas, series y el entreno guiado de este dispositivo. Lo que ya apuntaste se queda en la unidad en que lo guardaste.
      </p>
    </section>
  );
}
