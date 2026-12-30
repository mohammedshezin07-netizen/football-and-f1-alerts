import { useState, useEffect, useCallback } from 'react';

export const APP_VERSION = '2.0.0';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [otaCheckStatus, setOtaCheckStatus] = useState<'IDLE' | 'CHECKING' | 'UP_TO_DATE' | 'UPDATED'>('IDLE');
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [waitingRegistration, setWaitingRegistration] = useState<ServiceWorkerRegistration | null>(null);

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
    try {
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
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
    applyUpdateNow,
    checkForOTAUpdateNow,
  };
}
