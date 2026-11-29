import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { addLogItem, deleteLogItem, type LogItem } from '../api/nutrition';
import { logout } from '../api/auth';
import { keys, useDayLog, useDiary, useIngredients } from '../hooks';
import { addDays, dayString, formatDay } from '../lib/date';
import { itemTotals, sum, grams } from '../lib/nutrients';

const kcal = (n: number) => Math.round(n).toLocaleString('es-ES');
const g = (n: number) => `${Math.round(n)} g`;

export default function DiaryPage() {
  const [params, setParams] = useSearchParams();
  const day = params.get('day') ?? dayString();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const diary = useDiary();
  const log = useDayLog(diary.data?.planId, day);
  const items = log.data ?? [];
  const ingredients = useIngredients(items.map((i) => i.ingredient));

  const refresh = () => qc.invalidateQueries({ queryKey: keys.day(diary.data!.planId, day) });
  // Deleting is one tap on a phone, so offer to undo it for a few seconds.
  const [removed, setRemoved] = useState<LogItem | null>(null);
  const remove = useMutation({
    mutationFn: (item: LogItem) => deleteLogItem(item.id),
    onSuccess: (_, item) => {
      setRemoved(item);
      setTimeout(() => setRemoved((r) => (r?.id === item.id ? null : r)), 6000);
      return refresh();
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
      return refresh();
    },
  });

  const goTo = (d: string) => setParams(d === dayString() ? {} : { day: d });
  const total = sum(items.map((i) => itemTotals(i, ingredients.get(i.ingredient))));

  if (diary.isError || log.isError) {
    return (
      <section className="card">
        <p className="error" role="alert">
          No se pudo cargar el diario.
        </p>
      </section>
    );
  }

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
        <button
          className="ghost small"
          onClick={() => {
            logout();
            qc.clear();
            navigate('/login');
          }}
        >
          Salir
        </button>
      </header>

      <section className="card totals" aria-label="Resumen del día">
        <div className="kcal">
          <strong data-testid="day-kcal">{kcal(total.energy)}</strong> kcal
        </div>
        <div className="macros">
          <span>Proteína {g(total.protein)}</span>
          <span>Hidratos {g(total.carbohydrates)}</span>
          <span>Grasa {g(total.fat)}</span>
        </div>
      </section>

      {(diary.data?.meals ?? []).map((meal) => {
        const mealItems = items.filter((i) => i.meal === meal.id);
        const mealTotal = sum(mealItems.map((i) => itemTotals(i, ingredients.get(i.ingredient))));
        return (
          <section key={meal.id} className="card meal" aria-label={meal.name}>
            <div className="meal-head">
              <h2>{meal.name}</h2>
              <span className="muted">{kcal(mealTotal.energy)} kcal</span>
            </div>
            <ul>
              {mealItems.map((item) => {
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
                    <button
                      className="ghost small"
                      aria-label={`Quitar ${ing?.name ?? 'alimento'}`}
                      onClick={() => remove.mutate(item)}
                    >
                      ✕
                    </button>
                  </li>
                );
              })}
            </ul>
            <Link className="add" to={`/add/${day}/${meal.id}`}>
              + Añadir
            </Link>
          </section>
        );
      })}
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
