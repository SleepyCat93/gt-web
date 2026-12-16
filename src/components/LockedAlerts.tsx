import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Capacitor } from '@capacitor/core';
import { enableLockedAlerts, lockedAlertsAsked, lockedAlertsState, markLockedAlertsAsked, type LockedAlerts } from '../api/restAlarm';
import { askExact, exactAllowed } from '../api/reminders';
import { isIos } from '../lib/pwa';

/** The device's state, read once, and the «Permitir» action (it must follow a tap). */
export function useLockedAlerts() {
  const [state, setState] = useState<LockedAlerts | null>(null);
  useEffect(() => {
    let alive = true;
    void lockedAlertsState().then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, []);
  const enable = useMutation({
    mutationFn: enableLockedAlerts,
    onSuccess: setState,
    onSettled: markLockedAlertsAsked,
  });
  return { state, enable };
}

const blocked = () =>
  isIos()
    ? 'Los avisos están bloqueados. Actívalos en Ajustes del iPhone → Notificaciones → CatTrainer.'
    : Capacitor.isNativePlatform()
      ? 'Los avisos están bloqueados. Actívalos en Ajustes del móvil → Aplicaciones → CatTrainer → Notificaciones.'
      : 'El navegador tiene bloqueados los avisos de esta web. Permítelos desde el candado de la barra de direcciones.';

const INSTALL =
  'En iPhone los avisos solo llegan a la app instalada: toca Compartir → «Añadir a pantalla de inicio» y ábrela desde ahí.';

/** Welcome step: one tap to allow the phone's alerts (rest timer and medication). */
export function WelcomeAlerts({ onDone }: { onDone: () => void }) {
  const { state, enable } = useLockedAlerts();
  const enabled = enable.isSuccess;
  useEffect(() => {
    if (state === 'on' && enabled) onDone();
  }, [state, enabled, onDone]);
  return (
    <div aria-label="Avisos">
      <h2>Avisos del móvil</h2>
      <p>Para que el móvil suene y vibre al acabar cada descanso del entreno, aunque esté bloqueado, y te avise de tus tomas.</p>
      {state === 'install' && <p className="small">{INSTALL}</p>}
      {state === 'denied' && <p className="error small">{blocked()}</p>}
      {state === 'unsupported' && <p className="muted small">Este navegador no puede mandar avisos. Durante el entreno, deja la pantalla encendida.</p>}
      {state === 'on' && !enable.isSuccess && <p className="small">✓ Ya están permitidos en este móvil.</p>}
      <div className="row">
        {state === 'off' && (
          <button disabled={enable.isPending} onClick={() => enable.mutate()}>
            Permitir avisos
          </button>
        )}
        <button className={state === 'off' ? 'ghost' : undefined} onClick={onDone}>
          {state === 'off' ? 'Ahora no' : 'Seguir'}
        </button>
      </div>
    </div>
  );
}

/**
 * In the rest panel, once: ask right there instead of sending the person to
 * Ajustes. After «Ahora no» it is not asked again (Ajustes still has it).
 */
export function RestAlertsAsk({ onEnabled }: { onEnabled: () => void }) {
  const { state, enable } = useLockedAlerts();
  const [hidden, setHidden] = useState(lockedAlertsAsked);
  if (hidden || state === null || state === 'on' || state === 'unsupported') return null;
  if (state === 'install' || state === 'denied')
    return <p className="muted small center-text">Con la pantalla bloqueada no sonará. {state === 'install' ? INSTALL : blocked()}</p>;
  return (
    <div className="rest-ask" role="group" aria-label="Avisar con la pantalla bloqueada">
      <p className="small">¿Quieres que suene y vibre aunque bloquees el móvil?</p>
      <div className="row center">
        <button
          className="small"
          disabled={enable.isPending}
          onClick={() =>
            enable.mutate(undefined, {
              onSuccess: (s) => {
                if (s === 'on') {
                  setHidden(true);
                  onEnabled();
                }
              },
            })
          }
        >
          Sí, avisar
        </button>
        <button
          className="ghost small"
          onClick={() => {
            markLockedAlertsAsked();
            setHidden(true);
          }}
        >
          Ahora no
        </button>
      </div>
    </div>
  );
}

/** Ajustes: the state in one line and the button when it is off. */
export function SettingsAlerts() {
  const { state, enable } = useLockedAlerts();
  const native = Capacitor.isNativePlatform();
  const [exact, setExact] = useState(true);
  useEffect(() => {
    if (native && state === 'on') void exactAllowed().then(setExact);
  }, [native, state]);
  if (state === null) return null;
  return (
    <div>
      <h3 className="small">Con la pantalla bloqueada</h3>
      {state === 'on' ? (
        <>
          <p className="small">✓ Suena y vibra al acabar el descanso, aunque el móvil esté bloqueado.</p>
          {native && !exact && (
            <>
              <p className="small">Android puede retrasarlo unos segundos. Permite las alarmas exactas para que sea en el momento justo.</p>
              <button className="small" onClick={() => void askExact().then(setExact)}>
                Permitir alarmas exactas
              </button>
            </>
          )}
        </>
      ) : state === 'off' ? (
        <button className="small" disabled={enable.isPending} onClick={() => enable.mutate()}>
          Permitir avisos
        </button>
      ) : state === 'install' ? (
        <p className="small">{INSTALL}</p>
      ) : state === 'denied' ? (
        <p className="error small">{blocked()}</p>
      ) : (
        <p className="small muted">Este navegador no puede avisar con la pantalla bloqueada. Deja la pantalla encendida durante el entreno.</p>
      )}
    </div>
  );
}
