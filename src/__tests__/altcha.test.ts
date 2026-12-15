import { createHash } from 'node:crypto';
import { isChallenge, solveChallenge, type Challenge } from '../lib/altcha';
import { loginErrorMessage } from '../api/auth';

const sha = (t: string) => createHash('sha256').update(t).digest('hex');

function challengeFor(number: number, maxnumber = 500): Challenge {
  const salt = 'abc?expires=9999999999';
  return { algorithm: 'SHA-256', challenge: sha(`${salt}${number}`), maxnumber, salt, signature: 'sig' };
}

describe('login challenge', () => {
  it('finds the number and encodes the solution as the server expects', async () => {
    const solution = await solveChallenge(challengeFor(321));
    expect(JSON.parse(atob(solution!))).toEqual({
      algorithm: 'SHA-256',
      challenge: sha('abc?expires=9999999999321'),
      number: 321,
      salt: 'abc?expires=9999999999',
      signature: 'sig',
    });
  });

  it('gives up when the number is out of range', async () => {
    expect(await solveChallenge(challengeFor(400, 100))).toBeNull();
  });

  it('gives up on a challenge that takes too long, instead of hashing for ever', async () => {
    // Unsolvable (the number is out of range) over a huge range: the deadline
    // stops the search instead of walking every number.
    expect(await solveChallenge(challengeFor(9999, 1_000_000), 0)).toBeNull();
  });

  it('only accepts well-formed SHA-256 challenges', () => {
    expect(isChallenge(challengeFor(1))).toBe(true);
    expect(isChallenge({})).toBe(false);
    expect(isChallenge({ ...challengeFor(1), algorithm: 'SHA-1' })).toBe(false);
    expect(isChallenge({ ...challengeFor(1), maxnumber: 1e9 })).toBe(false);
  });

  it('explains a failed check', () => {
    const body = { errors: [{ code: 'login_challenge_failed' }] };
    expect(loginErrorMessage(400, body)).toMatch(/comprobación de seguridad/);
  });
});
