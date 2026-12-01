import { vi } from 'vitest';

type Handler = (url: URL, init: RequestInit) => { status?: number; body?: unknown } | undefined;

/** Stub global fetch with a tiny in-memory wger. Returns the calls made. */
export function fakeFetch(handler: Handler) {
  const calls: { method: string; url: string; body?: unknown; auth?: string; actAs?: string }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = new URL(input, 'http://gt.test');
      const method = init.method ?? 'GET';
      const headers = (init.headers ?? {}) as Record<string, string>;
      calls.push({
        method,
        url: url.pathname + url.search,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
        auth: headers.Authorization,
        actAs: headers['X-Act-As-User'],
      });
      const res = handler(url, init) ?? { status: 404, body: { detail: 'not found' } };
      const status = res.status ?? 200;
      return new Response(status === 204 ? null : JSON.stringify(res.body ?? {}), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return calls;
}

export const page = <T>(results: T[]) => ({ count: results.length, next: null, results });
