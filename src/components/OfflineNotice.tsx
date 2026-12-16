import { useState } from 'react';
import { flushOutbox } from '../api/client';
import { useConnection } from '../api/connection';

/** «2 series y 1 comida pendientes de enviar» */
function waiting(sets: number, meals: number): string {
  const parts = [
    sets ? `${sets} ${sets === 1 ? 'serie' : 'series'}` : '',
    meals ? `${meals} ${meals === 1 ? 'comida' : 'comidas'}` : '',
  ].filter(Boolean);
  if (!parts.length) return 'el entreno pendiente de enviar';
  return `${parts.join(' y ')} ${sets + meals === 1 ? 'pendiente' : 'pendientes'} de enviar`;
}

/**
 * A small strip while the server does not answer, or while sets and meals
 * saved without signal wait to go out. They go by themselves; the button
 * only tries now.
 */
export default function OfflineNotice() {
  const { online, pending, sets, meals, refused } = useConnection();
  const [trying, setTrying] = useState(false);
  if (online && !pending && !refused) return null;
  return (
    <div className={`offline-strip${online && !refused ? ' syncing' : ''}`} role="status">
      {refused && <span>{refused}</span>}
      {(online || pending > 0) && (
        <span>
          {online ? 'Enviando' : 'Sin señal'}
          {' · '}
          {pending > 0 ? waiting(sets, meals) : 'usando lo guardado en el móvil'}
        </span>
      )}
      {pending > 0 && (
        <button
          type="button"
          className="small ghost"
          disabled={trying}
          onClick={() => {
            setTrying(true);
            void flushOutbox().finally(() => setTrying(false));
          }}
        >
          {trying ? 'Enviando…' : 'Enviar ahora'}
        </button>
      )}
    </div>
  );
}
