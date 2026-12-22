export type RingMode = 'eaten' | 'left' | 'both';

/** Eaten kcal as a ring; full when the goal is met, a plain number without a goal.
 *  In 'left' mode the centre shows what is left of the goal instead of what was eaten. */
export default function CalorieRing({ eaten, goal, mode = 'both' }: { eaten: number; goal: number | null; mode?: RingMode }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const share = goal ? Math.min(eaten / goal, 1) : 0;
  const left = goal ? Math.round(goal - eaten) : null;
  const over = left !== null && left < 0;
  const showLeft = mode !== 'eaten';
  const centre = mode === 'left' && left !== null ? left : eaten;
  return (
    <div className="ring" aria-label="Calorías del día">
      <svg viewBox="0 0 120 120" width="132" height="132" aria-hidden="true">
        <circle cx="60" cy="60" r={r} className="ring-track" />
        {goal && share > 0 && (
          <circle
            cx="60"
            cy="60"
            r={r}
            className={over ? 'ring-fill over' : 'ring-fill'}
            strokeDasharray={`${share * c} ${c}`}
            transform="rotate(-90 60 60)"
          />
        )}
      </svg>
      <div className="ring-text">
        <strong {...(mode === 'left' ? { 'data-testid': 'day-left' } : { 'data-testid': 'day-kcal' })}>{Math.round(centre).toLocaleString('es-ES')}</strong>
        <span className="muted small">
          {mode === 'left' ? (goal ? 'kcal que quedan' : 'kcal') : goal ? `de ${goal.toLocaleString('es-ES')} kcal` : 'kcal'}
        </span>
      </div>
      {showLeft && left !== null && (
        <div className={over ? 'ring-left error' : 'ring-left muted'} data-testid="kcal-left">
          {over ? `${-left} kcal de más` : `Quedan ${left} kcal`}
        </div>
      )}
    </div>
  );
}
