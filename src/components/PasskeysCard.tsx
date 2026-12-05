import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthError } from '../api/auth';
import { OfflineError } from '../api/net';
import {
  addPasskey,
  confirmPassword,
  listPasskeys,
  PasskeyCancelled,
  PasskeyError,
  passkeysOnServer,
  PasswordNeeded,
  removePasskey,
  type Passkey,
} from '../api/passkeys';

type Pending = { kind: 'add' } | { kind: 'remove'; passkey: Passkey };

function when(seconds: number | null): string {
  if (!seconds) return 'nunca';
  return new Date(seconds * 1000).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

function message(err: unknown): string | null {
  if (!err || err instanceof PasskeyCancelled) return null;
  if (err instanceof PasskeyError || err instanceof PasswordNeeded || err instanceof AuthError) return err.message;
  if (err instanceof OfflineError) return 'Sin conexión con el servidor. Inténtalo de nuevo.';
  return 'No se pudo completar. Inténtalo de nuevo.';
}

/**
 * Ajustes → Entrar con huella: passkeys of this account. Creating or removing
 * one asks for the password first (only if the last confirmation is old).
 */
export default function PasskeysCard() {
  const qc = useQueryClient();
  const server = useQuery({ queryKey: ['passkeys-on-server'], queryFn: passkeysOnServer, staleTime: Infinity });
  const available = server.data === true;
  const list = useQuery({ queryKey: ['passkeys'], queryFn: listPasskeys, enabled: available });
  // What to do once the password is confirmed.
  const [pending, setPending] = useState<Pending | null>(null);
  const [askPassword, setAskPassword] = useState(false);
  const [password, setPassword] = useState('');

  const run = useMutation({
    mutationFn: async (p: Pending) => (p.kind === 'add' ? addPasskey() : removePasskey(p.passkey.id)),
    onSuccess: () => {
      setPending(null);
      setAskPassword(false);
      void qc.invalidateQueries({ queryKey: ['passkeys'] });
    },
    onError: (err, p) => {
      if (err instanceof PasswordNeeded) {
        setPending(p);
        setAskPassword(true);
      }
    },
  });
  const confirm = useMutation({
    mutationFn: () => confirmPassword(password),
    onSuccess: () => {
      setPassword('');
      setAskPassword(false);
      if (pending) run.mutate(pending);
    },
  });

  if (!available) return null;

  function submitPassword(e: FormEvent) {
    e.preventDefault();
    if (password) confirm.mutate();
  }

  const error = message(confirm.error) ?? (askPassword ? null : message(run.error));
  const passkeys = list.data ?? [];

  return (
    <section className="card" aria-label="Entrar con huella">
      <h2>Entrar con huella o cara</h2>
      <p className="muted small">
        Crea una passkey en este dispositivo y entra con tu huella, tu cara o el PIN del dispositivo, sin contraseña
        ni código por correo. Tu huella no sale del dispositivo: el servidor solo guarda una clave pública.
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
                  if (window.confirm(`¿Quitar la passkey «${p.name}»? En ese dispositivo tendrás que entrar con contraseña.`))
                    run.mutate({ kind: 'remove', passkey: p });
                }}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
      {askPassword ? (
        <form onSubmit={submitPassword}>
          <label>
            Confirma tu contraseña
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
            />
          </label>
          <div className="row">
            <button type="submit" disabled={!password || confirm.isPending}>
              {confirm.isPending ? 'Comprobando…' : 'Continuar'}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setAskPassword(false);
                setPending(null);
                setPassword('');
                confirm.reset();
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <button type="button" disabled={run.isPending} onClick={() => run.mutate({ kind: 'add' })}>
          {run.isPending ? 'Esperando a tu huella…' : 'Crear passkey en este dispositivo'}
        </button>
      )}
      {run.isSuccess && !askPassword && (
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
