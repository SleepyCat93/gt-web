import { useEffect } from 'react';
import { BRAND } from '../brand/logo';

/**
 * The logo's cat, asleep, trying to open its eyes: blinks, nods and floating
 * «z». Same drawing as the logo (src/brand/logo.ts), on its dark tile so it
 * reads in light and dark mode. Still when the phone asks for reduced motion.
 */
export function SleepyCat({ size = 120 }: { size?: number }) {
  const eye = (cx: number) => (
    <g className="sleepy-eye">
      <ellipse cx={cx} cy="104" rx="5" ry="7.5" fill={BRAND.amber} />
      <ellipse cx={cx} cy="104" rx="1.3" ry="6" fill="#000" />
    </g>
  );
  return (
    <svg className="sleepy-cat" viewBox="0 0 200 200" width={size} height={size} aria-hidden="true">
      <rect width="200" height="200" rx="44" fill={BRAND.tile} />
      <circle cx="100" cy="104" r="78" fill="none" stroke={BRAND.amber} strokeOpacity=".22" strokeWidth="14" />
      <path
        className="sleepy-ring"
        d="M100 26 A78 78 0 1 1 30 138"
        fill="none"
        stroke={BRAND.amber}
        strokeWidth="14"
        strokeLinecap="round"
      />
      <g className="sleepy-head">
        <path
          d="M60 116 C60 92 66 82 66 82 L62 48 L88 66 C94 64 106 64 112 66 L138 48 L134 82 C134 82 140 92 140 116 C140 136 124 146 100 146 C76 146 60 136 60 116Z"
          fill={BRAND.cat}
        />
        {eye(85)}
        {eye(115)}
      </g>
      <g className="sleepy-z" fill={BRAND.amber} fontFamily="system-ui, sans-serif" fontWeight="700">
        <text x="140" y="60" fontSize="18">z</text>
        <text x="150" y="44" fontSize="24">z</text>
        <text x="162" y="26" fontSize="30">Z</text>
      </g>
    </svg>
  );
}

/**
 * Shown when the server does not answer (no network, unreachable address or
 * the 15-second timeout), instead of «Cargando…» for ever. Tries again by
 * itself when the phone gets its connection back.
 */
export default function Offline({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  useEffect(() => {
    window.addEventListener('online', onRetry);
    return () => window.removeEventListener('online', onRetry);
  }, [onRetry]);

  return (
    <section className="card offline" role="alert">
      <SleepyCat />
      <h1>Sin conexión</h1>
      <p className="muted">El gato no consigue despertar al servidor. Comprueba que tienes internet y vuelve a intentarlo.</p>
      <button type="button" onClick={onRetry} disabled={retrying}>
        {retrying ? 'Reintentando…' : 'Reintentar'}
      </button>
    </section>
  );
}
