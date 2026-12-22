import { NavLink, useLocation } from 'react-router-dom';
import Icon, { type IconName } from './Icon';

/**
 * Mobile bottom navigation: the five things used every day, one tap away
 * without opening the drawer. Hidden on desktop (side menu) and during a
 * workout (the screen is for the sets, not for navigating away).
 */
const ITEMS: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Diario', icon: 'diary' },
  { to: '/ejercicios', label: 'Entreno', icon: 'dumbbell' },
  { to: '/checkin', label: 'Check-In', icon: 'scale' },
  { to: '/informes', label: 'Informes', icon: 'chart' },
];

export default function BottomNav({ onMenu }: { onMenu: () => void }) {
  const { pathname } = useLocation();
  if (pathname === '/ejercicios/entreno') return null;
  const active = (to: string) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(to + '/'));
  return (
    <nav className="bottomnav" aria-label="Navegación principal">
      {ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) => `bottomnav-item${isActive ? ' on' : ''}`}
          aria-current={active(item.to) ? 'page' : undefined}
        >
          <Icon name={item.icon} />
          <span>{item.label}</span>
        </NavLink>
      ))}
      <button type="button" className="bottomnav-item" onClick={onMenu}>
        <Icon name="menu" />
        <span>Menú</span>
      </button>
    </nav>
  );
}
