import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App, { prefetchPages } from './App';
import { retryUnlessOffline } from './api/net';
import { loadSession } from './api/auth';
import { startOutboxSync } from './api/client';
import './styles.css';
import { listenBackButton } from './lib/backButton';
import { listenErrors, logError } from './lib/errorLog';
import { listenInstallPrompt, registerServiceWorker } from './lib/pwa';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: retryUnlessOffline, staleTime: 30_000 } },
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
  // Sets and meals saved without a connection go out when it comes back.
  startOutboxSync(() => void queryClient.invalidateQueries());
  // Once the first screen is up, fetch the other pages while idle.
  const later = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 2000));
  later(() => prefetchPages());
});
