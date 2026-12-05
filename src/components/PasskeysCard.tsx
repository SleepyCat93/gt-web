import { useQuery } from '@tanstack/react-query';
import { listPasskeys, passkeysOnServer } from '../api/passkeys';
import { PasskeyAddControls, usePasskeyFlow } from './usePasskeyFlow';

function when(seconds: number | null): string {
  if (!seconds) return 'nunca';
  return new Date(seconds * 1000).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Ajustes → Entrar con huella: passkeys of this account. Creating or removing
 * one asks for the password first (only if the last confirmation is old).
 */
export default function PasskeysCard() {
  const server = useQuery({
    queryKey: ['passkeys-on-server'],
    queryFn: passkeysOnServer,
    staleTime: Infinity,
  });
  const available = server.data === true;
  const list = useQuery({
    queryKey: ['passkeys'],
    queryFn: listPasskeys,
    enabled: available,
  });
  const flow = usePasskeyFlow();
  const { run, askPassword, error } = flow;

  if (!available) return null;
  const passkeys = list.data ?? [];

  return (
    <section className="card" id="passkeys" aria-label="Entrar con huella">
      <h2>Entrar con huella o cara</h2>
      <p className="muted small">
        Crea una passkey en este dispositivo y entra con tu huella, tu cara o el PIN del dispositivo, sin contraseña ni
        código por correo. Tu huella no sale del dispositivo: el servidor solo guarda una clave pública.
      </p>
      {list.isError && <p className="error small">No se pudieron cargar tus passkeys.</p>}
      {passkeys.length > 0 && (
        <ul className="passkey-list">
          {passkeys.map((p) => (
            <li key={p.id}>
              <span>
                <strong>{p.name}</strong>
                <br />
                <span className="muted small">
                  Creada el {when(p.createdAt)} · último uso: {when(p.lastUsedAt)}
                </span>
              </span>
              <button
                type="button"
                className="ghost small"
                disabled={run.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      `¿Quitar la passkey «${p.name}»? En ese dispositivo tendrás que entrar con contraseña.`,
                    )
                  )
                    run.mutate({ kind: 'remove', passkey: p });
                }}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
      <PasskeyAddControls flow={flow} label="Crear passkey en este dispositivo" />
      {run.isSuccess && run.variables?.kind === 'add' && !askPassword && (
        <p className="ok small" role="status">
          Listo. La próxima vez pulsa «Entrar con huella o cara» en la pantalla de acceso.
        </p>
      )}
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
