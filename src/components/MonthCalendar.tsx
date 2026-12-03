import { useState } from 'react';
import Icon from './Icon';
import { dayString, formatDay } from '../lib/date';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** Month grid starting on Monday; days with entries get a dot. */
export default function MonthCalendar({
  month,
  selected,
  logged,
  onPick,
  onMonth,
  mark,
  folded = false,
}: {
  month: string;
  selected: string;
  logged: Set<string>;
  onPick: (day: string) => void;
  onMonth: (delta: number) => void;
  /** An extra class and words for a day, e.g. a period day. */
  mark?: (day: string) => { className: string; label: string } | null;
  /** Start folded behind «Ver el mes» (the diary, which has a week strip on top). */
  folded?: boolean;
}) {
  const [open, setOpen] = useState(!folded);
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const days = new Date(y, m, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const today = dayString();
  const title = first.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  const cells: (string | null)[] = [
    ...Array<null>(lead).fill(null),
    ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  ];

  return (
    <section className="card calendar" aria-label="Calendario">
      {folded && (
        <button className="ghost cal-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Ocultar el mes' : <><Icon name="calendar" size={18} /> Ver el mes</>}
        </button>
      )}
      {open && (
        <>
      <div className="cal-head">
        <button className="ghost small" aria-label="Mes anterior" onClick={() => onMonth(-1)}>
          ‹
        </button>
        <h2>{title.charAt(0).toUpperCase() + title.slice(1)}</h2>
        <button className="ghost small" aria-label="Mes siguiente" onClick={() => onMonth(1)}>
          ›
        </button>
      </div>
      <div className="cal-grid">
        {WEEKDAYS.map((w) => (
          <span key={w} className="cal-wd muted small">
            {w}
          </span>
        ))}
        {cells.map((day, i) => {
          const extra = day ? mark?.(day) : null;
          return day ? (
            <button
              key={day}
              className={['cal-day', day === selected && 'sel', day === today && 'today', extra?.className].filter(Boolean).join(' ')}
              aria-label={extra ? `${formatDay(day)}, ${extra.label}` : formatDay(day)}
              aria-pressed={day === selected}
              onClick={() => onPick(day)}
            >
              {Number(day.slice(8))}
              {logged.has(day) && <span className="dot" data-testid={`logged-${day}`} />}
            </button>
          ) : (
            <span key={`e${i}`} />
          );
        })}
      </div>
        </>
      )}
    </section>
  );
}
