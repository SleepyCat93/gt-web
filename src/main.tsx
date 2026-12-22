import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App, { prefetchPages } from './App';
import { retryUnlessOffline } from './api/net';
import { loadSession } from './api/auth';
import { onLateAnswer, startOutboxSync } from './api/client';
import { startOfflinePack } from './api/offlinePack';
import './styles.css';
import { listenBackButton } from './lib/backButton';
import { listenErrors, logError } from './lib/errorLog';
import { listenInstallPrompt, registerServiceWorker } from './lib/pwa';

const queryClient = new QueryClient({
  defaultOptions: {
    // 'always': by default, React Query holds every load and save while the
    // phone says it has no network. Here they must run: src/api answers from
    // what is kept on the device and queues what is saved.
    queries: { retry: retryUnlessOffline, staleTime: 30_000, networkMode: 'always', refetchOnReconnect: true },
    mutations: { networkMode: 'always' },
  },
  // Failed loads and saves go to the device's error list for problem reports.
  queryCache: new QueryCache({ onError: (e) => logError(e) }),
  mutationCache: new MutationCache({ onError: (e) => logError(e) }),
});

listenBackButton();
listenErrors();
registerServiceWorker();
listenInstallPrompt();

// The app reads the session token from the Android Keystore before the first
// screen, so it knows whether to show the login.
void loadSession().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </React.StrictMode>,
  );
  // What the kept copies showed is replaced when the server's answers arrive:
  // together, as a weak signal brings them one by one.
  let refresh: number | undefined;
  const refreshSoon = () => {
    refresh ??= window.setTimeout(() => {
      refresh = undefined;
      void queryClient.invalidateQueries();
    }, 700);
  };
  onLateAnswer(refreshSoon);
  // Sets and meals saved without a connection go out when it comes back.
  startOutboxSync(refreshSoon);
  // Everything a workout and the diet need, downloaded before it is needed.
  startOfflinePack();
  // Once the first screen is up, fetch the other pages while idle.
  const later = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 2000));
  later(() => prefetchPages());
});
