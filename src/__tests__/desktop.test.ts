import { afterEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_QUERY, isDesktop } from '../lib/desktop';

describe('isDesktop', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is false where the browser cannot tell (jsdom, old WebViews)', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(isDesktop()).toBe(false);
  });

  it('follows the desktop media query', () => {
    const asked: string[] = [];
    vi.stubGlobal('matchMedia', (q: string) => {
      asked.push(q);
      return { matches: true } as MediaQueryList;
    });
    expect(isDesktop()).toBe(true);
    expect(asked).toEqual([DESKTOP_QUERY]);
  });
});
