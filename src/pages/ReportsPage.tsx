import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { foodLogsBetween, weightsSince, workoutLogsSince } from '../api/reports';
import { useClientGoal, useGoals, useIngredients } from '../hooks';
import { addDays, dayString, shortDay } from '../lib/date';
import {
  PERIODS,
  average,
  change,
  daysBetween,
  localDay,
  shownStart,
  kcalByDay,
  periodStart,
  trainingByWeek,
  weeklyAverage,
  weightSeries,
  type Period,
} from '../lib/reports';
import { BarChart, LineChart } from '../components/Chart';
import { useActivity } from '../components/ActivityCard';

const r = Math.round;
const n1 = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const kg = (v: number) => `${n1(v)} kg`;
const kcal = (v: number) => `${r(v).toLocaleString('es-ES')} kcal`;
const dayLabel = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  const wd = new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '');
  return `${wd} ${shortDay(day)}`;
};
const weekLabel = (day: string) => `semana del ${shortDay(day)}`;

const toDiary = { to: (day: string) => `/?day=${day}`, label: 'Abrir en el diario' };
const toTraining = { to: (day: string) => `/ejercicios?day=${day}`, label: 'Abrir en ejercicios' };

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="tile">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
      {note && <span className="muted small">{note}</span>}
    </div>
  );
}

