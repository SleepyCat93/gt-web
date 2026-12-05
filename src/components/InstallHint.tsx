import { useState } from 'react';
import { dismissInstallHint, canInstallOnIos, shouldShowInstallHint } from '../lib/pwa';

/** The steps to put CatTrainer on the iPhone's Home Screen, for iOS 26 and older. */
export function InstallSteps() {
  return (
    <ol className="install-steps">
      <li>
        Abre CatTrainer en <strong>Safari</strong>.
      </li>
      <li>
        Toca <strong>Compartir</strong> (el cuadrado con una flecha hacia arriba). En iOS 26, si no lo ves, toca primero
        el botón <strong>···</strong> de la barra de direcciones.
      </li>
      <li>
        Desliza hacia abajo y toca <strong>Añadir a pantalla de inicio</strong>. Deja activado{' '}
        <em>Abrir como app web</em> y toca <strong>Añadir</strong>.
      </li>
      <li>Abre CatTrainer desde el nuevo icono: se verá a pantalla completa y podrá avisarte de tu medicación.</li>
    </ol>
  );
}

/**
 * On an iPhone or iPad in the browser: how to put CatTrainer on the Home
 * Screen. Installed, it opens full screen and can receive medication reminders.
 */
export default function InstallHint() {
  const [show, setShow] = useState(shouldShowInstallHint);
  const [steps, setSteps] = useState(false);
  if (!show) return null;
  return (
    <div className="notice install-hint" role="note" aria-label="Instalar CatTrainer en el iPhone">
      <span>
        <strong>Pon CatTrainer en tu pantalla de inicio:</strong> se abre como una app, a pantalla completa, y te puede
        avisar. En Safari: <em>Compartir</em> → <em>Añadir a pantalla de inicio</em>.{steps && <InstallSteps />}
      </span>
      <span className="row">
        {!steps && (
          <button className="ghost small" onClick={() => setSteps(true)}>
            Ver cómo
          </button>
        )}
        <button
          className="small"
          onClick={() => {
            dismissInstallHint();
            setShow(false);
          }}
        >
          Entendido
        </button>
      </span>
    </div>
  );
}

/** Ajustes: the same guide, always there on an iPhone that has not installed it yet. */
export function InstallCard() {
  if (!canInstallOnIos()) return null;
  return (
    <section className="card" aria-label="Pantalla de inicio">
      <h2>Añadir a la pantalla de inicio</h2>
      <p className="muted small">CatTrainer se abrirá como una app, a pantalla completa, y podrá avisarte.</p>
      <InstallSteps />
    </section>
  );
}
