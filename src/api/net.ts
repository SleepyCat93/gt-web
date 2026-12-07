/** The server did not answer: no network, an unreachable address or a timeout. */
export class OfflineError extends Error {
  constructor() {
    super('Sin conexión con el servidor');
    this.name = 'OfflineError';
  }
}

/** How long to wait for the server's answer before giving up. */
export const TIMEOUT_MS = 15_000;
/** Uploads (photos, files) get longer: the body itself can take a while on mobile data. */
export const UPLOAD_TIMEOUT_MS = 60_000;
/** A video of up to 100 MB on a slow uplink: up to ten minutes. */
export const VIDEO_UPLOAD_TIMEOUT_MS = 600_000;

/**
 * fetch that gives up when the server has not answered within `ms`, and turns
 * every network failure into an OfflineError. Without it, a phone that cannot
 * reach the server waits forever on «Cargando…». The clock stops once the
 * answer's headers arrive, so a slow download is not cut short.
 */
export async function netFetch(url: string, init: RequestInit = {}, ms = TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch {
    // TypeError «Failed to fetch» or the AbortError of the timeout.
    throw new OfflineError();
  } finally {
    clearTimeout(timer);
  }
}

/** React Query retry policy: once for server errors, never when offline (it would only double the wait). */
export function retryUnlessOffline(failures: number, error: unknown): boolean {
  return !(error instanceof OfflineError) && failures < 1;
}
