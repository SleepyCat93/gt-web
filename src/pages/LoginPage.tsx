import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AuthError, login } from '../api/auth';
import { Wordmark } from '../components/Logo';
import InstallHint from '../components/InstallHint';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(user.trim(), password);
      const from = (location.state as { from?: string } | null)?.from ?? '/';
      navigate(from, { replace: true });
    } catch (err) {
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
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </section>
  );
}
