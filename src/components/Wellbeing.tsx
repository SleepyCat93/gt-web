import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listDailyChecks, saveDailyCheck, type DailyCheck, type DailyCheckChanges } from '../api/wellbeing';
import { addDays } from '../lib/date';
import { useClientGoal } from '../hooks';

type ScaleKey = 'sleep_quality' | 'mood' | 'stress';

const SCALES: { key: ScaleKey; label: string; ends: [string, string] }[] = [
  { key: 'sleep_quality', label: 'Cómo dormiste', ends: ['Muy mal', 'Muy bien'] },
  { key: 'mood', label: 'Ánimo', ends: ['Muy bajo', 'Muy bueno'] },
  { key: 'stress', label: 'Estrés', ends: ['Nada', 'Mucho'] },
];

/** Without a goal from the trainer, the usual 2 litres as a guide. */
export const DEFAULT_WATER_ML = 2000;
const GLASS = 250;

const thousands = (n: number) => n.toLocaleString('es-ES');

/** The days around `day`, shared by the wellbeing and water cards. */
export function useDailyChecks(day: string) {
  const since = addDays(day, -7);
  return useQuery({ queryKey: ['daily-checks', since], queryFn: () => listDailyChecks(since) });
}

function useSaveDay(day: string, row: DailyCheck | undefined) {
  const qc = useQueryClient();
  const key = ['daily-checks', addDays(day, -7)];
  return useMutation({
    mutationFn: (changes: DailyCheckChanges) => {
      // The row as the cache has it *now*, not as this render saw it: the
      // wellbeing and water cards save the same day, and one whose POST just
      // created the row must be seen, or the day is posted a second time.
      const list = qc.getQueryData<DailyCheck[] | null>(key);
      return saveDailyCheck(day, list?.find((c) => c.date === day) ?? row, changes);
    },
    onSuccess: (saved) => {
      // In the cache at once, so the next save of the day patches it even
      // before the refetch below lands.
      qc.setQueryData<DailyCheck[] | null>(key, (list) =>
        !list
          ? list
          : list.some((c) => c.date === day)
            ? list.map((c) => (c.date === day ? saved : c))
            : [...list, saved],
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['daily-checks'] }),
  });
}

/** Sleep, mood and stress of a day, 1 to 5; each tap saves. */
export function WellbeingCard({ day, readOnly }: { day: string; readOnly: boolean }) {
  const checks = useDailyChecks(day);
  const row = checks.data?.find((c) => c.date === day);
  const save = useSaveDay(day, row);
  const [hours, setHours] = useState<string | null>(null);
  if (checks.data === null) return null;
  const shownHours = hours ?? (row?.sleep_hours ? String(Number(row.sleep_hours)).replace('.', ',') : '');
  const pending = save.isPending ? (save.variables as DailyCheckChanges) : {};
  const valueOf = (k: ScaleKey) => (k in pending ? pending[k] : row?.[k]) ?? null;

  return (
    <section className="card" aria-label="Cómo estás">
      <h2>Cómo estás</h2>
      <label className="inline">
        Horas de sueño
        <input
          inputMode="decimal"
          className="short"
          value={shownHours}
          disabled={readOnly}
          placeholder="p. ej. 7,5"
          onChange={(e) => setHours(e.target.value)}
          onBlur={() => {
            if (hours === null) return;
            const v = hours.trim() ? Number(hours.replace(',', '.')) : null;
            if (v !== null && (Number.isNaN(v) || v < 0 || v > 24)) return;
            save.mutate({ sleep_hours: v === null ? null : String(v) });
            setHours(null);
          }}
        />
      </label>
      {SCALES.map((s) => (
        <fieldset key={s.key} className="plain scale" aria-label={s.label}>
          <legend>{s.label}</legend>
          <span className="row">
            {[1, 2, 3, 4, 5].map((n) => {
              const on = valueOf(s.key) === n;
              return (
                <button
                  key={n}
                  type="button"
                  className={`small${on ? '' : ' ghost'}`}
                  aria-pressed={on}
                  aria-label={`${s.label}: ${n}${n === 1 ? ` (${s.ends[0]})` : n === 5 ? ` (${s.ends[1]})` : ''}`}
                  disabled={readOnly || save.isPending}
                  onClick={() => save.mutate({ [s.key]: on ? null : n })}
                >
                  {n}
                </button>
              );
            })}
          </span>
          <span className="muted sub scale-ends">
            <span>1 {s.ends[0]}</span>
            <span>5 {s.ends[1]}</span>
          </span>
        </fieldset>
      ))}
      {save.isError && <p className="error small">No se pudo guardar.</p>}
    </section>
  );
}

/** Water drunk on a day against the goal, a glass at a time. */
export function WaterCard({ day, readOnly }: { day: string; readOnly: boolean }) {
  const checks = useDailyChecks(day);
  const goalQ = useClientGoal();
  const row = checks.data?.find((c) => c.date === day);
  const save = useSaveDay(day, row);
  if (checks.data === null) return null;
  const goal = goalQ.data?.water_ml_day || DEFAULT_WATER_ML;
  const fromTrainer = !!goalQ.data?.water_ml_day;
  const pending = save.isPending ? (save.variables as DailyCheckChanges).water_ml : undefined;
  const ml = pending ?? row?.water_ml ?? 0;
  const pct = Math.min(100, Math.round((ml / goal) * 100));
  const add = (n: number) => save.mutate({ water_ml: Math.max(0, ml + n) });

  return (
    <section className="card" aria-label="Agua">
      <h2>Agua</h2>
      <p>
        <strong>{thousands(ml)} ml</strong> de {thousands(goal)} ml{ml >= goal ? ' ✓' : ''}
      </p>
      <div className="meter" role="progressbar" aria-label="Agua del día" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={ml}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {!readOnly && (
        <div className="row">
          <button className="small" disabled={save.isPending} onClick={() => add(GLASS)}>
            + Vaso ({GLASS} ml)
          </button>
          <button className="small ghost" disabled={save.isPending} onClick={() => add(500)}>
            + 500 ml
          </button>
          <button className="small ghost" aria-label="Quitar un vaso" disabled={save.isPending || ml === 0} onClick={() => add(-GLASS)}>
            −
          </button>
        </div>
      )}
      {!fromTrainer && <p className="muted sub">Objetivo orientativo; tu entrenador puede ajustarlo.</p>}
      {save.isError && <p className="error small">No se pudo guardar.</p>}
    </section>
  );
}
