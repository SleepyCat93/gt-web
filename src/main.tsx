import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { retryUnlessOffline } from './api/net';
import './styles.css';
import { listenBackButton } from './lib/backButton';
import { listenErrors, logError } from './lib/errorLog';
import { registerServiceWorker } from './lib/pwa';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: retryUnlessOffline, staleTime: 30_000 } },
  // Failed loads and saves go to the device's error list for problem reports.
  queryCache: new QueryCache({ onError: (e) => logError(e) }),
  mutationCache: new MutationCache({ onError: (e) => logError(e) }),
});

listenBackButton();
listenErrors();
registerServiceWorker();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
