import { Fragment, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { workoutLogsSince } from '../api/reports';
import { useExercises } from '../hooks';
import { PERIODS, periodStart, type Period } from '../lib/reports';
import { dayString, shortDay } from '../lib/date';
import { duration, useWeightUnit } from '../lib/units';
import { progressByExercise, volumeByGroup, type ExerciseProgress } from '../lib/progress';
import { LineChart } from '../components/Chart';
import Loading from '../components/Loading';

const n = (v: number, digits = 1) => v.toLocaleString('es-ES', { maximumFractionDigits: digits });

function Detail({ p, unit }: { p: ExerciseProgress; unit: string }) {
  return (
    <>
      {p.maxByDay.length >= 2 ? (
        <LineChart
          title="1RM estimado por día"
          data={p.maxByDay}
          format={(v) => `${n(v)} ${unit}`}
          label={(d) => shortDay(d)}
          empty="Sin series de 1 a 12 repeticiones con peso."
        />
      ) : (
        <p className="muted small">Con dos días o más con peso verás aquí la curva del 1RM estimado.</p>
      )}
      <p className="small">
        {p.days.length} {p.days.length === 1 ? 'día' : 'días'} · {p.sets} {p.sets === 1 ? 'serie' : 'series'}
        {p.volume > 0 && ` · volumen ${n(p.volume, 0)} ${unit}`}
        {p.max && ` · mejor 1RM el ${shortDay(p.max.day)}`}
      </p>
    </>
  );
}

/** Per-exercise records (best set, estimated 1RM) and volume per muscle group. */
export default function ProgressPage() {
  const unit = useWeightUnit();
  const [params, setParams] = useSearchParams();
  const period: Period = PERIODS.some((p) => p.id === params.get('periodo')) ? (params.get('periodo') as Period) : '3m';
  const setPeriod = (p: Period) => setParams(p === '3m' ? {} : { periodo: p }, { replace: true });
  const from = periodStart(period, dayString());
  const logs = useQuery({ queryKey: ['report-workouts', from], queryFn: () => workoutLogsSince(from) });
  const progress = progressByExercise(logs.data ?? [], unit);
  const names = useExercises(progress.map((p) => p.exercise));
  const groups = volumeByGroup(progress, (id) => names.get(id)?.category ?? null);
  const maxSets = Math.max(1, ...groups.map((g) => g.sets));
  const [open, setOpen] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const rows = progress.filter((p) => (names.get(p.exercise)?.name ?? '').toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <>
      <header className="topbar">
        <Link className="ghost small button-link" to="/ejercicios" aria-label="Volver a Ejercicios">
          ‹
        </Link>
        <h1 className="day">Progreso</h1>
      </header>
      <div className="row periods" role="group" aria-label="Periodo">
        {PERIODS.map((p) => (
          <button key={p.id} className={p.id === period ? 'small' : 'ghost small'} aria-pressed={p.id === period} onClick={() => setPeriod(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      {logs.isLoading && <Loading small />}
      {logs.isError && <p className="error">No se pudo cargar el historial.</p>}
      {logs.isSuccess && progress.length === 0 && <p className="muted">No hay series apuntadas en este periodo.</p>}

      {groups.length > 0 && (
        <section className="card progress-groups" aria-label="Por grupo muscular">
          <h2>Por grupo muscular</h2>
          <ul className="plain group-volume">
            {groups.map((g) => (
              <li key={g.group}>
                <span className="row spread">
                  <span>{g.group}</span>
                  <span className="muted small">
                    {g.sets} {g.sets === 1 ? 'serie' : 'series'}{g.volume > 0 ? ` · ${n(g.volume, 0)} ${unit}` : ''}
                  </span>
                </span>
                <div className="meter" aria-hidden="true">
                  <span style={{ width: `${Math.round((g.sets / maxSets) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="muted sub">Volumen = peso × repeticiones. Cada ejercicio cuenta en su grupo principal.</p>
        </section>
      )}

      {progress.length > 0 && (
        <section className="card datacard" aria-label="Por ejercicio">
          <div className="toolbar">
            <input type="search" aria-label="Buscar ejercicio" placeholder="Buscar ejercicio…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <table className="datatable progress">
            <thead>
              <tr>
                <th scope="col">Ejercicio</th>
                <th scope="col" className="num">
                  Mejor serie
                </th>
                <th scope="col" className="num">
                  1RM est.
                </th>
                <th scope="col" className="num">
                  Días
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const name = names.get(p.exercise)?.name ?? '…';
                return (
                  <Fragment key={p.exercise}>
                    <tr>
                      <td className="food">
                        <span>
                          <button className="linklike" aria-expanded={open === p.exercise} onClick={() => setOpen(open === p.exercise ? null : p.exercise)}>
                            <strong>{name}</strong>
                          </button>
                          <span className="meta muted sub">{names.get(p.exercise)?.category ?? ''}</span>
                        </span>
                      </td>
                      <td className="num" data-label="Mejor serie">
                        {p.best ? `${n(p.best.weight)} ${unit} × ${p.best.reps}` : p.longest ? duration(p.longest) : '—'}
                      </td>
                      <td className="num" data-label="1RM est.">
                        {p.max ? `${n(p.max.value)} ${unit}` : '—'}
                      </td>
                      <td className="num" data-label="Días">
                        {p.days.length}
                      </td>
                    </tr>
                    {open === p.exercise && (
                      <tr className="detail">
                        <td colSpan={4}>
                          <Detail p={p} unit={unit} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <p className="muted sub">1RM estimado con la fórmula de Epley, solo con series de 1 a 12 repeticiones. Es orientativo: no hace falta probarlo.</p>
        </section>
      )}
    </>
  );
}
