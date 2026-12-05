import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AuthError } from '../api/auth';
import { OfflineError } from '../api/net';
import {
  addPasskey,
  confirmPassword,
  PasskeyCancelled,
  PasskeyError,
  PasswordNeeded,
  removePasskey,
  type Passkey,
} from '../api/passkeys';

export type PasskeyStep = { kind: 'add' } | { kind: 'remove'; passkey: Passkey };

function message(err: unknown): string | null {
  if (!err || err instanceof PasskeyCancelled) return null;
  if (err instanceof PasskeyError || err instanceof PasswordNeeded || err instanceof AuthError) return err.message;
  if (err instanceof OfflineError) return 'Sin conexión con el servidor. Inténtalo de nuevo.';
  return 'No se pudo completar. Inténtalo de nuevo.';
}

/**
 * Creating or removing a passkey, with the password asked first when the
 * server wants it. After the password, creating waits for one more tap:
 * Safari only opens the fingerprint/face prompt right after a tap.
 */
export function usePasskeyFlow(onDone?: (step: PasskeyStep) => void) {
  const qc = useQueryClient();
  const [pending, setPending] = useState<PasskeyStep | null>(null);
  const [askPassword, setAskPassword] = useState(false);
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');

  const run = useMutation({
    mutationFn: async (p: PasskeyStep) => (p.kind === 'add' ? addPasskey() : removePasskey(p.passkey.id)),
    onSuccess: (_data, p) => {
      setPending(null);
      setAskPassword(false);
      setReady(false);
      void qc.invalidateQueries({ queryKey: ['passkeys'] });
      onDone?.(p);
    },
    onError: (err, p) => {
      setReady(false);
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
      run.reset();
      if (pending?.kind === 'add') setReady(true);
      else if (pending) run.mutate(pending);
    },
  });

  function cancel() {
    setAskPassword(false);
    setReady(false);
    setPending(null);
    setPassword('');
    confirm.reset();
    run.reset();
  }

  function submitPassword(e: FormEvent) {
    e.preventDefault();
    if (password) confirm.mutate();
  }

  const error = message(confirm.error) ?? (askPassword ? null : message(run.error));
  return {
    run,
    confirm,
    askPassword,
    ready,
    password,
    setPassword,
    submitPassword,
    cancel,
    error,
  };
}

export type PasskeyFlow = ReturnType<typeof usePasskeyFlow>;

/** The add button, or the password step, or the tap that opens the prompt. */
export function PasskeyAddControls({ flow, label, extra }: { flow: PasskeyFlow; label: string; extra?: ReactNode }) {
  const { run, confirm, askPassword, ready, password, setPassword, submitPassword, cancel } = flow;
  if (askPassword)
    return (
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
          <button type="button" className="ghost" onClick={cancel}>
            Cancelar
          </button>
        </div>
      </form>
    );
  return (
    <div className="row">
      <button type="button" disabled={run.isPending} onClick={() => run.mutate({ kind: 'add' })}>
        {run.isPending ? 'Esperando a tu huella…' : ready ? 'Usar mi huella o cara' : label}
      </button>
      {extra}
    </div>
  );
}
