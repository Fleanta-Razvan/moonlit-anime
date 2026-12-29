import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MotionProvider } from './motion/primitives';
import './index.css';

declare global {
  interface Window {
    __moonlitWaitingSw?: ServiceWorker | null;
  }
}

// Recover seamlessly when an installed PWA requests a stale lazy chunk after a deployment
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const key = 'moonlit_chunk_reload_at';
  const last = Number(sessionStorage.getItem(key) || '0');
  if (Date.now() - last > 15_000) {
    sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
  }
});

function announceWaitingWorker(worker: ServiceWorker | null) {
  if (!worker) return;
  window.__moonlitWaitingSw = worker;
  window.dispatchEvent(new CustomEvent('moonlit:sw-waiting', { detail: { worker } }));
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          announceWaitingWorker(reg.waiting);
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              announceWaitingWorker(installing);
            }
          });
        });

        // Proactively check for fresh shell updates whenever the installed PWA returns to foreground
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <MotionProvider>
        <App />
      </MotionProvider>
    </ErrorBoundary>
  </React.StrictMode>
);
