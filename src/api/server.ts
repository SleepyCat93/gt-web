/**
 * Where the wger server is. The web is served by the same nginx as wger, so
 * it uses relative paths. The Android app (Capacitor) runs on its own origin
 * and is built with VITE_SERVER_URL, e.g. https://luigi.example.ts.net.
 */
const BASE = (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/+$/, '');

export function serverUrl(path: string): string {
  return BASE + path;
}

/**
 * The header that tells the public gateway this request comes from our app
 * (VITE_APP_KEY, set only when building the APK). It is not a secret against
 * someone who unpacks the APK; it keeps bots and plain browsers off the
 * public address, where the login and the API still need the user's token.
 */
export function appHeaders(): Record<string, string> {
  const key = import.meta.env.VITE_APP_KEY;
  return key ? { 'X-GT-App': key } : {};
}

/** The server's own path for a URL it returned (pagination `next` links). */
export function serverPath(url: string): string {
  try {
    const u = new URL(url, BASE || window.location.origin);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}
