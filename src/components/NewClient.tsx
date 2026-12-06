import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { createMyClient, getClientQuota, memberName, type NewClient as NewClientInput } from '../api/coach';
import { PasswordNotice } from './TeamAccounts';

const EMPTY: NewClientInput = { username: '', first_name: '', last_name: '', email: '' };

function newClientError(err: unknown, limit: number | undefined): string {
  if (err instanceof ApiError && err.status === 403) return 'Antes tienes que aceptar el acuerdo de encargado del tratamiento (Ajustes).';
  if (err instanceof ApiError && err.status === 400 && err.body && typeof err.body === 'object') {
    const body = err.body as Record<string, unknown>;
    if ('limit' in body) return `Ya has creado ${limit ?? 10} clientes, el máximo. Si necesitas más, pídeselo al administrador.`;
    const first = Object.values(body).flat()[0];
    if (first === 'This username is already taken.') return 'Ese usuario ya existe.';
    if (first === 'This email is already in use.') return 'Ese correo ya lo usa otra cuenta.';
    if ('username' in body) return 'El usuario solo puede llevar letras, números y . @ + - _';
  }
  return 'No se pudo crear la cuenta.';
}

/**
 * A trainer creates a client account: it lands in their gym and is assigned
 * to them at once. Up to the server's limit (10 by default).
 */
export default function NewClient() {
  const qc = useQueryClient();
  const quota = useQuery({ queryKey: ['client-quota'], queryFn: getClientQuota, staleTime: 60_000 });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<NewClientInput>(EMPTY);
  const [created, setCreated] = useState<{ who: string; password: string } | null>(null);
  const save = useMutation({
    mutationFn: () => createMyClient({ ...form, username: form.username.trim() }),
    onSuccess: async (m) => {
      setCreated({ who: `${memberName(m)} (${m.username})`, password: m.password });
      qc.setQueryData(['client-quota'], m.quota);
      setForm(EMPTY);
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['my-clients'] });
    },
  });
  // Older server, or not a trainer: nothing to show.
  if (!quota.data) return null;
  const q = quota.data;
  const set = <K extends keyof NewClientInput>(k: K, v: NewClientInput[K]) => setForm({ ...form, [k]: v });

  return (
    <section className="card" aria-label="Nuevo cliente">
      <div className="meal-head">
        <h2>Nuevo cliente</h2>
        <span className="muted small">
          {q.created} de {q.limit} creados
        </span>
      </div>
      {created && <PasswordNotice who={created.who} password={created.password} onClose={() => setCreated(null)} />}
      {!open &&
        (q.left > 0 ? (
          <button className="small" onClick={() => setOpen(true)}>
            + Crear cliente
          </button>
        ) : (
          <p className="muted small">Has llegado al máximo de {q.limit} clientes creados por ti. Si necesitas más, pídeselo al administrador.</p>
        ))}
      {open && (
        <form
          aria-label="Crear cliente"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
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
          <p className="muted sub">
            Se te asigna a ti. La contraseña la genera el servidor y la verás una sola vez; al entrar, tu cliente tendrá que aceptar la privacidad.
          </p>
          {save.isError && <p className="error small">{newClientError(save.error, q.limit)}</p>}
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
