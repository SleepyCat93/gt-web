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
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, ms);
  // The caller's signal ends the request too, but its abort is the caller's
  // choice (cancelling a passkey), not a lost connection: it passes through.
  const outer = init.signal;
  const onOuter = () => ctrl.abort();
  if (outer?.aborted) ctrl.abort();
  else outer?.addEventListener('abort', onOuter);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    // TypeError «Failed to fetch» or the timeout's AbortError: the connection
    // was lost. The caller's own abort (cancelling a passkey) is their choice
    // and passes through unchanged.
    if (outer?.aborted && !timedOut) throw e;
    throw new OfflineError();
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuter);
  }
}

/** How long an answer's body may take once its headers are here. */
const BODY_TIMEOUT_MS = 30_000;

/**
 * An answer's JSON. A weak signal can bring the headers and then nothing: the
 * wait ends here too, or whoever shares the request would wait for ever.
 */
export async function jsonOf(res: Response): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      res.json().catch((e: unknown) => {
        // Not JSON is an answer; a body cut half way is a lost connection.
        throw e instanceof SyntaxError ? e : new OfflineError();
      }),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new OfflineError()), BODY_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** React Query retry policy: once for server errors, never when offline (it would only double the wait). */
export function retryUnlessOffline(failures: number, error: unknown): boolean {
  return !(error instanceof OfflineError) && failures < 1;
}
