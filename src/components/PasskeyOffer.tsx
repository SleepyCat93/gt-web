import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useActingAs } from '../hooks';
import { PasskeyAlreadyHere, passkeysOnServer } from '../api/passkeys';
import { dismissPasskeyOffer, passkeyOfferDue } from '../lib/passkeyHints';
import { isIos, shouldShowInstallHint } from '../lib/pwa';
import { PasskeyAddControls, usePasskeyFlow } from './usePasskeyFlow';

/** «Face ID», «la huella o el PIN de Windows»…: what this device will ask for. */
export function unlockWords(ua = navigator.userAgent, touch = navigator.maxTouchPoints ?? 0): string {
  if (isIos(ua, touch)) return 'Face ID o Touch ID';
  if (/Windows/.test(ua)) return 'Windows Hello (cara, huella o PIN)';
  if (/Macintosh/.test(ua)) return 'Touch ID o la contraseña del Mac';
  if (/Android/.test(ua)) return 'tu huella o el bloqueo de pantalla';
  return 'tu huella, tu cara o el PIN del dispositivo';
}

/**
 * After signing in with the password: one window that offers a passkey for
 * this device, so next time it is one tap and no password or email code.
 * «Ahora no» quiets it for two weeks; «No volver a preguntar» for good. On an
 * iPhone it waits until CatTrainer is on the Home Screen (or that hint is
 * dismissed), so the two guides never pile up.
 */
export default function PasskeyOffer() {
  const acting = useActingAs();
  const server = useQuery({
    queryKey: ['passkeys-on-server'],
    queryFn: passkeysOnServer,
    staleTime: Infinity,
  });
  const [open, setOpen] = useState(() => passkeyOfferDue() && !shouldShowInstallHint());
  const [done, setDone] = useState(false);
  const flow = usePasskeyFlow(() => setDone(true));
  const alreadyHere = flow.run.error instanceof PasskeyAlreadyHere;

  const later = useCallback(() => {
    if (!done && !alreadyHere) dismissPasskeyOffer(false);
    setOpen(false);
  }, [done, alreadyHere]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && later();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, later]);

  if (!open || acting || server.data !== true) return null;

  return (
    <>
      <div className="scrim show" aria-hidden="true" onClick={later} />
      <section className="card offer-dialog" role="dialog" aria-modal="true" aria-labelledby="passkey-offer-title">
        <h2 id="passkey-offer-title">Entra sin contraseña</h2>
        {done || alreadyHere ? (
          <>
            <p role="status">
              {done ? 'Listo.' : 'Este dispositivo ya tenía una passkey.'} La próxima vez pulsa{' '}
              <strong>«Entrar con huella o cara»</strong> y entrarás con {unlockWords()}, sin contraseña ni código.
            </p>
            <button type="button" onClick={() => setOpen(false)}>
              Entendido
            </button>
          </>
        ) : (
          <>
            <p>
              Crea una <strong>passkey</strong> en este dispositivo y la próxima vez entra con {unlockWords()}: sin
              escribir usuario ni contraseña y sin código por correo.
            </p>
            <p className="muted small">
              Tu huella o tu cara no salen del dispositivo. Puedes quitarla cuando quieras en Ajustes.
            </p>
            <PasskeyAddControls
              flow={flow}
              label="Crear passkey"
              extra={
                !flow.askPassword && (
                  <button type="button" className="ghost" onClick={later}>
                    Ahora no
                  </button>
                )
              }
            />
            {flow.error && (
              <p className="error small" role="alert">
                {flow.error}
              </p>
            )}
            <button
              type="button"
              className="ghost small"
              onClick={() => {
                dismissPasskeyOffer(true);
                setOpen(false);
              }}
            >
              No volver a preguntar
            </button>
          </>
        )}
      </section>
    </>
  );
}
