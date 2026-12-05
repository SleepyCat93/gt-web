/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Server address for the Android app; empty for the web (same origin). */
  readonly VITE_SERVER_URL?: string;
  /** App key for the public gateway (X-GT-App); only for the APK build. */
  readonly VITE_APP_KEY?: string;
}

/** Commit and date of the build (vite.config.ts). */
declare const __APP_VERSION__: string;

/** Full commit of the build, '' when unknown (vite.config.ts). */
declare const __APP_COMMIT__: string;