/** Progress over a period: weight, kcal per day against the goal, and training per week. */
export default function ReportsPage() {
  // The period lives in the URL, so going back from a day keeps it.
  const [params, setParams] = useSearchParams();
  const period: Period = PERIODS.some((p) => p.id === params.get('periodo')) ? (params.get('periodo') as Period) : '4s';
  const setPeriod = (p: Period) => setParams(p === '4s' ? {} : { periodo: p }, { replace: true });
  const today = dayString();
  const from = periodStart(period, today);
  const daily = PERIODS.find((p) => p.id === period)!.days <= 91;

  const weights = useQuery({ queryKey: ['report-weights', from], queryFn: () => weightsSince(from), staleTime: 60_000 });
  const food = useQuery({ queryKey: ['report-food', from, today], queryFn: () => foodLogsBetween(from, addDays(today, 1)), staleTime: 60_000 });
  const workouts = useQuery({ queryKey: ['report-workouts', from], queryFn: () => workoutLogsSince(from), staleTime: 60_000 });
  const steps = useActivity('steps', from);
  const cardio = useActivity('cardio', from);
  const activityGoal = useClientGoal().data;
  const ids = (food.data ?? []).map((l) => l.ingredient);
  const ingredients = useIngredients(ids);
  const missing = new Set(ids).size - ingredients.size;

  const allWeight = weightSeries(weights.data ?? []);
  const allDays = kcalByDay(food.data ?? [], ingredients);
  const firstWorkout = (workouts.data ?? []).map((l) => localDay(l.date)).sort()[0];
  const start = shownStart(from, [allWeight[0]?.day, allDays[0]?.day, firstWorkout, steps.data?.[0]?.day, cardio.data?.[0]?.day]);
  const days = daysBetween(start, today);
  const weight = allWeight.filter((p) => p.day >= start);
  const weightChange = change(weight);
  const perDay = allDays.filter((d) => d.day >= start);
  // Days whose foods are all loaded: the others count 0 kcal for what is
  // missing, so they stay out of the averages (the chart still shows them).
  const completeDays = perDay.filter((d) => d.complete !== false);
  const goals = useGoals();
  const goal = goals?.energy ?? null;
  const goalOf = (k: 'protein' | 'carbohydrates' | 'fat') => {
    const g = goals?.[k];
    return g ? ` (objetivo ${g})` : '';
  };
  const kcalAvg = average(completeDays.map((d) => d.energy));
  const macro = (k: 'protein' | 'carbohydrates' | 'fat') => r(average(completeDays.map((d) => d[k])) ?? 0);
  const training = trainingByWeek(workouts.data ?? [], start, today);
  const trainedDays = training.reduce((a, w) => a + w.days, 0);
  const stepsDays = (steps.data ?? []).filter((d) => d.day >= start);
  const cardioWeeks = training.map((w) => ({
    day: w.week,
    value: (cardio.data ?? []).filter((d) => d.day >= w.week && d.day < addDays(w.week, 7)).reduce((a, d) => a + d.value, 0),
  }));

  const failed = weights.isError || food.isError || workouts.isError;

  return (
    <>
      <header className="topbar">
        <h1 className="sr-only">Informes</h1>
      </header>
      <div className="row periods" role="group" aria-label="Periodo">
        {PERIODS.map((p) => (
          <button key={p.id} className={p.id === period ? 'small' : 'ghost small'} aria-pressed={p.id === period} onClick={() => setPeriod(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <p className="muted small">
        Del {shortDay(start)} al {shortDay(today)}
        {start > from ? ', desde el primer dato apuntado' : ''}.
      </p>
      {failed && <p className="error">No se pudieron cargar todos los datos. Prueba a recargar.</p>}

      <div className="tiles">
        <Tile
          label="Peso"
          value={weight.length ? kg(weight[weight.length - 1].value) : '—'}
          note={weightChange === null ? undefined : `${weightChange > 0 ? '+' : ''}${n1(weightChange)} kg en el periodo`}
        />
        <Tile
          label="Media diaria"
          value={kcalAvg === null ? '—' : kcal(kcalAvg)}
          note={`${perDay.length} de ${days} días con comida${goal ? ` · objetivo ${kcal(goal)}` : ''}`}
        />
        <Tile label="Entrenos" value={`${trainedDays} día${trainedDays === 1 ? '' : 's'}`} note={`${n1(trainedDays / (days / 7))} por semana`} />
      </div>

      {/* On a desktop the charts go two by two. */}
      <div className="desk-grid">
        <LineChart title="Peso" data={weight} format={kg} label={dayLabel} link={toDiary} empty="No hay pesos en este periodo. Se apuntan en Check-In." />

        <BarChart
          title={daily ? 'Kcal por día' : 'Kcal: media de cada semana'}
          data={daily ? perDay.map((d) => ({ day: d.day, value: d.energy })) : weeklyAverage(perDay)}
          format={kcal}
          label={daily ? dayLabel : weekLabel}
          link={toDiary}
          reference={goal ? { value: goal, label: `objetivo ${r(goal)}` } : null}
          empty="No hay comida apuntada en este periodo."
        />
        {perDay.length > 0 && (
          <p className="muted small macros-avg">
            Media de los días con comida: proteína {macro('protein')} g{goalOf('protein')} · hidratos {macro('carbohydrates')} g
            {goalOf('carbohydrates')} · grasa {macro('fat')} g{goalOf('fat')}.
            {missing > 0 && ` Cargando ${missing} alimento${missing === 1 ? '' : 's'}…`}
          </p>
        )}

        <BarChart
          title="Días entrenados por semana"
          data={training.map((w) => ({ day: w.week, value: w.days }))}
          format={(v) => `${r(v)} día${r(v) === 1 ? '' : 's'}`}
          label={weekLabel}
          link={toTraining}
          empty="Aún no hay entrenos en este periodo. Se apuntan en Ejercicios."
        />
        <BarChart
          title="Volumen por semana"
          data={training.map((w) => ({ day: w.week, value: w.volume }))}
          format={(v) => `${r(v).toLocaleString('es-ES')} kg levantados`}
          label={weekLabel}
          link={toTraining}
          empty="Sin series con peso en este periodo."
        />
        <p className="muted small">Volumen = kg × repeticiones de todas las series apuntadas. Las series sin peso no suman.</p>

        {(stepsDays.length > 0 || !!activityGoal?.steps_per_day) && (
          <BarChart
            title={daily ? 'Pasos por día' : 'Pasos: media de cada semana'}
            data={daily ? stepsDays.map((d) => ({ day: d.day, value: d.value })) : weeklyAverage(stepsDays.map((d) => ({ day: d.day, energy: d.value, protein: 0, carbohydrates: 0, fat: 0 })))}
            format={(v) => `${r(v).toLocaleString('es-ES', { useGrouping: true })} pasos`}
            label={daily ? dayLabel : weekLabel}
            link={toDiary}
            reference={activityGoal?.steps_per_day ? { value: activityGoal.steps_per_day, label: `objetivo ${activityGoal.steps_per_day.toLocaleString('es-ES', { useGrouping: true })}` } : null}
            empty="No hay pasos apuntados en este periodo. Se apuntan en Check-In."
          />
        )}
        {(cardioWeeks.some((w) => w.value > 0) || !!activityGoal?.cardio_minutes_week) && (
          <BarChart
            title="Cardio por semana"
            data={cardioWeeks}
            format={(v) => `${r(v)} min`}
            label={weekLabel}
            link={toDiary}
            reference={activityGoal?.cardio_minutes_week ? { value: activityGoal.cardio_minutes_week, label: `objetivo ${activityGoal.cardio_minutes_week}` } : null}
            empty="Sin semanas en este periodo."
          />
        )}
      </div>
    </>
  );
}
