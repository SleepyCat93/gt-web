import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AuthError, CodeRequiredError, login } from '../api/auth';
import { loginWithPasskey, PasskeyCancelled, passkeysOnServer } from '../api/passkeys';
import { Wordmark } from '../components/Logo';
import InstallHint from '../components/InstallHint';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Trainers: after the password, the code sent to their email.
  const [askCode, setAskCode] = useState(false);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [passkeys, setPasskeys] = useState(false);

  useEffect(() => {
    let live = true;
    void passkeysOnServer().then((on) => live && setPasskeys(on));
    return () => {
      live = false;
    };
  }, []);

  function goOn() {
    const from = (location.state as { from?: string } | null)?.from ?? '/';
    navigate(from, { replace: true });
  }

  async function onPasskey() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await loginWithPasskey();
      goOn();
    } catch (err) {
      if (err instanceof PasskeyCancelled) return;
      setError(err instanceof Error && err.message ? err.message : 'No hay conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await login(user.trim(), password, askCode ? code.trim() : undefined);
      goOn();
    } catch (err) {
      if (err instanceof CodeRequiredError) {
        setAskCode(true);
        setCode('');
        setNotice(err.message);
        return;
      }
      // A failed fetch (no network, server down) is a TypeError, not an AuthError.
      setError(err instanceof AuthError ? err.message : 'No hay conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card login">
      <h1 className="login-brand">
        <Wordmark size={56} />
      </h1>
      <p className="muted login-tagline">Tu seguimiento, con tu entrenador.</p>
      <InstallHint />
      {(location.state as { notice?: string } | null)?.notice && (
        <p className="muted" role="status">
          {(location.state as { notice: string }).notice}
        </p>
      )}
      {(location.state as { deleted?: boolean } | null)?.deleted && (
        <p className="muted" role="status">
          Tu cuenta y tus datos se han borrado.
        </p>
      )}
      <form onSubmit={onSubmit}>
        <label>
          Usuario o email
          <input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {askCode && (
          <label>
            Código del correo
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              required
              autoFocus
            />
          </label>
        )}
        {notice && (
          <p className="muted" role="status">
            {notice} Caduca en 10 minutos.
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
        {askCode && (
          <button
            type="button"
            className="ghost small"
            disabled={busy}
            onClick={() => {
              setAskCode(false);
              setCode('');
              setNotice(null);
            }}
          >
            Pedir otro código
          </button>
        )}
      </form>
      {passkeys && !askCode && (
        <>
          <p className="muted small login-or">o</p>
          <button type="button" className="ghost" disabled={busy} onClick={onPasskey}>
            Entrar con huella o cara
          </button>
        </>
      )}
    </section>
  );
}
