import { Link, useNavigate } from 'react-router-dom';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import Icon from '../components/Icon';
import { agoText, clientStatus, quietDays, type ClientStatus } from '../api/clientStatus';
import { setActingAs } from '../api/acting';
import { clientName } from '../api/coach';
import { useActingAs, useMyClients } from '../hooks';
import Loading from '../components/Loading';
import NewClient from '../components/NewClient';

/** A trainer's clients, to work on their diary, check-ins and routines. */
export default function ClientsPage() {
  const clients = useMyClients();
  const acting = useActingAs();
  const qc = useQueryClient();
  const navigate = useNavigate();

  // Only clients who accepted the terms can be read.
  const readable = (clients.data ?? []).filter((c) => c.client_consented !== false);
  const statuses = useQueries({
    queries: readable.map((c) => ({ queryKey: ['client-status', c.client], queryFn: () => clientStatus(c.client), staleTime: 120_000 })),
  });
  const statusOf = new Map(readable.map((c, i) => [c.client, statuses[i]?.data]));

  function workAs(id: number, name: string, to = '/') {
    if (acting?.id !== id) {
      setActingAs({ id, name });
      // Nothing cached from one account may show on another.
      qc.clear();
    }
    navigate(to);
  }

  return (
    <>
      <header className="topbar">
        <h1 className="sr-only">Mis clientes</h1>
      </header>
      {clients.isLoading && <Loading cards={1} />}
      {clients.isError && <p className="error">No se pudo cargar la lista de clientes.</p>}
      {clients.data === null && <p className="muted">Esta sección es para entrenadores.</p>}
      {clients.data?.length === 0 && (
        <section className="card">
          <p>Aún no tienes clientes asignados.</p>
          <p className="muted small">Créalos aquí abajo o pide al administrador del gimnasio que te los asigne.</p>
        </section>
      )}
      {clients.data && clients.data.length > 0 && (
        <section className="card">
          <ul className="clients">
            {clients.data.map((c) => {
              const name = clientName(c);
              const current = acting?.id === c.client;
              const st = statusOf.get(c.client);
              return (
                <li key={c.id} className="client">
                  <span className="avatar" aria-hidden="true">
                    {name[0]?.toUpperCase()}
                  </span>
                  <span className="client-main">
                    <span className="client-name">
                      <strong>{name}</strong>
                      {name !== c.client_username && <span className="muted small"> · {c.client_username}</span>}
                    </span>
                    {st && <StatusLine s={st} />}
                  </span>
                  {c.client_consented === false ? (
                    <span className="muted small">Aún no ha aceptado la privacidad</span>
                  ) : (
                    <span className="client-actions">
                      {current ? (
                        <span className="muted small">Trabajando ahora</span>
                      ) : (
                        <button className="small" aria-label={`Trabajar como ${name}`} onClick={() => workAs(c.client, name)}>
                          Trabajar como
                        </button>
                      )}
                      <button
                        className="ghost small"
                        aria-label={`Ver y comparar las fotos de ${name}`}
                        onClick={() => workAs(c.client, name, '/checkin?fotos=comparar')}
                      >
                        Fotos
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="small">
            <Link to="/dietas">Biblioteca de dietas</Link>: crea dietas y asígnalas a tus clientes.
          </p>
          <p className="muted small">
            Al trabajar como un cliente ves y cambias su diario, comidas y rutinas. Su peso y su perfil solo los puede cambiar él.
          </p>
        </section>
      )}
      {clients.data && !acting && <NewClient />}
    </>
  );
}

/** Last weight, food and workout, and a warning after three quiet days. */
function StatusLine({ s }: { s: ClientStatus }) {
  const quiet = quietDays(s);
  const kg = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
  return (
    <span className="client-status">
      {quiet !== null && quiet >= 3 && <span className="pill flag-high">Sin registrar hace {quiet} días</span>}
      {quiet === null && <span className="pill">Aún sin datos</span>}
      <span className="muted small client-facts">
        <span title="Último peso">
          <Icon name="scale" size={14} /> {s.weight ? `${kg(s.weight.value)} kg${s.weight.change ? ` (${s.weight.change > 0 ? '+' : ''}${kg(s.weight.change)})` : ''}` : '—'}
        </span>
        <span title="Última comida apuntada">
          <Icon name="food" size={14} /> {agoText(s.food)}
        </span>
        <span title="Último entreno">
          <Icon name="dumbbell" size={14} /> {agoText(s.workout)}
        </span>
      </span>
    </span>
  );
}
