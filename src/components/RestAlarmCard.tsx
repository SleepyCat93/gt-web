import { Capacitor } from '@capacitor/core';
import { SettingsAlerts } from './LockedAlerts';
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
            <li key={s.value} className="draft sound-pick">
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
      <SettingsAlerts />
    </section>
  );
}
