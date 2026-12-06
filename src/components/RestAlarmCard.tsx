import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { enableWebPush, webPushState } from '../api/webPush';
import { askExact, exactAllowed } from '../api/reminders';
import { isIos } from '../lib/pwa';
import { REST_SOUNDS, playRestSound, setRestSound, useRestSound } from '../lib/restSound';

/** The sound at the end of the rest, and the alarm with the screen locked. */
export default function RestAlarmCard() {
  const sound = useRestSound();
  return (
    <section className="card" id="entrenos" aria-label="Fin del descanso">
      <h2>Fin del descanso</h2>
      <fieldset className="plain">
        <legend className="small muted">Sonido</legend>
        <ul className="results">
          {REST_SOUNDS.map((s) => (
            <li key={s.value} className="draft">
              <label className="check inline-check">
                <input type="radio" name="rest-sound" checked={sound === s.value} onChange={() => setRestSound(s.value)} />
                {s.label}
              </label>
              <button
                type="button"
                className="ghost small"
                aria-label={`Probar ${s.label.toLowerCase()}`}
                onClick={() => playRestSound(s.value)}
              >
                ▶ Probar
              </button>
            </li>
          ))}
        </ul>
      </fieldset>
      <p className="muted small">
        {Capacitor.isNativePlatform()
          ? 'Suena como aviso del móvil: la música baja mientras suena y vuelve después.'
          : isIos()
            ? 'Mientras suena, la música del iPhone baja y vuelve después.'
            : 'Mientras suena, el navegador intenta bajar la música; si en tu móvil no lo hace, elige «Alarma digital», que se oye mejor por encima.'}
      </p>
      {Capacitor.isNativePlatform() ? <NativeLocked /> : <WebLocked />}
    </section>
  );
}

/** Android app: the notification rings at the end of the rest; exact alarms make it on time. */
function NativeLocked() {
  const [state, setState] = useState<{ allowed: boolean; exact: boolean } | null>(null);
  const check = () =>
    Promise.all([LocalNotifications.checkPermissions(), exactAllowed()])
      .then(([p, exact]) => setState({ allowed: p.display === 'granted', exact }))
      .catch(() => setState(null));
  useEffect(() => {
    void check();
  }, []);
  if (!state) return null;
  return (
    <div>
      <h3 className="small">Con la pantalla bloqueada</h3>
      {!state.allowed ? (
        <>
          <p className="small">Para que suene y vibre con el móvil bloqueado, permite los avisos de la app.</p>
          <button className="small" onClick={() => void LocalNotifications.requestPermissions().then(check)}>
            Permitir avisos
          </button>
        </>
      ) : !state.exact ? (
        <>
          <p className="small">Los avisos están permitidos, pero Android puede retrasarlos unos segundos. Permite las alarmas exactas para que suene en el momento justo.</p>
          <button className="small" onClick={() => void askExact().then(check)}>
            Permitir alarmas exactas
          </button>
        </>
      ) : (
        <p className="small">✓ Suena y vibra al acabar el descanso, aunque la pantalla esté bloqueada.</p>
      )}
    </div>
  );
}

/** Browser or installed web app: one Web Push from the server at the end of each rest. */
function WebLocked() {
  const [state, setState] = useState<Awaited<ReturnType<typeof webPushState>> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void webPushState()
      .then(setState)
      .catch(() => setState('unsupported'));
  }, []);
  const enable = useMutation({
    mutationFn: enableWebPush,
    onMutate: () => setFailed(false),
    onSuccess: (s) => {
      setState(s);
      setFailed(s !== 'on' && s !== 'denied');
    },
    onError: () => setFailed(true),
  });
  if (state === null) return null;
  return (
    <div>
      <h3 className="small">Con la pantalla bloqueada</h3>
      {state === 'on' ? (
        <p className="small">
          ✓ Activado en este dispositivo: al acabar el descanso te llega un aviso que vibra
          {isIos() ? ' (en iPhone, según tus ajustes de notificaciones)' : ''}.
        </p>
      ) : state === 'install' ? (
        <p className="small">
          En iPhone, una web no puede vibrar con la pantalla bloqueada. Instálala (Compartir → «Añadir a pantalla de inicio»), ábrela desde
          ahí y vuelve aquí para activar el aviso.
        </p>
      ) : state === 'unsupported' ? (
        <p className="small muted">Este navegador no puede avisar con la pantalla bloqueada. Deja la pantalla encendida durante el entreno.</p>
      ) : (
        <>
          <p className="small">
            Con la pantalla bloqueada la página no puede sonar: el servidor te manda un aviso que vibra al acabar cada descanso. Se usa el mismo
            permiso que los recordatorios de medicación.
          </p>
          {state === 'denied' && (
            <p className="error small">
              {isIos()
                ? 'Los avisos están bloqueados. Actívalos en Ajustes del iPhone → Notificaciones → CatTrainer.'
                : 'El navegador tiene bloqueados los avisos de esta web. Permítelos desde el candado de la barra de direcciones.'}
            </p>
          )}
          {failed && <p className="error small">No se han podido activar ahora. Inténtalo más tarde.</p>}
          {state !== 'denied' && (
            <button className="small" disabled={enable.isPending} onClick={() => enable.mutate()}>
              Activar aviso con pantalla bloqueada
            </button>
          )}
        </>
      )}
    </div>
  );
}
