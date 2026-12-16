/**
 * The login's proof-of-work challenge (ALTCHA format, made and checked by the
 * server, no third party). The phone searches the number whose SHA-256 with
 * the salt matches the challenge: about a second for a person, a real cost for
 * a bot trying thousands of passwords.
 */
export interface Challenge {
  algorithm: string;
  challenge: string;
  maxnumber: number;
  salt: string;
  signature: string;
}

export function isChallenge(v: unknown): v is Challenge {
  const c = v as Partial<Challenge> | null;
  return (
    !!c &&
    c.algorithm === 'SHA-256' &&
    typeof c.challenge === 'string' &&
    typeof c.salt === 'string' &&
    typeof c.signature === 'string' &&
    typeof c.maxnumber === 'number' &&
    c.maxnumber > 0 &&
    c.maxnumber <= 10_000_000
  );
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const yieldToUi = () => new Promise((r) => setTimeout(r, 0));

/**
 * The solution to send in the X-Altcha header, or null if none was found.
 * Gives up after `timeoutMs`: a challenge that cannot be solved (a server
 * sending a broken one) must not keep the login spinning forever.
 */
export async function solveChallenge(c: Challenge, timeoutMs = 10_000): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  for (let n = 0; n <= c.maxnumber; n++) {
    if ((await sha256Hex(`${c.salt}${n}`)) === c.challenge) {
      const payload = { algorithm: c.algorithm, challenge: c.challenge, number: n, salt: c.salt, signature: c.signature };
      return btoa(JSON.stringify(payload));
    }
    // Let the screen repaint (the «Entrando…» button) now and then, and stop
    // on a challenge that is taking longer than any real one.
    if (n % 2000 === 1999) {
      if (Date.now() > deadline) return null;
      await yieldToUi();
    }
  }
  return null;
}
