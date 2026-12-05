/**
 * What this browser remembers about passkeys, so the sign-in screen and the
 * «create a passkey» offer fit the device: nothing secret, only flags.
 */

const HERE = 'gt.passkeyHere';
const OFFER = 'gt.passkeyOffer';

/** Days the offer stays quiet after «Ahora no». */
export const SNOOZE_DAYS = 14;

/** This browser has a passkey for CatTrainer (made or used here). */
export function hasPasskeyHere(): boolean {
  return localStorage.getItem(HERE) === '1';
}

export function markPasskeyHere() {
  localStorage.setItem(HERE, '1');
}

/** The passkey of this device no longer works (removed on the server). */
export function forgetPasskeyHere() {
  localStorage.removeItem(HERE);
}

/** «Ahora no»: ask again in SNOOZE_DAYS. «No volver a preguntar»: never. */
export function dismissPasskeyOffer(forever: boolean, now = Date.now()) {
  localStorage.setItem(OFFER, forever ? 'never' : String(now + SNOOZE_DAYS * 86_400_000));
}

/** Whether the offer may show now (the server and the page decide the rest). */
export function passkeyOfferDue(now = Date.now()): boolean {
  if (hasPasskeyHere()) return false;
  const v = localStorage.getItem(OFFER);
  if (!v) return true;
  if (v === 'never') return false;
  return now >= Number(v);
}
