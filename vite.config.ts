/// <reference types="vitest" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { loaderSvg } from './src/brand/logo';

/**
 * The commit being built: GIT_COMMIT (the Docker build has no .git, so it gets
 * it as a build argument) or git itself; '' when neither is there.
 */
function buildCommit(): string {
  const fromEnv = (process.env.GIT_COMMIT ?? '').trim();
  if (/^[0-9a-f]{7,40}$/.test(fromEnv)) return fromEnv;
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

/** Commit and date of the build, shown in problem reports. */
function buildVersion(commit: string): string {
  const day = new Date().toISOString().slice(0, 10);
  return commit ? `${commit.slice(0, 7)} (${day})` : day;
}

/**
 * index.html's two additions: the loading cat, on screen before any code
 * arrives, and the list of the build's files, so the service worker
 * (public/sw.js) can keep them all and every screen opens without a
 * connection. Only pdf.js, heavy and used by trainers importing a diet with a
 * connection anyway, is left to be kept when first used.
 */
function appPage(): Plugin {
  return {
    name: 'app-page',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const page = html.replace('<!-- loading -->', `<div class="loading" aria-busy="true"><span>${loaderSvg()}</span><p>Cargando…</p></div>`);
        const files = Object.keys(bundle ?? {}).filter((f) => /^assets\/.+\.(js|css|woff2?)$/.test(f) && !/^assets\/pdf/.test(f));
        if (!files.length) return page;
        return { html: page, tags: [{ tag: 'meta', attrs: { name: 'app-files', content: files.map((f) => `/${f}`).join(' ') }, injectTo: 'head' }] };
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const commit = buildCommit();
  const target = env.WGER_URL || 'http://127.0.0.1:3204';
  return {
    plugins: [react(), appPage()],
    build: {
      rollupOptions: {
        output: {
          // Stable vendor chunks: they change rarely, so a page update does
          // not force the browser to re-download React and the query lib.
          manualChunks: (id: string) => {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/react-router-dom/')) return 'react';
            if (id.includes('/@tanstack/react-query/')) return 'query';
            return undefined;
          },
        },
      },
    },
    define: {
      __APP_VERSION__: JSON.stringify(buildVersion(commit)),
      // The exact source of this build, for the AGPL link in «Acerca de».
      __APP_COMMIT__: JSON.stringify(commit),
    },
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
      // e2e/ runs in a real browser with Playwright (npm run e2e)
      include: ['src/**/*.test.{ts,tsx}'],
    },
  };
});
