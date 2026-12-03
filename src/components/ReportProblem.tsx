import { HOLDER } from '../legal/holder';
import { reportBody } from '../lib/errorLog';

/** Opens an email to the team with the version and the last errors; the user writes what happened. */
export default function ReportProblem() {
  const href = `mailto:${HOLDER.email}?subject=${encodeURIComponent('Fallo en CatTrainer')}&body=${encodeURIComponent(
    reportBody(__APP_VERSION__),
  )}`;
  return (
    <section className="card" aria-label="Reportar un fallo">
      <h2>¿Algo no funciona?</h2>
      <p className="muted small">
        Se abre un correo con la versión de la app y los últimos errores técnicos. No lleva tus datos de salud: cuéntanos
        qué ha pasado antes de enviarlo.
      </p>
      <a className="button-link" href={href}>
        Reportar un fallo
      </a>
      <p className="muted small">Versión {__APP_VERSION__}</p>
    </section>
  );
}
