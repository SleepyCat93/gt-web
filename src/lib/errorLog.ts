/**
 * The last few errors of the app, kept on the device only, so a problem
 * report can say what went wrong. Never the data on screen: just the error
 * message, the page and when.
 */
const KEY = 'gt:errors';
const MAX = 10;

export interface LoggedError {
  at: string;
  page: string;
  message: string;
}

export function recentErrors(): LoggedError[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    // Corrupted or foreign content: an error list that is not a list must not
    // break the handler that records errors.
    return Array.isArray(v) ? (v as LoggedError[]) : [];
  } catch {
    return [];
  }
}

export function logError(error: unknown, page = window.location.pathname): void {
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 200);
  const list = [...recentErrors(), { at: new Date().toISOString(), page, message }].slice(-MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full or unavailable: nothing to keep.
  }
}

/** Keep the errors nobody caught. */
export function listenErrors(): void {
  window.addEventListener('error', (e) => logError(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logError(e.reason));
}

/** The text of a problem report: what happened is left for the user to write. */
export function reportBody(version: string, errors: LoggedError[] = recentErrors()): string {
  const lines = [
    'Qué ha pasado (y qué esperabas):',
    '',
    '',
    '— Datos técnicos (no incluyen tus datos de salud) —',
    `Versión: ${version}`,
    `Dispositivo: ${navigator.userAgent}`,
    `Página: ${window.location.pathname}`,
    'Últimos errores:',
    ...(errors.length ? errors.map((e) => `${e.at} ${e.page}: ${e.message}`) : ['ninguno']),
  ];
  return lines.join('\n');
}
