/** The app's name: change it here (and in index.html, capacitor.config.ts and Android's strings.xml). */
export const APP_NAME = 'CatTrainer';

/**
 * Who runs this server. Fill in before production: the legal pages
 * show these values. Kept out of the texts so each server can set its own.
 */
export const HOLDER = {
  name: '[Titular pendiente]',
  /** Tax id; empty for the free, non-commercial pilot (then it is not shown). */
  id: '',
  email: 'cattrainerprivacidad@gmail.com',
  site: typeof window === 'undefined' ? '' : window.location.host,
};

/** Version of the texts below; it must match CONSENT_VERSION on the server. */
export const TERMS_VERSION = '2026-12';
export const TERMS_DATE = '1 de diciembre de 2026';
