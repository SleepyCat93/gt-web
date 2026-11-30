import { Link } from 'react-router-dom';

/**
 * Required by the AGPL: every user can get the source code of what they use.
 * Do not remove these links.
 */
export const SOURCE_URL = 'https://github.com/SleepyCat93/gt-web';
export const SERVER_SOURCE_URL = 'https://github.com/SleepyCat93/wger';

export default function Footer() {
  return (
    <footer className="footer">
      <a href={SOURCE_URL} target="_blank" rel="noreferrer">
        Código fuente
      </a>
      {' · '}
      <a href={SERVER_SOURCE_URL} target="_blank" rel="noreferrer">
        Servidor (basado en wger)
      </a>
      {' · AGPL-3.0 · Alimentos: Open Food Facts (ODbL) y USDA · Ejercicios: wger (CC-BY-SA 4.0)'}
      <br />
      <Link to="/privacidad">Privacidad</Link>
      {' · '}
      <Link to="/condiciones">Condiciones</Link>
      {' · '}
      <Link to="/aviso-legal">Aviso legal</Link>
    </footer>
  );
}
