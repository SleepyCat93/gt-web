import { Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Loading from './Loading';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCycleSettings } from '../api/cycle';
import { getProfile } from '../api/profile';
import { setActingAs } from '../api/acting';
import { useActingAs, useGymMembers, useMyClients } from '../hooks';
import { workoutInProgress, workoutLink } from '../lib/workout';
import { dayString } from '../lib/date';
import { Link } from 'react-router-dom';
import MedicationReminders from './MedicationReminders';
import { HealthAutoSync } from './HealthConnect';
import { closeOnBack } from '../lib/backButton';
import { Wordmark } from './Logo';
import Icon, { type IconName } from './Icon';
import InstallHint from './InstallHint';
import PasskeyOffer from './PasskeyOffer';
import { AppLockOffer } from './AppLock';
import OfflineNotice from './OfflineNotice';
import BottomNav from './BottomNav';
import { useConnection } from '../api/connection';

export const SECTIONS: Section[] = [
  { to: '/', label: 'Diario', icon: 'diary' },
  { to: '/checkin', label: 'Check-In', icon: 'scale' },
  { to: '/alimentos', label: 'Alimentos', icon: 'food' },
  { to: '/ejercicios', label: 'Ejercicios', icon: 'dumbbell' },
  { to: '/informes', label: 'Informes', icon: 'chart' },
  { to: '/medicacion', label: 'Medicación', icon: 'pill' },
  { to: '/analiticas', label: 'Analíticas', icon: 'flask' },
  { to: '/ajustes', label: 'Ajustes', icon: 'gear' },
];

/** Pinned at the bottom of the drawer. */
const SETTINGS = SECTIONS[SECTIONS.length - 1];

const COACH: Section[] = [
  { to: '/clientes', label: 'Clientes', icon: 'users' },
  { to: '/dietas', label: 'Dietas', icon: 'clipboard' },
];

const CYCLE: Section = { to: '/ciclo', label: 'Ciclo', icon: 'flower' };

const MANAGER: Section = { to: '/equipo', label: 'Equipo', icon: 'team' };

function Item({ s }: { s: Section }) {
  return (
    <NavLink to={s.to} end={s.to === '/'} aria-label={s.label} className={({ isActive }) => (isActive ? 'navlink on' : 'navlink')}>
      <span aria-hidden="true" className="navicon">
        <Icon name={s.icon} />
      </span>
      <span aria-hidden="true">{s.label}</span>
    </NavLink>
  );
}

type Section = { to: string; label: string; icon: IconName };

