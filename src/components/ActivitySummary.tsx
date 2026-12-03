import { Link } from 'react-router-dom';
import { useClientGoal } from '../hooks';
import { addDays } from '../lib/date';
import { weekOf } from '../lib/reports';
import { useActivity } from './ActivityCard';

const thousands = (n: number) => Math.round(n).toLocaleString('es-ES', { useGrouping: true });

/** The day's steps and the week's cardio in the diary; shown when there is a goal or data. */
export default function ActivitySummary({ day }: { day: string }) {
  const goal = useClientGoal().data;
  // The week of the day shown, so old days work too.
  const steps = useActivity('steps', weekOf(day)).data ?? [];
  const cardio = useActivity('cardio', weekOf(day)).data ?? [];
  const daySteps = steps.find((d) => d.day === day)?.value ?? null;
  const monday = weekOf(day);
  // (the queries above start that Monday)
  const weekCardio = cardio.filter((d) => d.day >= monday && d.day < addDays(monday, 7)).reduce((a, d) => a + d.value, 0);
  const stepsGoal = goal?.steps_per_day ?? null;
  const cardioGoal = goal?.cardio_minutes_week ?? null;
  if (!stepsGoal && !cardioGoal && daySteps === null && weekCardio === 0) return null;

  const pct = (v: number, g: number | null) => (g ? Math.min(100, (v / g) * 100) : 0);
  if (daySteps === null && weekCardio === 0)
    return (
      <section className="card activity empty" aria-label="Actividad del día">
        <span>
          <strong>Actividad</strong>
          <span className="muted small"> · sin pasos ni cardio apuntados</span>
        </span>
        <Link className="button-link" to={`/checkin?day=${day}`}>
          + Apuntar
        </Link>
      </section>
    );
  return (
    <section className="card activity" aria-label="Actividad del día">
      <div className="meal-head">
        <h2>Actividad</h2>
        <Link className="small" to={`/checkin?day=${day}`}>
          Apuntar ›
        </Link>
      </div>
      <div className="macro">
        <div className="macro-head">
          <span>Pasos</span>
          <span className="muted small">
            {daySteps === null ? '—' : thousands(daySteps)}
            {stepsGoal ? ` / ${thousands(stepsGoal)}` : ''}
          </span>
        </div>
        {stepsGoal && (
          <div className="bar" aria-hidden="true">
            <div className="bar-fill a" style={{ width: `${pct(daySteps ?? 0, stepsGoal)}%` }} />
          </div>
        )}
      </div>
      <div className="macro">
        <div className="macro-head">
          <span>Cardio esta semana</span>
          <span className="muted small">
            {thousands(weekCardio)}
            {cardioGoal ? ` / ${thousands(cardioGoal)}` : ''} min
          </span>
        </div>
        {cardioGoal && (
          <div className="bar" aria-hidden="true">
            <div className="bar-fill a" style={{ width: `${pct(weekCardio, cardioGoal)}%` }} />
          </div>
        )}
      </div>
    </section>
  );
}
