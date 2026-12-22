import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { activeOn, dietLogs, listAssigned } from '../api/diets';
import ActivitySummary from '../components/ActivitySummary';
import DietOfDay from '../components/DietOfDay';
import { MEAL_NAMES, MEAL_TIMES, addLogItem, createSavedMeal, deleteLogItem, getDayLog, getIngredient, getRangeLog, type Ingredient, type LogItem, type Meal } from '../api/nutrition';
import { keys, useActingAs, useDayLog, useDiary, useGoals, useIngredientsState, useLoggedDays, useMyClients } from '../hooks';
import Loading from '../components/Loading';
import { addDays, dayString, formatDay } from '../lib/date';
import Icon from '../components/Icon';
import { grams, itemTotals, sum } from '../lib/nutrients';
import CalorieRing, { type RingMode } from '../components/CalorieRing';
import MacroBar from '../components/MacroBar';
import MonthCalendar from '../components/MonthCalendar';
import { isDesktop } from '../lib/desktop';

const kcal = (n: number) => Math.round(n).toLocaleString('es-ES');

const minutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** The diary section (Desayuno…Cena) whose usual time is closest to a diet meal's time. */
function sectionFor(time: string | null): string {
  if (!time) return MEAL_NAMES[0];
  return [...MEAL_NAMES].sort((a, b) => Math.abs(minutes(MEAL_TIMES[a]) - minutes(time)) - Math.abs(minutes(MEAL_TIMES[b]) - minutes(time)))[0];
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function DiaryPage() {
  const [params, setParams] = useSearchParams();
  const day = params.get('day') ?? dayString();
  const [month, setMonth] = useState(day.slice(0, 7));
  // Back/forward changes `day` in the URL without passing the navigation
  // buttons: the calendar follows the URL again instead of staying put.
  const [monthForDay, setMonthForDay] = useState(day);
  if (monthForDay !== day) {
    setMonthForDay(day);
    setMonth(day.slice(0, 7));
  }
  const qc = useQueryClient();

  const diary = useDiary();
  const log = useDayLog(diary.data?.planId, day);
  const logged = useLoggedDays(diary.data?.planId, month);
  const items = log.data ?? [];
  // Diets the trainer assigned for this day, and what was ticked from them.
  const assigned = useQuery({ queryKey: ['assigned-diets'], queryFn: () => listAssigned() });
  const todays = activeOn(assigned.data ?? [], day);
  const ticked = useQuery({
    queryKey: ['diet-logs', day, todays.map((d) => d.id).join(',')],
    queryFn: () => dietLogs(todays, day),
    enabled: todays.length > 0,
  });
  const dietItems = todays.length > 0 ? (ticked.data ?? []) : [];
  const { map: ingredients, pending: ingredientsPending } = useIngredientsState([
    ...items.map((i) => i.ingredient),
    ...todays.flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.ingredient))),
  ]);

  // «Añadido a Merienda» after coming back from adding a food, for a few seconds.
  const location = useLocation();
  const navigate = useNavigate();
  const [added, setAdded] = useState<string | null>(() => (location.state as { added?: string } | null)?.added ?? null);
  useEffect(() => {
    const text = (location.state as { added?: string } | null)?.added;
    if (!text) return;
    setAdded(text);
    // Forget it, so going back and forth does not show it again.
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location.state, location.pathname, location.search, navigate]);
  // Its own timer: clearing the router state above must not cancel it.
  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded((a) => (a === added ? null : a)), 4000);
    return () => clearTimeout(t);
  }, [added]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: keys.day(diary.data!.planId, day) });
    qc.invalidateQueries({ queryKey: ['month'] });
  };
  // Deleting is one tap on a phone, so offer to undo it for a few seconds.
  const [removed, setRemoved] = useState<LogItem | null>(null);
  const remove = useMutation({
    mutationFn: (item: LogItem) => deleteLogItem(item.id),
    onSuccess: (_, item) => {
      setRemoved(item);
      setTimeout(() => setRemoved((r) => (r?.id === item.id ? null : r)), 6000);
      refresh();
    },
  });
  const undo = useMutation({
    mutationFn: (item: LogItem) =>
      addLogItem({
        planId: item.plan,
        mealId: item.meal ?? '',
        mealTime: null,
        ingredientId: item.ingredient,
        amount: Number(item.amount),
        weightUnitId: item.weight_unit,
        day,
        at: item.datetime,
      }),
    onSuccess: () => {
      setRemoved(null);
      refresh();
    },
  });

  const goTo = (d: string) => {
    setParams(d === dayString() ? {} : { day: d });
    setMonth(d.slice(0, 7));
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };
  // Ticked diet meals also show inside the diary section closest to their time.
  const dietMealTime = new Map(todays.flatMap((d) => d.meals.map((m) => [m.id, m.time] as const)));
  const fromDiet = (section: string) => dietItems.filter((l) => sectionFor(dietMealTime.get(l.meal ?? '') ?? null) === section);
  const total = sum([...items, ...dietItems].map((i) => itemTotals(i, ingredients.get(i.ingredient))));
  const goals = useGoals();
  const macroKcal = total.protein * 4 + total.carbohydrates * 4 + total.fat * 9;
  const share = (k: number) => (macroKcal > 0 ? k / macroKcal : 0);
  const [ringMode, setRingMode] = useState<RingMode>('both');
  const [showDetail, setShowDetail] = useState(false);
  // Without any goal the Comido/Queda/Ambos switch changes nothing (there is
  // no "left" to show), so hide it. Goals are the trainer's call (same rule as
  // SettingsPage): only a trainer — acting as a client or with clients — can set
  // them, so a plain client just gets told that instead of a dead link.
  const hasGoals =
    goals?.energy != null || goals?.protein != null || goals?.carbohydrates != null || goals?.fat != null;
  const canSetGoals = !!useActingAs() || !!useMyClients().data;

  // Seven days ending on the shown day, for the mini trend under the summary.
  const trend = useQuery({
    queryKey: ['trend', diary.data?.planId ?? '', day],
    queryFn: () => getRangeLog(diary.data!.planId, addDays(day, -6), addDays(day, 1)),
    enabled: diary.data !== undefined,
    staleTime: 60_000,
  });
  const trendIngredients = useIngredientsState(trend.data?.map((i) => i.ingredient) ?? []);
  // One pass over the range, grouped by local day; memoized so a render
  // (e.g. switching the ring mode) does not recompute every total.
  const trendDays = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const row of trend.data ?? []) {
      const d = dayString(new Date(row.datetime));
      byDay.set(d, (byDay.get(d) ?? 0) + itemTotals(row, trendIngredients.map.get(row.ingredient)).energy);
    }
    return Array.from({ length: 7 }, (_, i) => ({ day: addDays(day, i - 6), kcal: byDay.get(addDays(day, i - 6)) ?? 0 }));
  }, [trend.data, trendIngredients.map, day]);

  // Copy a whole day's diary entries onto another day (yesterday → this day,
  // or this day → tomorrow). Diet ticks are assignments, not diary entries,
  // so only the diary plan's own items are copied.
  const planId = diary.data?.planId;
  // When the destination already has entries, ask before adding on top.
  const [confirmCopy, setConfirmCopy] = useState<{ from: string; to: string } | null>(null);
  const copyDay = useMutation({
    mutationFn: async ({ from, to, force = false }: { from: string; to: string; force?: boolean }) => {
      if (!planId) throw new Error('no diary plan');
      const src = await getDayLog(planId, from);
      const dest = await getDayLog(planId, to);
      if (!force && dest.length > 0) return { needsConfirm: true as const, from, to };
      const created: string[] = [];
      try {
        // One at a time: with Promise.all a failure midway left a partial
        // copy and a retry duplicated what had already gone through.
        for (const i of src.filter((x) => x.meal)) {
          const made = await addLogItem({
            planId,
            mealId: i.meal!,
            mealTime: diary.data?.meals.find((m) => m.id === i.meal)?.time ?? null,
            ingredientId: i.ingredient,
            amount: Number(i.amount),
            weightUnitId: i.weight_unit,
            day: to,
          });
          created.push(made.id);
        }
      } catch (err) {
        // Roll back what this attempt added so the day is not left half-copied.
        await Promise.allSettled(created.map((id) => deleteLogItem(id)));
        throw err;
      }
      return { needsConfirm: false as const, to };
    },
    onSuccess: (res) => {
      if (res.needsConfirm) {
        setConfirmCopy({ from: res.from, to: res.to });
        return;
      }
      setConfirmCopy(null);
      if (planId) {
        qc.invalidateQueries({ queryKey: keys.day(planId, res.to) });
        qc.invalidateQueries({ queryKey: keys.month(planId, res.to.slice(0, 7)) });
      }
    },
  });

  // Download the diary as CSV (one day, or the week ending on the shown day).
  const exportCsv = useMutation({
    mutationFn: async ({ from, to, label }: { from: string; to: string; label: string }) => {
      if (!planId) throw new Error('no diary plan');
      const rows = await getRangeLog(planId, from, addDays(to, 1));
      const ingById = new Map<number, Ingredient>();
      await Promise.all(
        [...new Set(rows.map((r) => r.ingredient))].map(async (id) => {
          try {
            ingById.set(id, await getIngredient(id));
          } catch {
            /* keep the row with the id as name and 0 macros */
          }
        }),
      );
      const mealName = (id: string | null) => diary.data?.meals.find((m) => m.id === id)?.name ?? '';
      const esc = (v: unknown) => `"${String(v ?? '').replaceAll('"', '""')}"`;
      const csv = [
        'fecha;comida;alimento;cantidad;unidad;kcal;proteina_g;hidratos_g;grasa_g',
        ...rows.map((r) => {
          const t = itemTotals(r, ingById.get(r.ingredient));
          return [dayString(new Date(r.datetime)), mealName(r.meal), ingById.get(r.ingredient)?.name ?? `Alimento ${r.ingredient}`, r.amount, r.weight_unit ?? '', Math.round(t.energy), t.protein.toFixed(1), t.carbohydrates.toFixed(1), t.fat.toFixed(1)].map(esc).join(';');
        }),
      ].join('\n');
      const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `diario-${label}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    },
  });

  if (diary.isError || log.isError) {
    return (
      <section className="card">
        <p className="error" role="alert">
          No se pudo cargar el diario.
        </p>
      </section>
    );
  }

  // Wait for the day and its foods instead of flashing 0 kcal and «…» first.
  if (diary.isPending || log.isPending || assigned.isPending || (todays.length > 0 && ticked.isPending) || (ingredientsPending && items.length + dietItems.length > 0)) return <Loading cards={3} />;

  return (
    <>
      <header className="topbar">
        <button className="ghost" aria-label="Día anterior" onClick={() => goTo(addDays(day, -1))}>
          ‹
        </button>
        <h1 className="day">{day === dayString() ? 'Hoy' : formatDay(day)}</h1>
        <button className="ghost" aria-label="Día siguiente" onClick={() => goTo(addDays(day, 1))}>
          ›
        </button>
      </header>

      <WeekStrip day={day} logged={logged.data ?? new Set()} onPick={goTo} />

      {/* On a desktop: meals on the left, the day's numbers and the month on the right. */}
      <div className="split">
        <div className="split-side">
          <section className="card summary-card" aria-label="Resumen del día">
            <div className="summary-head">
              <h2>Resumen del día</h2>
              {hasGoals ? (
                <div className="seg" role="group" aria-label="Mostrar calorías">
                  {(
                    [
                      ['eaten', 'Comido'],
                      ['left', 'Queda'],
                      ['both', 'Ambos'],
                    ] as const
                  ).map(([m, label]) => (
                    <button key={m} type="button" aria-pressed={ringMode === m} className={ringMode === m ? 'on' : ''} onClick={() => setRingMode(m)}>
                      {label}
                    </button>
                  ))}
                </div>
              ) : canSetGoals ? (
                <p className="muted small summary-goals-hint">
                  Sin objetivos: <Link to="/ajustes">define sus calorías y macros</Link> para ver lo que queda.
                </p>
              ) : (
                <p className="muted small summary-goals-hint">Sin objetivos: los pone tu entrenador.</p>
              )}
            </div>
            <div className="summary">
              <CalorieRing eaten={total.energy} goal={goals?.energy ?? null} mode={ringMode} />
              <div className="macros">
                <MacroBar label="Proteína" value={total.protein} goal={goals?.protein ?? null} kind="p" kcalShare={share(total.protein * 4)} mode={ringMode} />
                <MacroBar label="Hidratos" value={total.carbohydrates} goal={goals?.carbohydrates ?? null} kind="c" kcalShare={share(total.carbohydrates * 4)} mode={ringMode} />
                <MacroBar label="Grasa" value={total.fat} goal={goals?.fat ?? null} kind="f" kcalShare={share(total.fat * 9)} mode={ringMode} />
              </div>
            </div>
            <DayTrend days={trendDays} today={day} loaded={trend.isSuccess && !trendIngredients.pending} />
            <button type="button" className={`detail-toggle${showDetail ? ' open' : ''}`} aria-expanded={showDetail} onClick={() => setShowDetail((v) => !v)}>
              <span>{showDetail ? 'Ocultar detalle' : 'Detalle de nutrientes'}</span>
              <span className="detail-chevron" aria-hidden="true">›</span>
            </button>
            {showDetail && <NutrientDetail total={total} />}
            {confirmCopy ? (
              <div className="copy-confirm" role="alert">
                <p className="small">El día de destino ya tiene comidas. ¿Añadir las de {formatDay(confirmCopy.from).toLowerCase()} igualmente?</p>
                <div className="copy-confirm-actions">
                  <button type="button" className="small" disabled={copyDay.isPending} onClick={() => copyDay.mutate({ ...confirmCopy, force: true })}>
                    Añadir igualmente
                  </button>
                  <button type="button" className="ghost small" onClick={() => setConfirmCopy(null)}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="copy-grid" role="group" aria-label="Copiar comidas entre días">
                  <button type="button" className="ghost copy-btn" disabled={copyDay.isPending} onClick={() => copyDay.mutate({ from: addDays(day, -1), to: day })}>
                    <span aria-hidden="true">←</span> Copiar de ayer
                  </button>
                  <button type="button" className="ghost copy-btn" disabled={copyDay.isPending} onClick={() => copyDay.mutate({ from: day, to: addDays(day, 1) })}>
                    Copiar al día siguiente <span aria-hidden="true">→</span>
                  </button>
                </div>
                <div className="export-row">
                  <span className="export-label">Exportar</span>
                  <button type="button" className="ghost small export-btn" disabled={exportCsv.isPending} onClick={() => exportCsv.mutate({ from: day, to: day, label: day })}>
                    Día (CSV)
                  </button>
                  <button type="button" className="ghost small export-btn" disabled={exportCsv.isPending} onClick={() => exportCsv.mutate({ from: addDays(day, -6), to: day, label: `semana-${day}` })}>
                    Semana (CSV)
                  </button>
                </div>
              </>
            )}
            {copyDay.isSuccess && !confirmCopy && <p className="muted small" role="status">Día copiado.</p>}
            {copyDay.isError && (
              <p className="error small" role="alert">
                No se pudo copiar el día. Inténtalo otra vez.
              </p>
            )}
          </section>

          <ActivitySummary day={day} />
        </div>

        <div className="split-main">
          {todays.map((d) => (
            <DietOfDay
              key={d.id}
              diet={d}
              day={day}
              logs={dietItems.filter((l) => l.plan === d.id)}
              ingredients={ingredients}
              onChanged={() => qc.invalidateQueries({ queryKey: ['diet-logs', day] })}
              goal={goals?.energy ?? null}
            />
          ))}

          {(diary.data?.meals ?? []).map((meal) => (
            <MealCard
              key={meal.id}
              meal={meal}
              day={day}
              items={items.filter((i) => i.meal === meal.id)}
              fromDiet={fromDiet(meal.name)}
              ingredients={ingredients}
              onRemove={(i) => remove.mutate(i)}
            />
          ))}
        </div>

        <div className="split-after">
          <MonthCalendar
            month={month}
            selected={day}
            logged={logged.data ?? new Set()}
            onPick={goTo}
            onMonth={(d) => setMonth(shiftMonth(month, d))}
            folded={!isDesktop()}
          />
        </div>
      </div>

      {added && !removed && (
        <div className="toast" role="status">
          {added}
        </div>
      )}
      {removed && (
        <div className="toast" role="status">
          Eliminado
          <button className="ghost small" onClick={() => undo.mutate(removed)} disabled={undo.isPending}>
            Deshacer
          </button>
        </div>
      )}
    </>
  );
}

/** Seven kcal bars ending on the shown day; nothing until the range loads. */
function DayTrend({ days, today, loaded }: { days: { day: string; kcal: number }[]; today: string; loaded: boolean }) {
  if (!loaded || days.every((d) => d.kcal === 0)) return null;
  const max = Math.max(...days.map((d) => d.kcal), 1);
  const letters = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  return (
    <div className="trend" role="img" aria-label={`Calorías de los últimos siete días: ${days.map((d) => `${formatDay(d.day)} ${Math.round(d.kcal)} kcal`).join(', ')}`}>
      {days.map((d) => {
        const [y, m, dd] = d.day.split('-').map(Number);
        const wd = (new Date(y, m - 1, dd).getDay() + 6) % 7;
        return (
          <div key={d.day} className={`trend-day${d.day === today ? ' today' : ''}`} aria-hidden="true">
            <span className="trend-bar" style={{ height: `${Math.max(4, Math.round((d.kcal / max) * 48))}px` }} />
            <span className="trend-label">{letters[wd]}</span>
          </div>
        );
      })}
    </div>
  );
}

/** The nutrients the ingredient data actually records; hidden when a value is 0. */
function NutrientDetail({ total }: { total: ReturnType<typeof sum> }) {
  const rows: { label: string; value: number; unit: string }[] = [
    { label: 'Fibra', value: total.fiber, unit: 'g' },
    { label: 'Azúcares', value: total.sugar, unit: 'g' },
    { label: 'Grasa saturada', value: total.saturatedFat, unit: 'g' },
    { label: 'Sodio', value: total.sodium, unit: 'g' },
    { label: 'Sal', value: total.sodium * 2.5, unit: 'g' },
  ].filter((r) => r.value > 0);
  if (!rows.length) return <p className="muted small">Los alimentos de este día no registran fibra, azúcares ni sodio.</p>;
  return (
    <dl className="nutrient-detail">
      {rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd>{r.value.toFixed(1)} {r.unit}</dd>
        </div>
      ))}
    </dl>
  );
}

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** The week of the day shown, one tap per day; a dot marks days with food logged. */
function WeekStrip({ day, logged, onPick }: { day: string; logged: Set<string>; onPick: (d: string) => void }) {
  const [y, m, d] = day.split('-').map(Number);
  const monday = addDays(day, -((new Date(y, m - 1, d).getDay() + 6) % 7));
  const today = dayString();
  return (
    <nav className="weekstrip" aria-label="Semana">
      {WEEKDAYS.map((w, i) => {
        const date = addDays(monday, i);
        return (
          <button
            key={date}
            className={['ws-day', date === day && 'sel', date === today && 'today'].filter(Boolean).join(' ')}
            aria-label={formatDay(date)}
            aria-pressed={date === day}
            onClick={() => onPick(date)}
          >
            <span className="ws-wd">{w}</span>
            <span className="ws-n">{Number(date.slice(8))}</span>
            {logged.has(date) && <span className="dot" data-testid={`logged-${date}`} />}
          </button>
        );
      })}
    </nav>
  );
}

function MealCard({
  meal,
  day,
  items,
  fromDiet,
  ingredients,
  onRemove,
}: {
  meal: Meal;
  day: string;
  items: LogItem[];
  fromDiet: LogItem[];
  ingredients: Map<number, Ingredient>;
  onRemove: (item: LogItem) => void;
}) {
  const qc = useQueryClient();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const t = sum([...items, ...fromDiet].map((i) => itemTotals(i, ingredients.get(i.ingredient))));

  const save = useMutation({
    mutationFn: () =>
      createSavedMeal(
        name,
        items.map((i) => ({ ingredientId: i.ingredient, amount: Number(i.amount), weightUnitId: i.weight_unit })),
      ),
    onSuccess: (s) => {
      setNaming(false);
      setSavedAs(s.name);
      return qc.invalidateQueries({ queryKey: keys.saved });
    },
  });

  return (
    <section className="card meal" aria-label={meal.name}>
      <div className="meal-head">
        <h2>{meal.name}</h2>
        <span className="muted">{kcal(t.energy)} kcal</span>
      </div>
      {items.length + fromDiet.length > 0 && (
        <div className="muted small">
          P {Math.round(t.protein)} g · H {Math.round(t.carbohydrates)} g · G {Math.round(t.fat)} g
        </div>
      )}
      <ul>
        {items.map((item) => {
          const ing = ingredients.get(item.ingredient);
          return (
            <li key={item.id}>
              <div>
                <div>{ing?.name ?? '…'}</div>
                <div className="muted small">
                  {ing?.brand ? `${ing.brand} · ` : ''}
                  {Math.round(grams(item, ing))} g · {kcal(itemTotals(item, ing).energy)} kcal
                </div>
              </div>
              <button className="ghost small" aria-label={`Quitar ${ing?.name ?? 'alimento'}`} onClick={() => onRemove(item)}>
                ✕
              </button>
            </li>
          );
        })}
        {fromDiet.map((item) => {
          const ing = ingredients.get(item.ingredient);
          return (
            <li key={item.id}>
              <div>
                <div>
                  {ing?.name ?? '…'} <span className="tag">✓ dieta</span>
                </div>
                <div className="muted small">
                  {Math.round(grams(item, ing))} g · {kcal(itemTotals(item, ing).energy)} kcal
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {naming ? (
        <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <label className="grow">
              Nombre de la comida
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <button type="submit" disabled={!name.trim() || save.isPending}>
              Guardar
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                // Discard any error from a previous attempt: the form reopens
                // clean, and a stale «No se pudo guardar» must not show up.
                // A save still running is not forgotten: «Guardar» stays off
                // until it ends, so the meal cannot be saved twice.
                if (!save.isPending) save.reset();
                setNaming(false);
              }}
            >
              Cancelar
            </button>
          </form>
      ) : (
        <div className="meal-actions">
          <Link className="add" to={`/add/${day}/${meal.id}`}>
            + Añadir
          </Link>
          {items.length > 0 && (
            <button
              className="ghost iconbtn save-meal"
              aria-label="Guardar como comida"
              title="Guardar como comida"
              onClick={() => {
                setName(`${meal.name} ${formatDay(day).toLowerCase()}`);
                // Start from a clean slate: a failed save earlier must not
                // show its error the moment the form opens again (a save still
                // running is kept, so «Guardar» stays off until it ends).
                if (!save.isPending) save.reset();
                setNaming(true);
              }}
            >
              <Icon name="star" />
            </button>
          )}
        </div>
      )}
      {/* Outside the form: a save that fails after «Cancelar» still says so. */}
      {save.isError && (
        <p className="error small" role="alert">
          No se pudo guardar la comida. Inténtalo otra vez.
        </p>
      )}
      {savedAs && (
        <p className="muted small" role="status">
          Guardada como «{savedAs}».
        </p>
      )}
    </section>
  );
}
