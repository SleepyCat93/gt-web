import { NavLink, Outlet } from 'react-router-dom';

/** Sections of the app. `ready: false` ones show a "coming soon" page for now. */
export const SECTIONS = [
  { to: '/', label: 'Diario', icon: '📓' },
  { to: '/checkin', label: 'Check-In', icon: '⚖️' },
  { to: '/alimentos', label: 'Alimentos', icon: '🥗' },
  { to: '/ejercicios', label: 'Ejercicios', icon: '🏋️' },
  { to: '/informes', label: 'Informes', icon: '📈' },
  { to: '/medicacion', label: 'Medicación', icon: '💊' },
  { to: '/analiticas', label: 'Analíticas', icon: '🧪' },
  { to: '/ajustes', label: 'Ajustes', icon: '⚙️' },
] as const;

export default function Layout() {
  return (
    <>
      <nav className="mainnav" aria-label="Secciones">
        {SECTIONS.map((s) => (
          <NavLink key={s.to} to={s.to} end={s.to === '/'} className={({ isActive }) => (isActive ? 'navlink on' : 'navlink')}>
            <span aria-hidden="true">{s.icon}</span>
            <span>{s.label}</span>
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
