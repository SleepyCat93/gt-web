import { Component, type ReactNode } from 'react';
import { logError } from '../lib/errorLog';

const RELOADED_KEY = 'gt.chunkReload';

/** null when storage is blocked (private mode): the flag's state is unknown. */
function readFlag(key: string): boolean | null {
  try {
    return sessionStorage.getItem(key) !== null;
  } catch {
    return null;
  }
}
function writeFlag(key: string): void {
  try {
    sessionStorage.setItem(key, '1');
  } catch {
    // Nothing to do: the reload below still happens.
  }
}

/**
 * A page's code that cannot be downloaded: usually the app was updated while
 * this tab still runs the old version, whose files no longer exist.
 */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError/i.test(
    message,
  );
}

interface Props {
  children: ReactNode;
  /** Changing it (the page's path) clears the error: the menu still works. */
  resetKey: string;
  /** Test seam: defaults to reloading the page once. */
  onReload?: () => void;
}

interface State {
  error: unknown;
}

/**
 * Catches a page that fails while drawing, so the app shows what happened and
 * a way on instead of a blank screen. The error goes to the device's error
 * list (Ajustes → Informar de un problema).
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  componentDidCatch(error: unknown) {
    logError(error);
    // An old version asking for files a new one replaced: load the new one,
    // once (a second failure is shown, never a reload loop). When storage is
    // blocked the flag cannot be read: show the error instead of reloading,
    // since an unmarkable reload would loop.
    if (isChunkLoadError(error) && readFlag(RELOADED_KEY) === false) {
      writeFlag(RELOADED_KEY);
      (this.props.onReload ?? (() => window.location.reload()))();
    }
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error !== null) this.setState({ error: null });
  }

  render() {
    if (this.state.error === null) return this.props.children;
    const offline = isChunkLoadError(this.state.error) && !navigator.onLine;
    return (
      <section className="card" role="alert">
        <h1>{offline ? 'Sin conexión' : 'Algo ha fallado'}</h1>
        <p>
          {offline
            ? 'Esta pantalla aún no está guardada en el dispositivo. Vuelve a probar cuando tengas conexión.'
            : 'Esta pantalla no se ha podido mostrar. Puedes volver a cargarla o ir a otra desde el menú.'}
        </p>
        <button
          type="button"
          onClick={() => {
            try {
              sessionStorage.removeItem(RELOADED_KEY);
            } catch {
              // Already unreadable: the reload below is what matters.
            }
            window.location.reload();
          }}
        >
          Recargar
        </button>
      </section>
    );
  }
}
