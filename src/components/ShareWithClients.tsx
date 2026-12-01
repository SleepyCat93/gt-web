import { useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { Client } from '../api/coach';

export interface Shares {
  /** Clients that get it from the trainer. */
  clients: number[];
  /** Clients that have it on their own, so sharing changes nothing for them. */
  already?: number[];
}

export function clientName(c: Client): string {
  return `${c.client_first_name} ${c.client_last_name}`.trim() || c.client_username;
}

/** A trainer picks which of their clients get a food or a saved meal. */
export default function ShareWithClients({
  name,
  hint,
  clients,
  queryKey,
  load,
  save: saveShares,
  invalidate,
  onClose,
}: {
  name: string;
  hint: string;
  clients: Client[];
  queryKey: QueryKey;
  load: () => Promise<Shares>;
  save: (clients: number[]) => Promise<Shares>;
  /** Lists to refresh after saving. */
  invalidate: QueryKey;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const current = useQuery({ queryKey, queryFn: load });
  const [chosen, setChosen] = useState<Set<number> | null>(null);
  const already = new Set(current.data?.already ?? []);
  const picked = chosen ?? new Set(current.data?.clients ?? []);
  const open = clients.filter((c) => !already.has(c.client));
  const save = useMutation({
    mutationFn: () => saveShares([...picked]),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: invalidate });
      void qc.invalidateQueries({ queryKey });
      onClose();
    },
  });
  const all = open.length > 0 && open.every((c) => picked.has(c.client));
  const toggle = (id: number) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };

  return (
    <form
      className="share"
      aria-label={`Compartir ${name}`}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <p>
        <strong>Compartir «{name}»</strong>
        <br />
        <span className="muted sub">{hint}</span>
      </p>
      {current.isLoading ? (
        <p className="muted">Cargando…</p>
      ) : (
        <fieldset className="plain">
          {open.length === 0 ? (
            <label className="check muted">
              <input type="checkbox" checked disabled />
              Todos mis clientes <span className="sub">(ya todos lo tienen)</span>
            </label>
          ) : (
            <label className="check">
              <input type="checkbox" checked={all} onChange={() => setChosen(all ? new Set() : new Set(open.map((c) => c.client)))} />
              Todos mis clientes
            </label>
          )}
          {clients.map((c) =>
            already.has(c.client) ? (
              <label key={c.client} className="check muted">
                <input type="checkbox" checked disabled />
                {clientName(c)} <span className="sub">(ya lo tiene en su lista)</span>
              </label>
            ) : (
              <label key={c.client} className="check">
                <input type="checkbox" checked={picked.has(c.client)} onChange={() => toggle(c.client)} />
                {clientName(c)}
              </label>
            ),
          )}
        </fieldset>
      )}
      {(current.isError || save.isError) && <p className="error">No se pudo {save.isError ? 'guardar' : 'cargar'}.</p>}
      <div className="row">
        <button type="submit" disabled={save.isPending || current.isLoading}>
          Guardar
        </button>
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