/** The section a path belongs to: the longest matching prefix, «/» only for itself. */
export function currentSection(sections: Section[], path: string): Section | undefined {
  return sections
    .filter((s) => (s.to === '/' ? path === '/' || path.startsWith('/add/') : path === s.to || path.startsWith(s.to + '/')))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

/**
 * A slim bar with ☰ and the current section; ☰ slides a drawer in from the
 * left with who is signed in, every section, and «Ajustes» at the bottom.
 */
export default function Layout() {
  const location = useLocation();
  // The menu is open on the page where ☰ was pressed: going anywhere else
  // closes it, even while the new page is still downloading.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === location.pathname;
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // A new section opens at the top, not at the scroll of the previous one.
    window.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('drawer-open');
    // Android's Back closes the menu instead of leaving the app.
    const stopBack = closeOnBack(close);
    return () => {
      stopBack();
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('drawer-open');
    };
  }, [open]);
  const acting = useActingAs();
  const clients = useMyClients();
  const members = useGymMembers();
  const profile = useQuery({ queryKey: ['profile'], queryFn: getProfile, staleTime: 300_000 });
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Trainers get «Clientes»; the server says who is one.
  // While working as a client the trainer's own library would only confuse.
  // Gym managers get «Equipo» to assign clients to trainers.
  // Only when the user turned it on; a trainer working as them sees it read-only.
  const cycle = useQuery({ queryKey: ['cycle-settings', acting?.id ?? 'me'], queryFn: getCycleSettings, staleTime: 60_000 });
  const byTo = new Map(SECTIONS.map((s) => [s.to, s]));
  const pick = (...tos: string[]) => tos.map((to) => byTo.get(to)).filter((s): s is Section => !!s);
  const drawerGroups: { title: string; items: Section[] }[] = [
    { title: 'Diario y salud', items: [...pick('/', '/checkin', '/medicacion', '/analiticas'), ...(cycle.data?.enabled ? [CYCLE] : [])] },
    { title: 'Entrenamiento', items: pick('/ejercicios', '/informes') },
    { title: 'Entrenador', items: [...(clients.data ? (acting ? COACH.slice(0, 1) : COACH) : []), ...(members.data && !acting ? [MANAGER] : [])] },
    { title: 'Mis datos', items: pick('/alimentos') },
  ].filter((g) => g.items.length > 0);
  const sections = drawerGroups.flatMap((g) => g.items);
  const here = currentSection([...sections, SETTINGS], location.pathname);
  // Banners in the fixed stack show one at a time: offline outranks a
  // half-done workout, so the workout banner waits until the strip is gone.
  const conn = useConnection();
  const offlineVisible = !conn.online || conn.pending > 0 || !!conn.refused;
  // While acting, the profile query is the client's; the header names who is being worked on.
  const who = acting ? acting.name : (profile.data?.username ?? '');
  const email = acting ? 'Trabajando como este cliente' : (profile.data?.email ?? '');

  function close() {
    setOpenAt(null);
    menuButton.current?.focus();
  }

  function backToMe() {
    setActingAs(null);
    qc.clear();
    navigate('/clientes');
  }

  return (
    <>
      <div className="sticky-stack">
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
        <header className={location.pathname === '/ejercicios/entreno' ? 'appbar focus-hidden' : 'appbar'}>
          <button
            ref={menuButton}
            className="iconbtn"
            aria-label="Abrir menú"
            aria-expanded={open}
            aria-controls="drawer"
            onClick={() => setOpenAt(location.pathname)}
          >
            <Icon name="menu" size={22} />
          </button>
          {here && (
            <span className="appbar-title">
              <Icon name={here.icon} /> {here.label}
            </span>
          )}
        </header>
      </div>
      <div className={open ? 'scrim show' : 'scrim'} aria-hidden="true" onClick={close} />
      <aside id="drawer" className={open ? 'drawer open' : 'drawer'} aria-label="Menú">
        <div className="drawer-brand">
          <Wordmark size={32} />
        </div>
        <div className="drawer-head">
          <span className="avatar" aria-hidden="true">
            {(who[0] ?? '·').toUpperCase()}
          </span>
          <span className="drawer-who">
            <strong>{who}</strong>
            <span className="drawer-email">{email}</span>
          </span>
          <button ref={closeButton} className="iconbtn" aria-label="Cerrar menú" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <nav className="drawer-nav" aria-label="Secciones">
          {drawerGroups.map((g) => (
            <div className="drawer-group" key={g.title}>
              <p className="drawer-group-title" aria-hidden="true">
                {g.title}
              </p>
              {g.items.map((s) => (
                <Item key={s.to} s={s} />
              ))}
            </div>
          ))}
          <div className="drawer-foot">
            <Item s={SETTINGS} />
          </div>
        </nav>
      </aside>
      <div className="layout-banners">
        <OfflineNotice />
        <WorkoutBanner owner={acting?.id ?? null} suppressed={offlineVisible} />
      </div>
      <InstallHint />
      <PasskeyOffer />
      {!acting && <AppLockOffer />}
      {/* A page still downloading keeps the menu on screen. */}
      <Suspense fallback={<Loading />}>
        <Outlet />
      </Suspense>
      <BottomNav onMenu={() => setOpenAt(location.pathname)} />
      <MedicationReminders />
      <HealthAutoSync />
    </>
  );
}

/** A workout left open today (the app was closed mid-session): one tap back into it. */
function WorkoutBanner({ owner, suppressed }: { owner: number | null; suppressed?: boolean }) {
  const location = useLocation();
  if (suppressed || location.pathname.startsWith('/ejercicios')) return null;
  const w = workoutInProgress(owner, dayString());
  if (!w) return null;
  return (
    <p className="notice" role="status">
      <span>Tienes un entreno a medias.</span>
      <Link to={workoutLink(w.routineId, w.dayId)}>▶ Seguir entrenando</Link>
    </p>
  );
}
