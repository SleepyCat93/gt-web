/** Width from which the web shows its desktop layout (fixed side menu, two columns). Keep in step with styles.css. */
export const DESKTOP_QUERY = '(min-width: 1024px)';

/** True on a wide screen; read once when a page opens (jsdom and old browsers: false). */
export function isDesktop(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches;
}
