/** The app's name: change it here (and in index.html, capacitor.config.ts and Android's strings.xml). */
export const APP_NAME = 'CatTrainer';

/**
 * Who runs this server. Fill in before production: the legal pages
 * show these values. Kept out of the texts so each server can set its own.
 */
export const HOLDER = {
  name: 'SleepyCats',
  /** Tax id; empty for the free, non-commercial pilot (then it is not shown). */
  id: '',
  email: 'cattrainerprivacidad@gmail.com',
  /** Who signs the data processing agreement with each trainer; the public name when empty. */
  legalName: '',
  site: typeof window === 'undefined' ? '' : window.location.host,
};

/** Version of the texts below; it must match CONSENT_VERSION on the server. */
export const TERMS_VERSION = '2026-12-06';
export const TERMS_DATE = '6 de diciembre de 2026';

/** Version of the data processing agreement; it must match PROCESSOR_AGREEMENT_VERSION on the server. */
export const AGREEMENT_VERSION = '2026-12';
export const AGREEMENT_DATE = '6 de diciembre de 2026';

/** The holder as a party to the agreement with the trainers. */
export const agreementHolder = () => HOLDER.legalName || HOLDER.name;
