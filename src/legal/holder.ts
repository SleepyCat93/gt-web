/** The app's name, provisional until the final one is chosen: change it here only. */
export const APP_NAME = 'GT Testing';

/**
 * Who runs this server. Fill in before production: the legal pages
 * show these values. Kept out of the texts so each server can set its own.
 */
export const HOLDER = {
  name: '[Titular pendiente]',
  id: '[NIF pendiente]',
  email: '[correo de privacidad pendiente]',
  site: typeof window === 'undefined' ? '' : window.location.host,
};

/** Version of the texts below; it must match CONSENT_VERSION on the server. */
export const TERMS_VERSION = '2026-12';
export const TERMS_DATE = '1 de diciembre de 2026';
