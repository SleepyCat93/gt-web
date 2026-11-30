import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { setActingAs } from '../api/acting';
import { clientName } from '../api/coach';
import { useActingAs, useMyClients } from '../hooks';

/** A trainer's clients, to work on their diary, check-ins and routines. */
export default function ClientsPage() {
  const clients = useMyClients();
  const acting = useActingAs();
  const qc = useQueryClient();
  const navigate = useNavigate();

  function workAs(id: number, name: string) {
    setActingAs({ id, name });
    // Nothing cached from one account may show on another.
    qc.clear();
    navigate('/');
  }

  return (
    <>
      <header className="topbar">
        <h1 className="day">Mis clientes</h1>
      </header>
      {clients.isLoading && <p className="muted">Cargando…</p>}
      {clients.isError && <p className="error">No se pudo cargar la lista de clientes.</p>}
      {clients.data === null && <p className="muted">Esta sección es para entrenadores.</p>}
      {clients.data?.length === 0 && (
        <section className="card">
          <p>Aún no tienes clientes asignados.</p>
          <p className="muted small">Los asigna el administrador del gimnasio.</p>
        </section>
      )}
      {clients.data && clients.data.length > 0 && (
        <section className="card">
          <ul className="results">
            {clients.data.map((c) => {
              const name = clientName(c);
              const current = acting?.id === c.client;
              return (
                <li key={c.id} className="draft">
                  <span>
                    <strong>{name}</strong>
                    {name !== c.client_username && <span className="muted small"> · {c.client_username}</span>}
                  </span>
                  {current ? (
                    <span className="muted small">Trabajando ahora</span>
                  ) : c.client_consented === false ? (
                    <span className="muted small">Aún no ha aceptado la privacidad</span>
                  ) : (
                    <button className="small" aria-label={`Trabajar como ${name}`} onClick={() => workAs(c.client, name)}>
                      Trabajar como
                    </button>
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
    </>
  );
}
