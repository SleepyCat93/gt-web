/**
 * Grams of one macro. With a goal the bar fills towards it; without one it
 * shows the macro's share of the day's kcal, so the bar is never empty.
 */
import type { RingMode } from './CalorieRing';

export default function MacroBar({
  label,
  value,
  goal,
  kind,
  kcalShare,
  mode = 'both',
}: {
  label: string;
  value: number;
  goal: number | null;
  kind: string;
  kcalShare: number;
  mode?: RingMode;
}) {
  const pct = goal ? Math.min((value / goal) * 100, 100) : kcalShare * 100;
  const left = goal ? goal - value : null;
  const display =
    mode === 'left' && left !== null
      ? left < 0
        ? `${Math.round(-left)} g de más`
        : `Quedan ${Math.round(left)} g`
      : `${Math.round(value)}${goal ? ` / ${goal} g` : ` g · ${Math.round(kcalShare * 100)} %`}`;
  return (
    <div className="macro">
      <div className="macro-head">
        <span>{label}</span>
        <span className="muted small">{display}</span>
      </div>
      <div className="bar" aria-hidden="true">
        <div className={`bar-fill ${kind}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
