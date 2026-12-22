import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { acceptAgreement, getAgreement, needsAgreement } from '../api/agreement';
import { ApiError } from '../api/client';
import { logout } from '../api/auth';
import { retryUnlessOffline } from '../api/net';
import { AGREEMENT_VERSION } from '../legal/holder';
import ProcessorAgreementText from '../legal/ProcessorAgreementText';
import Loading from './Loading';

/**
 * Trainers accept the data processing agreement (GDPR art. 28) before working
 * with their clients, when the server asks for a version they have not
 * accepted. Clients are never asked (the server answers null for them). A
 * failed check lets the app through: the server still refuses to let a
 * trainer act for clients without it.
 */
export default function AgreementGate({ children }: { children: ReactNode }) {
  const agreement = useQuery({ queryKey: ['processor-agreement'], queryFn: getAgreement, staleTime: Infinity, retry: retryUnlessOffline });
  if (agreement.isPending) return <Loading />;
  if (!needsAgreement(agreement.data)) return <>{children}</>;
  return <AgreementForm />;
}

function AgreementForm() {
  const qc = useQueryClient();
  const [read, setRead] = useState(false);
  const accept = useMutation({
    mutationFn: () => acceptAgreement(AGREEMENT_VERSION),
    onSuccess: (state) => qc.setQueryData(['processor-agreement'], state),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (read) accept.mutate();
  }

  // 400: the server asks for a newer text than this app shows.
  const outdated = accept.error instanceof ApiError && accept.error.status === 400;

  return (
    <form className="card consent" aria-label="Acuerdo de encargado" onSubmit={onSubmit}>
      <h1>Acuerdo de encargado del tratamiento</h1>
      <p>
        Como entrenador, eres el responsable de los datos de tus clientes y nosotros los tratamos por tu cuenta. La ley pide un
        acuerdo por escrito entre los dos: léelo y acéptalo para trabajar con tus clientes. Versión {AGREEMENT_VERSION}.
      </p>
      <div className="agreement-text" tabIndex={0} aria-label="Texto del acuerdo">
        <ProcessorAgreementText />
      </div>
      <p className="muted small">
        También lo tienes en <Link to="/acuerdo-encargado" target="_blank" rel="noreferrer">su propia página</Link> y en Ajustes.
      </p>
      <label className="check">
        <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />
        <span>He leído el acuerdo y lo acepto como responsable de los datos de mis clientes.</span>
      </label>
      {accept.isError && (
        <p className="error" role="alert">
          {outdated ? 'Hay una versión nueva del acuerdo: recarga la app.' : 'No se pudo guardar. Prueba otra vez.'}
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={!read || accept.isPending}>
          Aceptar acuerdo
        </button>
        <button type="button" className="ghost" onClick={() => logout()}>
          Salir
        </button>
      </div>
    </form>
  );
}
