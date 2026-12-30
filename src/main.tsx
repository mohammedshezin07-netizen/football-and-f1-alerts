import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const SW_UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000; // Check every 15 minutes

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let refreshing = false;

  const notifyUpdateReady = (registration: ServiceWorkerRegistration) => {
    window.dispatchEvent(
      new CustomEvent('apex-sw-update-ready', { detail: { registration } })
    );
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        // Check immediately on app launch
        registration.update().catch(() => {});

        // If a worker is already waiting when the app opens, prompt immediately
        if (registration.waiting && navigator.serviceWorker.controller) {
          notifyUpdateReady(registration);
        }

        // Watch for newly installed workers
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              notifyUpdateReady(registration);
            }
          });
        });

        // Re-check whenever the user brings the installed PWA back to the foreground
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            registration.update().catch(() => {});
          }
        });

        // Periodic background check for long-running sessions
        window.setInterval(() => {
          registration.update().catch(() => {});
        }, SW_UPDATE_CHECK_INTERVAL_MS);
      })
      .catch(() => {
        // Ignore service worker registration errors in restricted preview frames
      });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
