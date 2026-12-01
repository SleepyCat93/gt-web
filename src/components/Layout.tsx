import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCycleSettings } from '../api/cycle';
import { setActingAs } from '../api/acting';
import { useActingAs, useGymMembers, useMyClients } from '../hooks';
import { workoutInProgress, workoutLink } from '../lib/workout';
import { dayString } from '../lib/date';
import { Link } from 'react-router-dom';
import MedicationReminders from './MedicationReminders';
import { HealthAutoSync } from './HealthConnect';

export const SECTIONS = [
  { to: '/', label: 'Diario', icon: '📓' },
  { to: '/checkin', label: 'Check-In', icon: '⚖️' },
  { to: '/alimentos', label: 'Alimentos', icon: '🥗' },
  { to: '/ejercicios', label: 'Ejercicios', icon: '🏋️' },
  { to: '/informes', label: 'Informes', icon: '📈' },
  { to: '/medicacion', label: 'Medicación', icon: '💊' },
  { to: '/analiticas', label: 'Analíticas', icon: '🧪' },
  { to: '/ajustes', label: 'Ajustes', icon: '⚙️' },
];

const COACH = [
  { to: '/clientes', label: 'Clientes', icon: '👥' },
  { to: '/dietas', label: 'Dietas', icon: '📋' },
];

const CYCLE = { to: '/ciclo', label: 'Ciclo', icon: '🌸' };

const MANAGER = { to: '/equipo', label: 'Equipo', icon: '🗂️' };

/** How many sections fit in the phone's bottom bar before «Más». */
const PHONE_SLOTS = 4;

function Item({ s }: { s: { to: string; label: string; icon: string } }) {
  return (
    <NavLink to={s.to} end={s.to === '/'} aria-label={s.label} className={({ isActive }) => (isActive ? 'navlink on' : 'navlink')}>
      <span aria-hidden="true">{s.icon}</span>
      <span aria-hidden="true">{s.label}</span>
    </NavLink>
  );
}

/**
 * Desktop: every section in a wrapping row. Phone: a bottom bar with the
 * first sections and «Más», which opens the rest.
 */
export default function Layout() {
  const [more, setMore] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setMore(false);
    // A new section opens at the top, not at the scroll of the previous one.
    window.scrollTo(0, 0);
  }, [location.pathname]);
  const acting = useActingAs();
  const clients = useMyClients();
  const members = useGymMembers();
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Trainers get «Clientes»; the server says who is one.
  // While working as a client the trainer's own library would only confuse.
  // Gym managers get «Equipo» to assign clients to trainers.
  // Only when the user turned it on; a trainer working as them sees it read-only.
  const cycle = useQuery({ queryKey: ['cycle-settings', acting?.id ?? 'me'], queryFn: getCycleSettings, staleTime: 60_000 });
  const sections = [
    ...SECTIONS,
    ...(cycle.data?.enabled ? [CYCLE] : []),
    ...(clients.data ? (acting ? COACH.slice(0, 1) : COACH) : []),
    ...(members.data && !acting ? [MANAGER] : []),
  ];
  const rest = sections.slice(PHONE_SLOTS);
  const inRest = rest.some((s) => s.to === location.pathname);

  function backToMe() {
    setActingAs(null);
    qc.clear();
    navigate('/clientes');
  }

  return (
    <>
      {acting && (
        <div className="acting" role="status">
          <span>
            Trabajando como <strong>{acting.name}</strong>
          </span>
          <button className="small" onClick={backToMe}>
            Volver a mi cuenta
          </button>
        </div>
      )}
      <nav className="mainnav desktop" aria-label="Secciones">
        {sections.map((s) => (
          <Item key={s.to} s={s} />
        ))}
      </nav>
      <nav className="mainnav phone" aria-label="Secciones (móvil)">
        {sections.slice(0, PHONE_SLOTS).map((s) => (
          <Item key={s.to} s={s} />
        ))}
        <button
          className={inRest || more ? 'navlink on' : 'navlink'}
          aria-label="Más secciones"
          aria-expanded={more}
          onClick={() => setMore((m) => !m)}
        >
          <span aria-hidden="true">☰</span>
          <span aria-hidden="true">Más</span>
        </button>
      </nav>
      {more && (
        <div className="moresheet" role="menu" aria-label="Más secciones">
          {rest.map((s) => (
            <Item key={s.to} s={s} />
          ))}
        </div>
      )}
      <WorkoutBanner owner={acting?.id ?? null} />
      <Outlet />
      <MedicationReminders />
      <HealthAutoSync />
    </>
  );
}

/** A workout left open today (the app was closed mid-session): one tap back into it. */
function WorkoutBanner({ owner }: { owner: number | null }) {
  const location = useLocation();
  if (location.pathname.startsWith('/ejercicios')) return null;
  const w = workoutInProgress(owner, dayString());
  if (!w) return null;
  return (
    <p className="notice" role="status">
      <span>Tienes un entreno a medias.</span>
      <Link to={workoutLink(w.routineId, w.dayId)}>▶ Seguir entrenando</Link>
    </p>
  );
}
