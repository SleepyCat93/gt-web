export default function MacroBar({ label, value, goal, kind }: { label: string; value: number; goal: number | null; kind: string }) {
  const pct = goal ? Math.min((value / goal) * 100, 100) : 0;
  return (
    <div className="macro">
      <div className="macro-head">
        <span>{label}</span>
        <span className="muted small">
          {Math.round(value)}
          {goal ? ` / ${goal}` : ''} g
        </span>
      </div>
      <div className="bar" aria-hidden="true">
        <div className={`bar-fill ${kind}`} style={{ width: goal ? `${pct}%` : '0%' }} />
      </div>
    </div>
  );
}
