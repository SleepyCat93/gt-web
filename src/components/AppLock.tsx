import { useEffect, useRef, useState, type ReactNode } from 'react';
import { App as CapApp } from '@capacitor/app';
import { useNavigate } from 'react-router-dom';
import { logout } from '../api/auth';
import { confirmSignOut } from '../api/offline';
import {
  LOCK_AFTER_MS,
  appLockOffered,
  appLockOn,
  appLockStatus,
  appLockSupported,
  markAppLockOffered,
  setAppLock,
  unlockApp,
  type UnlockResult,
} from '../lib/appLock';
import { LogoIcon } from './Logo';

const WHY: Partial<Record<UnlockResult, string>> = {
  lockout: 'Demasiados intentos. Espera un poco o entra con tu contraseña.',
  unavailable: 'Este móvil ya no tiene huella ni bloqueo de pantalla. Entra con tu contraseña.',
  error: 'No se pudo comprobar. Vuelve a intentarlo.',
};

/**
 * The app opens locked when the person chose so, and locks again after a
 * while in the background; the fingerprint, the face or the screen lock opens
 * it. Whatever is open underneath (a workout) stays as it was.
 */
export function AppLockGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(() => appLockSupported() && appLockOn());
  const [why, setWhy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const away = useRef<number | null>(null);
  const navigate = useNavigate();

  async function ask() {
    if (asking) return;
    setAsking(true);
    const r = await unlockApp();
    setAsking(false);
    if (r === 'ok') {
      setLocked(false);
      setWhy(null);
    } else setWhy(WHY[r] ?? null);
  }

  useEffect(() => {
    if (!appLockSupported()) return;
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!appLockOn()) return;
      if (!isActive) away.current = Date.now();
      else if (away.current !== null && Date.now() - away.current >= LOCK_AFTER_MS) setLocked(true);
    });
    return () => {
      void sub.then((s) => s.remove());
    };
  }, []);

  // Ask as soon as it locks, without a tap.
  useEffect(() => {
    if (locked) void ask();
  }, [locked]);

  return (
    <>
      {children}
      {locked && (
        <div className="app-lock" role="dialog" aria-modal="true" aria-labelledby="app-lock-title">
          <LogoIcon size={72} />
          <h1 id="app-lock-title">CatTrainer está bloqueada</h1>
          <p className="muted">Usa tu huella, tu cara o el bloqueo de pantalla del móvil.</p>
          <button className="done-btn" onClick={() => void ask()} disabled={asking}>
            🔓 Desbloquear
          </button>
          {why && (
            <p className="warn small" role="alert">
              {why}
            </p>
          )}
          <button
            className="ghost"
            onClick={() => {
              if (!confirmSignOut()) return;
              logout();
              setLocked(false);
              navigate('/login', { replace: true });
            }}
          >
            Entrar con contraseña
          </button>
        </div>
      )}
    </>
  );
}

/** Settings → Seguridad: switch the lock on (after one unlock, so it is known to work) or off. */
export function AppLockCard() {
  const [on, setOn] = useState(appLockOn);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    void appLockStatus().then((s) => setAvailable(s.available));
  }, []);
  if (!appLockSupported()) return null;
  return (
    <section className="card" aria-labelledby="app-lock-card">
      <h2 id="app-lock-card">Abrir la app con la huella</h2>
      <p className="muted small">
        Al abrir CatTrainer (o volver a ella tras 5 minutos) te pedirá la huella, la cara o el bloqueo de pantalla del
        móvil. Tu huella no sale del móvil: la app solo sabe si lo has desbloqueado.
      </p>
      {available === false && <p className="warn small">Este móvil no tiene huella ni bloqueo de pantalla configurados.</p>}
      <label className="check">
        <input
          type="checkbox"
          checked={on}
          disabled={available !== true && !on}
          onChange={async (e) => {
            setMsg(null);
            if (!e.target.checked) {
              setAppLock(false);
              setOn(false);
              return;
            }
            const r = await unlockApp('Para activarlo');
            if (r === 'ok') {
              setAppLock(true);
              setOn(true);
            } else setMsg(WHY[r] ?? 'No se ha activado.');
          }}
        />
        Pedir la huella al abrir la app
      </label>
      {msg && <p className="small warn">{msg}</p>}
    </section>
  );
}

/** Once after signing in on the Android app: offer the lock. */
export function AppLockOffer() {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!appLockSupported() || appLockOffered() || appLockOn()) return;
    void appLockStatus().then((s) => s.available && setOpen(true));
  }, []);
  if (!open) return null;
  return (
    <section className="card offer-dialog" role="dialog" aria-modal="true" aria-labelledby="app-lock-offer">
      <h2 id="app-lock-offer">¿Abrir la app con tu huella?</h2>
      <p className="small">
        Así no tienes que escribir la contraseña: al abrir CatTrainer te pedirá la huella, la cara o el bloqueo de
        pantalla. Puedes cambiarlo en Ajustes.
      </p>
      {msg && <p className="small warn">{msg}</p>}
      <div className="row">
        <button
          className="ghost"
          onClick={() => {
            markAppLockOffered();
            setOpen(false);
          }}
        >
          Ahora no
        </button>
        <button
          className="grow"
          onClick={async () => {
            const r = await unlockApp('Para activarlo');
            if (r === 'ok') {
              setAppLock(true);
              setOpen(false);
            } else if (r !== 'cancelled') setMsg(WHY[r] ?? 'No se ha activado.');
          }}
        >
          Sí, con huella
        </button>
      </div>
    </section>
  );
}
