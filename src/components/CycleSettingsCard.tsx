import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getCycleSettings, updateCycleSettings } from '../api/cycle';

/** Turn the menstrual cycle on or off and set its usual lengths. A trainer working as the user only sees them. */
export default function CycleSettingsCard({ readOnly = false, owner = 'me' }: { readOnly?: boolean; owner?: number | 'me' }) {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['cycle-settings', owner], queryFn: getCycleSettings });
  const [cycle, setCycle] = useState<string | null>(null);
  const [period, setPeriod] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: updateCycleSettings,
    onSuccess: (s) => {
      qc.setQueryData(['cycle-settings', owner], s);
      setCycle(null);
      setPeriod(null);
    },
  });
  const s = settings.data;
  if (!s) return null;
  const c = cycle ?? String(s.cycle_length);
  const p = period ?? String(s.period_length);
  const valid = Number(c) >= 15 && Number(c) <= 60 && Number(p) >= 1 && Number(p) <= 15;
  return (
    <section className="card" aria-label="Ciclo menstrual">
      <h2>Ciclo menstrual</h2>
      <label className="check">
        <input type="checkbox" checked={s.enabled} disabled={readOnly || save.isPending} onChange={(e) => save.mutate({ enabled: e.target.checked })} />
        Llevar el seguimiento de mi ciclo
      </label>
      <p className="muted sub">
        {readOnly
          ? 'Solo lo cambia tu cliente.'
          : 'Opcional. Lo ves tú y tu entrenador, que no puede cambiarlo. Al apagarlo se oculta, pero lo apuntado se conserva.'}
      </p>
      {s.enabled && (
        <form
          className="grid2"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) save.mutate({ cycle_length: Number(c), period_length: Number(p) });
          }}
        >
          <label>
            Ciclo habitual (días)
            <input inputMode="numeric" value={c} disabled={readOnly} onChange={(e) => setCycle(e.target.value)} />
          </label>
          <label>
            Regla habitual (días)
            <input inputMode="numeric" value={p} disabled={readOnly} onChange={(e) => setPeriod(e.target.value)} />
          </label>
          {(cycle !== null || period !== null) && (
            <button type="submit" className="small" disabled={!valid || save.isPending}>
              Guardar
            </button>
          )}
        </form>
      )}
      {(cycle !== null || period !== null) && !valid && <p className="error small">El ciclo va de 15 a 60 días y la regla de 1 a 15.</p>}
      {save.isError && <p className="error small">No se pudo guardar.</p>}
    </section>
  );
}
