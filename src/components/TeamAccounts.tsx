import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import {
  createMember,
  memberName,
  resetMemberPassword,
  setMemberActive,
  type GymMember,
  type NewMember,
} from '../api/coach';

function accountError(err: unknown): string {
  if (err instanceof ApiError && err.status === 403) return 'No puedes cambiar esta cuenta (es tuya o tiene más permisos que tú).';
  if (err instanceof ApiError && err.status === 400 && err.body && typeof err.body === 'object') {
    const body = err.body as Record<string, unknown>;
    const first = Object.values(body).flat()[0];
    if (first === 'This username is already taken.') return 'Ese usuario ya existe.';
    if (first === 'This email is already in use.') return 'Ese correo ya lo usa otra cuenta.';
    if ('username' in body) return 'El usuario solo puede llevar letras, números y . @ + - _';
    if (typeof first === 'string') return `El servidor no lo aceptó: ${first}`;
  }
  return 'No se pudo guardar.';
}

/** A password shown once, to hand over to the person. */
export function PasswordNotice({ who, password, onClose }: { who: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="share" role="status" aria-label="Contraseña nueva">
      <p>
        Contraseña de <strong>{who}</strong>:
      </p>
      <p>
        <code className="password">{password}</code>{' '}
        <button
          type="button"
          className="ghost small"
          onClick={() =>
            navigator.clipboard?.writeText(password).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? '✓ Copiada' : 'Copiar'}
        </button>
      </p>
      <p className="muted sub">Apúntala y dásela en persona: no se vuelve a mostrar. Puede cambiarla en Ajustes.</p>
      <button type="button" onClick={onClose}>
        Hecho
      </button>
    </div>
  );
}

const EMPTY: NewMember = { username: '', first_name: '', last_name: '', email: '', role: 'member', trainer: null };

/** New client or trainer account in the manager's gym. */
export function NewAccount({ trainers, onCreated }: { trainers: GymMember[]; onCreated: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<NewMember>(EMPTY);
  const [created, setCreated] = useState<{ who: string; password: string } | null>(null);
  const save = useMutation({
    mutationFn: () => createMember({ ...form, username: form.username.trim(), trainer: form.role === 'member' ? form.trainer : null }),
    onSuccess: async (m) => {
      setCreated({ who: `${memberName(m)} (${m.username})`, password: m.password });
      setForm(EMPTY);
      setOpen(false);
      await onCreated();
    },
  });
  const set = <K extends keyof NewMember>(k: K, v: NewMember[K]) => setForm({ ...form, [k]: v });

  return (
    <section className="card" aria-label="Altas">
      <div className="meal-head">
        <h2>Altas</h2>
        {!open && (
          <button className="small" onClick={() => setOpen(true)}>
            + Nueva cuenta
          </button>
        )}
      </div>
      {created && <PasswordNotice who={created.who} password={created.password} onClose={() => setCreated(null)} />}
      {open && (
        <form
          aria-label="Nueva cuenta"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="tabs">
            <button type="button" className={`tab${form.role === 'member' ? ' on' : ''}`} aria-pressed={form.role === 'member'} onClick={() => set('role', 'member')}>
              Cliente
            </button>
            <button type="button" className={`tab${form.role === 'trainer' ? ' on' : ''}`} aria-pressed={form.role === 'trainer'} onClick={() => set('role', 'trainer')}>
              Entrenador
            </button>
          </div>
          <label>
            Usuario
            <input value={form.username} onChange={(e) => set('username', e.target.value)} required autoCapitalize="none" autoComplete="off" />
          </label>
          <div className="grid2">
            <label>
              Nombre
              <input value={form.first_name} onChange={(e) => set('first_name', e.target.value)} />
            </label>
            <label>
              Apellidos
              <input value={form.last_name} onChange={(e) => set('last_name', e.target.value)} />
            </label>
          </div>
          <label>
            Correo (opcional)
            <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
          </label>
          {form.role === 'member' && trainers.length > 0 && (
            <label>
              Entrenador
              <select value={form.trainer ?? ''} onChange={(e) => set('trainer', e.target.value ? Number(e.target.value) : null)}>
                <option value="">Sin entrenador por ahora</option>
                {trainers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {memberName(t)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="muted sub">La contraseña la genera el servidor y la verás una sola vez.</p>
          {save.isError && <p className="error small">{accountError(save.error)}</p>}
          <div className="row">
            <button type="submit" disabled={save.isPending || !form.username.trim()}>
              Crear cuenta
            </button>
            <button type="button" className="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Everybody in the gym: new password, switch the account off or on. */
export function Accounts({ members, me, onChanged }: { members: GymMember[]; /** The manager's own username. */ me: string | null; onChanged: () => Promise<unknown> }) {
  const [confirm, setConfirm] = useState<{ id: number; what: 'password' | 'active' } | null>(null);
  const [shown, setShown] = useState<{ who: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reset = useMutation({
    mutationFn: (m: GymMember) => resetMemberPassword(m.id),
    onSuccess: (r, m) => {
      setShown({ who: `${memberName(m)} (${m.username})`, password: r.password });
      setConfirm(null);
      setError(null);
    },
    onError: (e) => setError(accountError(e)),
  });
  const active = useMutation({
    mutationFn: (m: GymMember) => setMemberActive(m.id, !m.is_active),
    onSuccess: async () => {
      setConfirm(null);
      setError(null);
      await onChanged();
    },
    onError: (e) => setError(accountError(e)),
  });
  const sorted = [...members].sort((a, b) => Number(b.is_active) - Number(a.is_active) || memberName(a).localeCompare(memberName(b), 'es'));

  return (
    <section className="card datacard" aria-label="Cuentas">
      <h2>Cuentas</h2>
      {shown && <PasswordNotice who={shown.who} password={shown.password} onClose={() => setShown(null)} />}
      {error && <p className="error small">{error}</p>}
      <ul className="results">
        {sorted.map((m) => {
          const asking = confirm?.id === m.id ? confirm.what : null;
          return (
            <li key={m.id} className={`draft${m.is_active ? '' : ' muted'}`}>
              <span>
                {memberName(m)} <span className="muted small">{m.username}</span>{' '}
                <span className="tags inline">
                  {m.is_trainer && <span className="pill">Entrenador</span>}
                  {!m.is_active && <span className="pill">Desactivada</span>}
                </span>
              </span>
              {m.username === me ? (
                <span className="muted small">Tú</span>
              ) : asking ? (
                <span className="row">
                  <button
                    className={`small${asking === 'active' && m.is_active ? ' danger' : ''}`}
                    disabled={reset.isPending || active.isPending}
                    onClick={() => (asking === 'password' ? reset.mutate(m) : active.mutate(m))}
                  >
                    {asking === 'password' ? 'Generar' : m.is_active ? 'Desactivar' : 'Activar'}
                  </button>
                  <button className="ghost small" onClick={() => setConfirm(null)}>
                    No
                  </button>
                </span>
              ) : (
                <span className="row">
                  {m.is_active && (
                    <button className="ghost small" aria-label={`Nueva contraseña para ${memberName(m)}`} onClick={() => setConfirm({ id: m.id, what: 'password' })}>
                      🔑
                    </button>
                  )}
                  <button
                    className="ghost small"
                    aria-label={`${m.is_active ? 'Desactivar' : 'Activar'} ${memberName(m)}`}
                    onClick={() => setConfirm({ id: m.id, what: 'active' })}
                  >
                    {m.is_active ? 'Desactivar' : 'Activar'}
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted sub">Una cuenta desactivada no puede entrar, pero sus datos se conservan.</p>
    </section>
  );
}
