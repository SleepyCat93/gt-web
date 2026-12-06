import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getProfile, updateProfile, type Profile } from '../api/profile';
import { addWeight, latestWeights } from '../api/body';
import { useActingAs, useGymMembers, useMyClients } from '../hooks';
import { getConsent } from '../api/consent';
import { dayString } from '../lib/date';
import { APP_NAME } from '../legal/holder';
import Icon, { type IconName } from './Icon';
import { WelcomeAlerts } from './LockedAlerts';

const NEW_FOR_MS = 14 * 86_400_000;

const key = (username: string) => `gt.welcomed.${username}`;

function welcomed(username: string): boolean {
  try {
    return localStorage.getItem(key(username)) === '1';
  } catch {
    return true;
  }
}

function markWelcomed(username: string) {
  try {
    localStorage.setItem(key(username), '1');
  } catch {
    // Without storage it just shows again next time; nothing is lost.
  }
}

const GUIDE: { icon: IconName; title: string; text: string }[] = [
  { icon: 'diary', title: 'Diario', text: 'Apunta lo que comes. Si tu entrenador te ha puesto una dieta, la verás aquí para seguirla.' },
  { icon: 'dumbbell', title: 'Ejercicios', text: 'Tu rutina del día. Pulsa «Empezar» y la app te guía serie a serie, con el descanso.' },
  { icon: 'scale', title: 'Check-In', text: 'Tu peso, medidas, cómo has dormido, el agua y fotos de progreso.' },
  { icon: 'pill', title: 'Medicación', text: 'Lo que tomas, con aviso en el móvil a la hora de cada toma si lo activas.' },
];

/** Step 2: the first data, every field optional. */
function FirstData({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const qc = useQueryClient();
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState(profile.height ? String(profile.height) : '');
  const [birthdate, setBirthdate] = useState(profile.birthdate ?? '');
  const [gender, setGender] = useState(profile.gender ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const w = weight.trim() ? Number(weight.replace(',', '.')) : null;
      const h = height.trim() ? Number(height.replace(',', '.')) : null;
      await updateProfile({ height: h === null ? null : Math.round(h), birthdate: birthdate || null, gender: (gender || null) as Profile['gender'] });
      if (w !== null) await addWeight(dayString(), w);
    },
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['profile'] }), qc.invalidateQueries({ queryKey: ['weights'] })]);
      onDone();
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    const w = weight.trim() ? Number(weight.replace(',', '.')) : null;
    const h = height.trim() ? Number(height.replace(',', '.')) : null;
    if (w !== null && (Number.isNaN(w) || w < 25 || w > 400)) return setProblem('Escribe el peso en kg, p. ej. 72,5.');
    if (h !== null && (Number.isNaN(h) || h < 140 || h > 230)) return setProblem('La altura va de 140 a 230 cm.');
    if (birthdate && birthdate > dayString()) return setProblem('La fecha de nacimiento no puede ser futura.');
    setProblem(null);
    save.mutate();
  }
  return (
    <form onSubmit={submit} aria-label="Tus datos">
      <h2>Tus datos de partida</h2>
      <p className="muted small">Sirven a tu entrenador para preparar tu plan. Puedes dejar en blanco lo que no sepas y cambiarlo luego en Ajustes.</p>
      <div className="grid2">
        <label>
          Peso de hoy (kg)
          <input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="p. ej. 72,5" />
        </label>
        <label>
          Altura (cm)
          <input inputMode="numeric" value={height} onChange={(e) => setHeight(e.target.value)} placeholder="p. ej. 170" />
        </label>
        <label>
          Fecha de nacimiento
          <input type="date" value={birthdate} max={dayString()} onChange={(e) => setBirthdate(e.target.value)} />
        </label>
        <label>
          Sexo
          <select value={gender} onChange={(e) => setGender(e.target.value as '' | '1' | '2')}>
            <option value="">—</option>
            <option value="2">Mujer</option>
            <option value="1">Hombre</option>
          </select>
        </label>
      </div>
      {(problem || save.isError) && (
        <p className="error small" role="alert">
          {problem ?? 'No se pudo guardar. Inténtalo otra vez.'}
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={save.isPending}>
          Guardar y seguir
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          Ahora no
        </button>
      </div>
    </form>
  );
}

function Welcome({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const finish = () => {
    markWelcomed(profile.username);
    onDone();
  };
  return (
    <section className="card welcome" aria-label="Bienvenida">
      <p className="muted sub" aria-live="polite">
        Paso {step + 1} de 4
      </p>
      {step === 0 && (
        <>
          <h1>¡Te damos la bienvenida a {APP_NAME}!</h1>
          <p>Aquí vas a llevar tu día a día con tu entrenador: comidas, entrenos, peso y cómo te encuentras.</p>
          <p>Tu entrenador prepara tu dieta y tu rutina; tú las sigues y apuntas lo que haces. Tu entrenador lo ve y ajusta el plan.</p>
          <div className="row">
            <button onClick={() => setStep(1)}>Empezar</button>
            <button className="ghost" onClick={finish}>
              Saltar
            </button>
          </div>
        </>
      )}
      {step === 1 && <FirstData profile={profile} onDone={() => setStep(2)} />}
      {step === 2 && <WelcomeAlerts onDone={() => setStep(3)} />}
      {step === 3 && (
        <>
          <h2>Dónde está cada cosa</h2>
          <ul className="plain guide">
            {GUIDE.map((g) => (
              <li key={g.title}>
                <span className="guide-icon" aria-hidden="true">
                  <Icon name={g.icon} size={26} />
                </span>
                <span>
                  <strong>{g.title}</strong>
                  <br />
                  <span className="small">{g.text}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">Si algo no cuadra (una comida, un ejercicio), díselo a tu entrenador: puede cambiar el plan.</p>
          <button onClick={finish}>Ir a mi diario</button>
        </>
      )}
    </section>
  );
}

/**
 * A short guided welcome the first time a new client opens the app: what it is
 * for, their starting data and where everything is. Only for clients who
 * accepted the privacy terms in the last two weeks and have no weight yet; not
 * for trainers or gym staff. Shown once per user on each device.
 */
export default function WelcomeGate({ children }: { children: ReactNode }) {
  const acting = useActingAs();
  const clients = useMyClients();
  const members = useGymMembers();
  const consent = useQuery({ queryKey: ['consent'], queryFn: getConsent, staleTime: Infinity });
  const profile = useQuery({ queryKey: ['profile'], queryFn: getProfile, enabled: !acting });
  // Neither a trainer nor gym staff.
  const isClient = clients.isSuccess && clients.data === null && members.isSuccess && members.data === null;
  // New: accepted the privacy terms in the last two weeks.
  const accepted = consent.data?.accepted ? new Date(consent.data.accepted).getTime() : 0;
  const isNew = Date.now() - accepted < NEW_FOR_MS;
  const pending = !acting && isClient && isNew && profile.data && !welcomed(profile.data.username);
  const weights = useQuery({ queryKey: ['weights'], queryFn: () => latestWeights(), enabled: !!pending });
  const [done, setDone] = useState(false);
  // Once started it stays until finished, even after the first weight is saved.
  const [started, setStarted] = useState(false);
  const show = !done && (started || (pending && weights.isSuccess && weights.data.length === 0));
  if (show && !started) setStarted(true);
  if (!show) return <>{children}</>;
  return <Welcome profile={profile.data!} onDone={() => setDone(true)} />;
}
