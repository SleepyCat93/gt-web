import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { acceptConsent, getConsent, needsConsent } from '../api/consent';
import { logout } from '../api/auth';
import { OfflineError, retryUnlessOffline } from '../api/net';
import Offline from './Offline';
import { APP_NAME } from '../legal/holder';
import Loading from './Loading';

/**
 * Asks for the explicit consent to the processing of health data before
 * anything else, when the server requires a version the user has not
 * accepted. A failed check lets the app through: the server still refuses
 * trainers access to clients who have not accepted. No answer from the server
 * at all (offline, timeout) shows the «Sin conexión» screen with a retry.
 */
export default function ConsentGate({ children }: { children: ReactNode }) {
  const consent = useQuery({ queryKey: ['consent'], queryFn: getConsent, staleTime: Infinity, retry: retryUnlessOffline });
  if (consent.isPending) return <Loading />;
  // The first request after opening the app: if the server does not answer, say so instead of loading for ever.
  if (consent.error instanceof OfflineError)
    return <Offline retrying={consent.isFetching} onRetry={() => void consent.refetch()} />;
  if (!needsConsent(consent.data)) return <>{children}</>;
  return <ConsentForm version={consent.data!.required_version!} />;
}

function ConsentForm({ version }: { version: string }) {
  const qc = useQueryClient();
  const [adult, setAdult] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [terms, setTerms] = useState(false);
  const accept = useMutation({
    mutationFn: () => acceptConsent(version),
    onSuccess: (state) => qc.setQueryData(['consent'], state),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (adult && privacy && terms) accept.mutate();
  }

  return (
    <form className="card consent" aria-label="Consentimiento" onSubmit={onSubmit}>
      <h1>Antes de empezar</h1>
      <p>
        {APP_NAME} guarda datos sobre tu salud (peso, medidas, comidas, entrenamientos y actividad) para que tu entrenador haga tu
        seguimiento.
      </p>
      <label className="check">
        <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        Tengo 18 años o más.
      </label>
      <label className="check">
        <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
        <span>
          He leído la{' '}
          <Link to="/privacidad" target="_blank" rel="noreferrer">
            política de privacidad
          </Link>{' '}
          y doy mi consentimiento explícito para que se traten mis datos de salud con esa finalidad, y para que mi entrenador los vea
          aunque esté fuera de la Unión Europea.
        </span>
      </label>
      <label className="check">
        <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
        <span>
          Acepto las{' '}
          <Link to="/condiciones" target="_blank" rel="noreferrer">
            condiciones de uso
          </Link>{' '}
          y entiendo que {APP_NAME} no da consejo médico.
        </span>
      </label>
      <p className="muted small">Puedes retirar el consentimiento y borrar tu cuenta cuando quieras desde Ajustes.</p>
      {accept.isError && (
        <p className="error" role="alert">
          No se pudo guardar. Prueba otra vez.
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={!(adult && privacy && terms) || accept.isPending}>
          Aceptar y continuar
        </button>
        <button type="button" className="ghost" onClick={() => logout()}>
          Salir
        </button>
      </div>
    </form>
  );
}
