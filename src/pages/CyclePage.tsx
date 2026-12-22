import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { deleteCycleDay, getCycleSettings, listCycleDays, saveCycleDay } from '../api/cycle';
import { FLOWS, SYMPTOMS, expected, forecast, type CycleDay } from '../lib/cycle';
import { addDays, dayString, formatDay, shortDay } from '../lib/date';
import MonthCalendar from '../components/MonthCalendar';
import { useActingAs } from '../hooks';
import Loading from '../components/Loading';

function DayForm({ day, row, readOnly }: { day: string; row: CycleDay | undefined; readOnly: boolean }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (changes: Partial<CycleDay>) => saveCycleDay(day, row, changes),
    onSettled: () => qc.invalidateQueries({ queryKey: ['cycle-days'] }),
  });
  const clear = useMutation({
    mutationFn: () => deleteCycleDay(row!.id),
    onSettled: () => qc.invalidateQueries({ queryKey: ['cycle-days'] }),
  });
  const flow = row?.flow ?? 0;
  const symptoms = row?.symptoms ?? [];
  const busy = readOnly || save.isPending || clear.isPending;
  return (
    <section className="card" aria-label="Día del ciclo">
      <h2>{day === dayString() ? 'Hoy' : formatDay(day)}</h2>
      <fieldset className="plain">
        <legend className="small">Sangrado</legend>
        <span className="row wrap">
          {FLOWS.map((label, i) => (
            <button key={label} className={`small${flow === i ? '' : ' ghost'}`} aria-pressed={flow === i} disabled={busy} onClick={() => save.mutate({ flow: i })}>
              {label}
            </button>
          ))}
        </span>
      </fieldset>
      <fieldset className="plain">
        <legend className="small">Síntomas</legend>
        <span className="row wrap">
          {SYMPTOMS.map((s) => {
            const on = symptoms.includes(s.key);
            return (
              <button
                key={s.key}
                className={`small${on ? '' : ' ghost'}`}
                aria-pressed={on}
                disabled={busy}
                onClick={() => save.mutate({ symptoms: on ? symptoms.filter((x) => x !== s.key) : [...symptoms, s.key] })}
              >
                {s.label}
              </button>
            );
          })}
        </span>
      </fieldset>
      {row && !readOnly && (
        <button className="ghost small" disabled={busy} onClick={() => clear.mutate()}>
          Borrar este día
        </button>
      )}
      {(save.isError || clear.isError) && <p className="error small">No se pudo guardar.</p>}
    </section>
  );
}

/** Menstrual cycle: log bleeding and symptoms, see the cycle day and the next expected periods. A trainer working as the user only reads it. */
export default function CyclePage() {
  const today = dayString();
  const acting = useActingAs();
  const settings = useQuery({ queryKey: ['cycle-settings', acting?.id ?? 'me'], queryFn: getCycleSettings });
  const since = addDays(today, -400);
  const days = useQuery({ queryKey: ['cycle-days', acting?.id ?? 'me', since], queryFn: () => listCycleDays(since), enabled: !!settings.data?.enabled });
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));

  const header = (
    <header className="topbar">
      <h1 className="day">Ciclo{acting ? ` de ${acting.name}` : ''}</h1>
    </header>
  );
  if (settings.isLoading) return <Loading />;
  if (!settings.data?.enabled)
    return (
      <>
        {header}
        <p className="muted">
          {acting ? (
            `${acting.name} no lleva el seguimiento del ciclo.`
          ) : (
            <>
              El seguimiento del ciclo está apagado. Puedes activarlo en <Link to="/ajustes">Ajustes</Link>.
            </>
          )}
        </p>
      </>
    );
  if (days.isError) return <p className="error">No se pudo cargar el ciclo.</p>;

  const s = settings.data;
  const rows = days.data ?? [];
  const f = forecast(rows, s, today);
  const byDay = new Map(rows.map((r) => [r.date, r]));
  const moveMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  return (
    <>
      {header}
      <div className="cycle-split">
      <section className="card" aria-label="Resumen del ciclo">
        {f.cycleDay === null ? (
          <p>Apunta el primer día de tu regla y aquí verás en qué día del ciclo estás y cuándo se espera la siguiente.</p>
        ) : (
          <>
            <p>
              <strong>Día {f.cycleDay}</strong> de tu ciclo.
            </p>
            {f.next[0] && (
              <p className="small">
                Próxima regla esperada: {f.next[0] === today ? 'hoy' : shortDay(f.next[0])} (ciclo de {f.length} días
                {f.basedOn ? `, media de tus últimos ${f.basedOn}` : ', según tus ajustes'}).
              </p>
            )}
          </>
        )}
        <p className="muted sub">
          {acting ? 'Solo lectura: lo apunta tu cliente.' : 'Lo ves tú y tu entrenador, que no puede cambiarlo.'} Es una estimación, no un método
          anticonceptivo.
        </p>
      </section>
      <MonthCalendar
        month={month}
        selected={selected}
        logged={new Set(rows.filter((r) => r.symptoms.length > 0 || r.flow === 1).map((r) => r.date))}
        onPick={setSelected}
        onMonth={moveMonth}
        mark={(d) => {
          const r = byDay.get(d);
          if (r && r.flow >= 2) return { className: 'cycle-period', label: `regla (${FLOWS[r.flow].toLowerCase()})` };
          if (d > today && expected(f, s.period_length, d)) return { className: 'cycle-expected', label: 'regla esperada' };
          return null;
        }}
      />
      <DayForm key={selected} day={selected} row={byDay.get(selected)} readOnly={!!acting} />
      </div>
    </>
  );
}
