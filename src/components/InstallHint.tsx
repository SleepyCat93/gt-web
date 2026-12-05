import { useState } from 'react';
import { dismissInstallHint, shouldShowInstallHint } from '../lib/pwa';

/**
 * On an iPhone or iPad in the browser: how to put CatTrainer on the Home
 * Screen. Installed, it opens full screen and can receive medication reminders.
 */
export default function InstallHint() {
  const [show, setShow] = useState(shouldShowInstallHint);
  if (!show) return null;
  return (
    <div className="notice install-hint" role="note" aria-label="Instalar CatTrainer en el iPhone">
      <span>
        <strong>Instala CatTrainer en tu iPhone:</strong> en Safari toca <em>Compartir</em> (el cuadrado con
        una flecha hacia arriba) y luego <em>Añadir a pantalla de inicio</em>.
      </span>
      <button
        className="small"
        onClick={() => {
          dismissInstallHint();
          setShow(false);
        }}
      >
        Entendido
      </button>
    </div>
  );
}
