import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';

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

/** How many sections fit in the phone's bottom bar before «Más». */
const PHONE_SLOTS = 4;

function Item({ s }: { s: (typeof SECTIONS)[number] }) {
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
  useEffect(() => setMore(false), [location.pathname]);
  const rest = SECTIONS.slice(PHONE_SLOTS);
  const inRest = rest.some((s) => s.to === location.pathname);

  return (
    <>
      <nav className="mainnav desktop" aria-label="Secciones">
        {SECTIONS.map((s) => (
          <Item key={s.to} s={s} />
        ))}
      </nav>
      <nav className="mainnav phone" aria-label="Secciones (móvil)">
        {SECTIONS.slice(0, PHONE_SLOTS).map((s) => (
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
      <Outlet />
    </>
  );
}
