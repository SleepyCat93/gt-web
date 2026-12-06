import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getServerSource } from '../api/agreement';

/**
 * Required by the AGPL: every user can get the source code of what they use.
 * Do not remove these links.
 */
export const SOURCE_URL = 'https://github.com/SleepyCat93/gt-web';
export const SERVER_SOURCE_URL = 'https://github.com/SleepyCat93/wger';

/** The exact source of this build of the app: its commit, or the repository when unknown. */
export function appSourceUrl(commit: string = __APP_COMMIT__): string {
  return commit ? `${SOURCE_URL}/tree/${commit}` : SOURCE_URL;
}

/** The exact source of the server: the commit it says it runs, or the repository. */
export function useServerSourceUrl(): string {
  const source = useQuery({ queryKey: ['server-source'], queryFn: getServerSource, staleTime: Infinity, retry: false });
  return source.data?.code_url || SERVER_SOURCE_URL;
}

export default function Footer() {
  const serverSource = useServerSourceUrl();
  return (
    <footer className="footer">
      <a href={appSourceUrl()} target="_blank" rel="noreferrer">
        Código fuente
      </a>
      {' · '}
      <a href={serverSource} target="_blank" rel="noreferrer">
        Servidor (basado en wger)
      </a>
      {' · '}
      <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
        AGPL-3.0
      </a>
      {' · Alimentos: '}
      <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">
        Open Food Facts
      </a>{' '}
      (
      <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">
        ODbL
      </a>
      ) y USDA · Ejercicios:{' '}
      <a href="https://wger.de" target="_blank" rel="noreferrer">
        wger
      </a>{' '}
      (
      <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.es" target="_blank" rel="noreferrer">
        CC-BY-SA 4.0
      </a>
      )
      <br />
      <Link to="/privacidad">Privacidad</Link>
      {' · '}
      <Link to="/condiciones">Condiciones</Link>
      {' · '}
      <Link to="/aviso-legal">Aviso legal</Link>
      {' · '}
      <Link to="/acuerdo-encargado">Acuerdo de encargado</Link>
    </footer>
  );
}
