/// <reference types="vitest" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';

/** Commit and date of the build, shown in problem reports. */
function buildVersion(): string {
  const day = new Date().toISOString().slice(0, 10);
  try {
    return `${execSync('git rev-parse --short HEAD').toString().trim()} (${day})`;
  } catch {
    return day;
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.WGER_URL || 'http://127.0.0.1:3204';
  return {
    plugins: [react()],
    define: { __APP_VERSION__: JSON.stringify(buildVersion()) },
    server: {
      // Same origin as wger in production (behind one nginx); in dev, proxy the API.
      proxy: {
        '/api': { target, changeOrigin: true },
        '/allauth': { target, changeOrigin: true },
        '/media': { target, changeOrigin: true },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test-setup.ts'],
    },
  };
});
