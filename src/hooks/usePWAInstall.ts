import { useState, useEffect, useCallback, useRef } from 'react';
import packageJson from '../../package.json';

export const APP_VERSION = packageJson.version;

export type ManualUpdateCheckState =
  | 'IDLE'
  | 'CHECKING'
  | 'APPLYING'
  | 'UP_TO_DATE'
  | 'OFFLINE'
  | 'NO_SW';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

async function clearAllOutdatedCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  const keys = await caches.keys();
  await Promise.all(keys.map((k) => caches.delete(k)));
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [otaCheckStatus, setOtaCheckStatus] = useState<'IDLE' | 'CHECKING' | 'UP_TO_DATE' | 'UPDATED'>('IDLE');
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [waitingRegistration, setWaitingRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [manualUpdateState, setManualUpdateState] = useState<ManualUpdateCheckState>('IDLE');
  const resetTimerRef = useRef<number | null>(null);

  const scheduleResetToIdle = useCallback((delayMs = 3000) => {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      setManualUpdateState('IDLE');
      resetTimerRef.current = null;
    }, delayMs);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const ua = window.navigator.userAgent.toLowerCase();
    const ios = /iphone|ipad|ipod/.test(ua);
    setIsIOS(ios);

    if (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    ) {
      setIsInstalled(true);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const handleUpdateReady = (e: Event) => {
      const custom = e as CustomEvent<{ registration?: ServiceWorkerRegistration }>;
      if (custom.detail?.registration) {
        setWaitingRegistration(custom.detail.registration);
      }
      setUpdateAvailable(true);
      setOtaCheckStatus('UPDATED');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('apex-sw-update-ready', handleUpdateReady);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('apex-sw-update-ready', handleUpdateReady);
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'ACCEPTED' | 'DISMISSED' | 'MANUAL_GUIDE'> => {
    if (!deferredPrompt) return 'MANUAL_GUIDE';
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
      setIsInstalled(true);
      return 'ACCEPTED';
    }
    return 'DISMISSED';
  }, [deferredPrompt]);

  const applyUpdateNow = useCallback(async () => {
    setOtaCheckStatus('CHECKING');
    setManualUpdateState('APPLYING');
    try {
      await clearAllOutdatedCaches();
      if (waitingRegistration?.waiting) {
        waitingRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
        return;
      }
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          return;
        }
        await reg?.update();
      }
    } catch {
      // Fallback straight to reload
    }
    window.location.reload();
  }, [waitingRegistration]);

  const reloadWithCacheBust = useCallback(async () => {
    try {
      await clearAllOutdatedCaches();
    } catch {
      // Ignore cache clear failure
    }
    const url = new URL(window.location.href);
    url.searchParams.set('v', `${APP_VERSION}-${Date.now()}`);
    window.location.replace(url.toString());
  }, []);

  const checkForAppUpdateManually = useCallback(async () => {
    if (manualUpdateState === 'CHECKING' || manualUpdateState === 'APPLYING') return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setManualUpdateState('OFFLINE');
      scheduleResetToIdle(3000);
      return;
    }

    setManualUpdateState('CHECKING');

    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      setManualUpdateState('NO_SW');
      return;
    }

    try {
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        setManualUpdateState('NO_SW');
        return;
      }

      await registration.update();

      const activateWorker = async (worker: ServiceWorker) => {
        setWaitingRegistration(registration);
        setUpdateAvailable(true);
        setManualUpdateState('APPLYING');
        try {
          await clearAllOutdatedCaches();
        } catch {
          // Proceed to activate waiting worker even if cache clear throws
        }
        worker.postMessage({ type: 'SKIP_WAITING' });
        // Safety fallback reload in case controllerchange doesn't fire (e.g., restricted webview)
        window.setTimeout(() => {
          window.location.reload();
        }, 2500);
      };

      if (registration.waiting) {
        await activateWorker(registration.waiting);
        return;
      }

      if (registration.installing) {
        const installing = registration.installing;
        setManualUpdateState('APPLYING');
        await new Promise<void>((resolve) => {
          const onStateChange = () => {
            if (installing.state === 'installed' || installing.state === 'redundant') {
              installing.removeEventListener('statechange', onStateChange);
              resolve();
            }
          };
          installing.addEventListener('statechange', onStateChange);
          window.setTimeout(() => {
            installing.removeEventListener('statechange', onStateChange);
            resolve();
          }, 8000);
        });

        if (registration.waiting) {
          await activateWorker(registration.waiting);
          return;
        }
        if (installing.state === 'installed') {
          await activateWorker(installing);
          return;
        }
      }

      setManualUpdateState('UP_TO_DATE');
      scheduleResetToIdle(3000);
    } catch {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setManualUpdateState('OFFLINE');
      } else {
        setManualUpdateState('NO_SW');
      }
      scheduleResetToIdle(3000);
    }
  }, [manualUpdateState, scheduleResetToIdle]);

  const checkForOTAUpdateNow = useCallback(async (onSyncSportsData?: () => void) => {
    setOtaCheckStatus('CHECKING');
    onSyncSportsData?.();

    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting) {
            setWaitingRegistration(reg);
            setUpdateAvailable(true);
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            setOtaCheckStatus('UPDATED');
            return;
          }
        }
      } catch {
        // Ignore in preview iframe
      }
    }

    setTimeout(() => {
      setOtaCheckStatus('UP_TO_DATE');
    }, 600);
  }, []);

  return {
    appVersion: APP_VERSION,
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    promptInstall,
    otaCheckStatus,
    updateAvailable,
    manualUpdateState,
    applyUpdateNow,
    reloadWithCacheBust,
    checkForAppUpdateManually,
    checkForOTAUpdateNow,
  };
}
