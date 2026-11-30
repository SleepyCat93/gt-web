/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Server address for the Android app; empty for the web (same origin). */
  readonly VITE_SERVER_URL?: string;
}
