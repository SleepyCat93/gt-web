import { setRefused, useRefused } from '../api/connection';

/**
 * Being without signal, or having sets and meals still to send, is never
 * shown: they go out by themselves. Only a change the server refused for good
 * is, because it is lost unless the person does it again.
 */
export default function OfflineNotice() {
  const refused = useRefused();
  if (!refused) return null;
  return (
    <div className="offline-strip" role="alert">
      <span>{refused}</span>
      <button type="button" className="small ghost" onClick={() => setRefused(null)}>
        Entendido
      </button>
    </div>
  );
}
