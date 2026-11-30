import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { logout } from '../api/auth';
import { ApiError } from '../api/client';
import { updateGoals, type Goals } from '../api/nutrition';
import { changePassword, getProfile, PasswordError, TIME_ZONES, updateProfile, type Profile } from '../api/profile';
import { keys, useActingAs, useDiary, useMyClients } from '../hooks';
import { dayString } from '../lib/date';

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

const GOAL_FIELDS: { key: keyof Goals; label: string; max: number }[] = [
  { key: 'energy', label: 'Kcal al día', max: 10000 },
  { key: 'protein', label: 'Proteína (g)', max: 1000 },
  { key: 'carbohydrates', label: 'Hidratos (g)', max: 1500 },
  { key: 'fat', label: 'Grasa (g)', max: 1000 },
];

/** Daily targets on the diary plan. The trainer sets them; a client only sees them. */
function GoalsCard({ planId, goals, editable }: { planId: string; goals: Goals; editable: boolean }) {
  const qc = useQueryClient();
  const show = (v: number | null) => (v === null ? '' : String(v));
  const [f, setF] = useState<Record<keyof Goals, string>>({
    energy: show(goals.energy),
    protein: show(goals.protein),
    carbohydrates: show(goals.carbohydrates),
    fat: show(goals.fat),
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (g: Goals) => updateGoals(planId, g),
    onSuccess: async () => {
      setSaved(true);
      await qc.invalidateQueries({ queryKey: keys.diary });
    },
  });

  const macroKcal = (['protein', 'carbohydrates', 'fat'] as const).reduce((a, k) => {
    const v = toNumber(f[k]);
    return a + (v && !Number.isNaN(v) ? v * (k === 'fat' ? 9 : 4) : 0);
  }, 0);

  function submit(e: FormEvent) {
    e.preventDefault();
    const out = {} as Goals;
    for (const { key, label, max } of GOAL_FIELDS) {
      const v = toNumber(f[key]);
      if (v !== null && (Number.isNaN(v) || v < 0 || v > max)) return setProblem(`${label}: escribe un número entre 0 y ${max}.`);
      out[key] = v === null ? null : Math.round(v);
    }
    setProblem(null);
    save.mutate(out);
  }

  return (
    <form className="card" aria-label="Objetivos diarios" onSubmit={submit}>
      <h2>Objetivos diarios</h2>
      <fieldset disabled={!editable} className="plain">
        <div className="nutrients">
          {GOAL_FIELDS.map(({ key, label }) => (
            <label key={key}>
              {label}
              <input
                inputMode="numeric"
                value={f[key]}
                placeholder="—"
                onChange={(e) => {
                  setSaved(false);
                  setF((x) => ({ ...x, [key]: e.target.value }));
                }}
              />
            </label>
          ))}
        </div>
      </fieldset>
      {macroKcal > 0 && (
        <p className="muted small">
          Los macros suman {Math.round(macroKcal)} kcal
          {toNumber(f.energy) ? ` (objetivo ${f.energy} kcal)` : ''}.
        </p>
      )}
      {editable ? (
        <button type="submit" disabled={save.isPending}>
          {saved && !save.isPending ? 'Guardado ✓' : 'Guardar objetivos'}
        </button>
      ) : (
        <p className="muted small">Los pone tu entrenador. Salen en el diario y en Informes.</p>
      )}
      {(problem || save.isError) && (
        <p className="error small" role="alert">
          {problem ?? 'No se pudieron guardar los objetivos.'}
        </p>
      )}
    </form>
  );
}

function PasswordCard({ username }: { username: string }) {
  const [f, setF] = useState({ current: '', next: '', repeat: '' });
  const [problem, setProblem] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: () => changePassword(username, f.current, f.next),
    onSuccess: () => setF({ current: '', next: '', repeat: '' }),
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

  const error = problem ?? (change.error instanceof PasswordError ? change.error.message : change.isError ? 'No se pudo cambiar la contraseña.' : null);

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

/** Profile, daily targets, password and sign-out. */
export default function SettingsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const acting = useActingAs();
  const clients = useMyClients();
  const profile = useQuery({ queryKey: ['profile'], queryFn: getProfile });
  const diary = useDiary();
  // Targets are the trainer's call: editable by a trainer, for a client or for themselves.
  const canSetGoals = !!acting || !!clients.data;

  // The forms keep what was typed; start them again when the account changes.
  const key = acting?.id ?? 'me';

  return (
    <>
      <header className="topbar">
        <h1 className="day">Ajustes{acting ? ` de ${acting.name}` : ''}</h1>
      </header>
      {profile.isLoading && <p className="muted">Cargando…</p>}
      {profile.isError && <p className="error">No se pudo cargar el perfil.</p>}
      {profile.data && <ProfileCard key={`p${key}`} profile={profile.data} readOnly={!!acting} />}
      {diary.data && <GoalsCard key={`g${key}${diary.data.planId}`} planId={diary.data.planId} goals={diary.data.goals} editable={canSetGoals} />}
      {!acting && profile.data && <PasswordCard username={profile.data.username} />}
      {!acting && (
        <section className="card">
          <button
            className="ghost"
            onClick={() => {
              logout();
              qc.clear();
              navigate('/login');
            }}
          >
            Cerrar sesión
          </button>
        </section>
      )}
      <p className="muted small">Unidades: kg y cm. Idioma: español.</p>
    </>
  );
}
