/**
 * Grams of one macro. With a goal the bar fills towards it; without one it
 * shows the macro's share of the day's kcal, so the bar is never empty.
 */
export default function MacroBar({
  label,
  value,
  goal,
  kind,
  kcalShare,
}: {
  label: string;
  value: number;
  goal: number | null;
  kind: string;
  kcalShare: number;
}) {
  const pct = goal ? Math.min((value / goal) * 100, 100) : kcalShare * 100;
  return (
    <div className="macro">
      <div className="macro-head">
        <span>{label}</span>
        <span className="muted small">
          {Math.round(value)}
          {goal ? ` / ${goal} g` : ` g · ${Math.round(kcalShare * 100)} %`}
        </span>
      </div>
      <div className="bar" aria-hidden="true">
        <div className={`bar-fill ${kind}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
