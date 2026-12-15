import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { activitySince, setActivity, type ActivityKind } from '../api/activity';
import { useClientGoal } from '../hooks';
import { addDays, dayString, formatDay } from '../lib/date';
import { weekOf } from '../lib/reports';

const thousands = (n: number) => Math.round(n).toLocaleString('es-ES', { useGrouping: true });

/** Steps or cardio per day from `from` (by default the last eight weeks). */
export function useActivity(kind: ActivityKind, from = weekOf(addDays(dayString(), -55))) {
  return useQuery({ queryKey: ['activity', kind, from], queryFn: () => activitySince(kind, from) });
}

/** Steps and cardio minutes of one day, against the trainer's goals. */
export default function ActivityCard({ initialDay, hideDay = false }: { initialDay?: string; hideDay?: boolean }) {
  const qc = useQueryClient();
  const goal = useClientGoal().data;
  const [day, setDay] = useState(initialDay ?? dayString());
  // Load back to the chosen day, so saving an old day replaces what it had.
  const recent = weekOf(addDays(dayString(), -55));
  const from = day < recent ? weekOf(day) : recent;
  const steps = useActivity('steps', from);
  const cardio = useActivity('cardio', from);
  const daySteps = steps.data?.find((d) => d.day === day);
  const dayCardio = cardio.data?.find((d) => d.day === day);
  const [f, setF] = useState({ steps: '', cardio: '' });
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Values typed but not saved yet: a refetch (after saving another day, or a
  // background refresh) must not replace them with what the server has.
  const edited = useRef(false);

  // Show what the chosen day already has, so saving replaces it knowingly.
  // Only when the day changes: later data arriving is handled below, and
  // only while nothing has been typed.
  useEffect(() => {
    edited.current = false;
    setF({ steps: daySteps ? String(daySteps.value) : '', cardio: dayCardio ? String(dayCardio.value) : '' });
  }, [day]);
  useEffect(() => {
    if (edited.current) return;
    setF({ steps: daySteps ? String(daySteps.value) : '', cardio: dayCardio ? String(dayCardio.value) : '' });
  }, [daySteps?.value, dayCardio?.value]);
  // A new day starts unsaved; new values after a save keep the «Guardado ✓».
  useEffect(() => setSaved(false), [day]);

  const save = useMutation({
    mutationFn: async (v: { steps: number | null; cardio: number | null }) => {
      if (v.steps !== (daySteps?.value ?? null)) await setActivity('steps', day, v.steps, daySteps);
      if (v.cardio !== (dayCardio?.value ?? null)) await setActivity('cardio', day, v.cardio, dayCardio);
    },
    onSuccess: async () => {
      // The refetch below brings the saved values back into the fields: the
      // edit is no longer «in progress».
      edited.current = false;
      setSaved(true);
      await qc.invalidateQueries({ queryKey: ['activity'] });
    },
  });

  const parse = (v: string, max: number): number | null | typeof NaN => {
    const t = v.trim().replace(/\./g, '').replace(',', '.');
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : NaN;
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const s = parse(f.steps, 200000);
    const c = parse(f.cardio, 1440);
    if (Number.isNaN(s)) return setProblem('Pasos: escribe un número entre 0 y 200.000.');
    if (Number.isNaN(c)) return setProblem('Cardio: escribe los minutos (0 a 1440).');
    setProblem(null);
    save.mutate({ steps: s, cardio: c });
  }

  const monday = weekOf(day);
  const weekCardio = (cardio.data ?? []).filter((d) => d.day >= monday && d.day < addDays(monday, 7)).reduce((a, d) => a + d.value, 0);

  return (
    <form className="card" aria-label="Actividad" onSubmit={submit}>
      <h2>Actividad</h2>
      {hideDay ? (
        <p className="muted small">{formatDay(day)}</p>
      ) : (
        <label>
          Día
          <input type="date" value={day} max={dayString()} onChange={(e) => setDay(e.target.value)} required />
        </label>
      )}
      <div className="row">
        <label>
          Pasos
          <input
            inputMode="numeric"
            value={f.steps}
            onChange={(e) => {
              edited.current = true;
              setSaved(false);
              setF((x) => ({ ...x, steps: e.target.value }));
            }}
            placeholder={goal?.steps_per_day ? `Objetivo ${thousands(goal.steps_per_day)}` : 'p. ej. 8000'}
          />
        </label>
        <label>
          Cardio (min)
          <input
            inputMode="numeric"
            value={f.cardio}
            onChange={(e) => {
              edited.current = true;
              setSaved(false);
              setF((x) => ({ ...x, cardio: e.target.value }));
            }}
            placeholder="p. ej. 30"
          />
        </label>
      </div>
      <p className="muted small">
        Cardio esta semana: {thousands(weekCardio)} min
        {goal?.cardio_minutes_week ? ` de ${thousands(goal.cardio_minutes_week)}` : ''}. Si el día ya tenía datos, se
        sustituyen.
      </p>
      <button type="submit" disabled={save.isPending}>
        {saved && !save.isPending ? 'Guardado ✓' : 'Guardar actividad'}
      </button>
      {saved && (
        <p className="muted small" role="status">
          Actividad del {formatDay(day).toLowerCase()} guardada.
        </p>
      )}
      {(problem || save.isError) && (
        <p className="error small" role="alert">
          {problem ?? 'No se pudo guardar la actividad.'}
        </p>
      )}
    </form>
  );
}
