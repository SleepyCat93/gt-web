import { useEffect, useState } from 'react';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  SYNC_DAYS,
  connectHealth,
  disconnectHealth,
  healthConnectAvailable,
  healthConnectState,
  openHealthSettings,
  syncHealth,
  type SyncSummary,
} from '../api/healthConnect';
import { useActingAs } from '../hooks';

const HOUR = 3_600_000;

function refresh(qc: QueryClient) {
  for (const key of ['weights', 'activity', 'daily-checks', 'report-weights', 'latest-measurement'])
    void qc.invalidateQueries({ queryKey: [key] });
}

function summary(s: SyncSummary): string {
  const parts = [
    s.steps.length && `pasos de ${s.steps.length} ${s.steps.length === 1 ? 'día' : 'días'}`,
    s.weight.length && `${s.weight.length} ${s.weight.length === 1 ? 'peso' : 'pesos'}`,
    s.sleep.length && `sueño de ${s.sleep.length} ${s.sleep.length === 1 ? 'noche' : 'noches'}`,
    s.cardio.length && `cardio de ${s.cardio.length} ${s.cardio.length === 1 ? 'día' : 'días'}`,
  ].filter(Boolean);
  return parts.length ? `Añadido: ${parts.join(', ')}.` : 'Todo estaba al día.';
}

/** Reads Health Connect at most once an hour while the app is open. Renders nothing. */
export function HealthAutoSync() {
  const qc = useQueryClient();
  const acting = useActingAs();
  useEffect(() => {
    if (!healthConnectAvailable() || acting) return;
    const run = () => {
      const s = healthConnectState();
      if (!s.on || document.visibilityState !== 'visible') return;
      if (s.last && Date.now() - new Date(s.last).getTime() < HOUR) return;
      void syncHealth()
        .then(() => refresh(qc))
        .catch(() => undefined);
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  }, [acting, qc]);
  return null;
}

/** Ajustes: connect Samsung Health (through Health Connect), sync now or disconnect. */
export default function HealthConnectCard() {
  const qc = useQueryClient();
  const [state, setState] = useState(healthConnectState);
  const [result, setResult] = useState<string | null>(null);
  const sync = useMutation({
    mutationFn: () => syncHealth(),
    onSuccess: (s) => {
      setState(healthConnectState());
      setResult(summary(s));
      refresh(qc);
    },
  });
  const connect = useMutation({
    mutationFn: connectHealth,
    onSuccess: (r) => {
      setState(healthConnectState());
      if (r === 'ok') sync.mutate();
      else
        setResult(
          r === 'missing'
            ? 'Este móvil no tiene Health Connect. En Android 13 o anterior, instala «Health Connect» desde Google Play y vuelve a intentarlo.'
            : 'No se ha dado permiso. Puedes darlo cuando quieras desde aquí.',
        );
    },
    onError: () => setResult('No se pudo abrir Health Connect.'),
  });
  if (!healthConnectAvailable()) return null;
  return (
    <section className="card" aria-label="Samsung Health">
      <h2>Samsung Health y relojes</h2>
      <p className="small">
        Trae tus pasos, peso, sueño y entrenos de cardio de Samsung Health (o de cualquier app que use Health Connect) de los últimos {SYNC_DAYS} días. Solo
        lee: no escribe nada en tu móvil.
      </p>
      {state.on ? (
        <>
          <p className="small">
            ✓ Conectado.{' '}
            {state.last && `Última lectura: ${new Date(state.last).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}.`}
          </p>
          <div className="row wrap">
            <button className="small" disabled={sync.isPending} onClick={() => sync.mutate()}>
              {sync.isPending ? 'Leyendo…' : 'Sincronizar ahora'}
            </button>
            <button className="ghost small" onClick={() => void openHealthSettings()}>
              Permisos
            </button>
            <button
              className="ghost small"
              onClick={() => {
                disconnectHealth();
                setState(healthConnectState());
                setResult('Desconectado. Para quitar también el permiso, abre «Permisos».');
              }}
            >
              Desconectar
            </button>
          </div>
        </>
      ) : (
        <button className="small" disabled={connect.isPending} onClick={() => connect.mutate()}>
          Conectar
        </button>
      )}
      {result && (
        <p className="muted small" role="status">
          {result}
        </p>
      )}
      {sync.isError && <p className="error small">No se pudo leer Health Connect.</p>}
      <p className="muted sub">En Samsung Health activa antes: Ajustes → Health Connect, para que comparta sus datos. Nunca se sustituye lo que escribes a mano.</p>
    </section>
  );
}
