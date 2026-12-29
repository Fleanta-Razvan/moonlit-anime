import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __moonlitWaitingSw?: ServiceWorker | null;
  }
}

const INSTALL_DISMISS_KEY = 'moonlit_pwa_install_dismissed_v1';

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mq = window.matchMedia?.('(display-mode: standalone)').matches;
  const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return Boolean(mq || iosStandalone);
}

function detectIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari;
}

export function usePwa({ onBackgroundSync }: { onBackgroundSync?: () => void } = {}) {
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);
  const [isIosSafari] = useState<boolean>(detectIosSafari);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(INSTALL_DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(() =>
    typeof window !== 'undefined' ? window.__moonlitWaitingSw || null : null
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayChange = () => setIsStandalone(detectStandalone());
    mq?.addEventListener?.('change', onDisplayChange);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };
    const onSwWaiting = (e: Event) => {
      const detail = (e as CustomEvent<{ worker?: ServiceWorker | null }>).detail;
      if (detail?.worker) setWaitingWorker(detail.worker);
    };
    const onSwMessage = (e: MessageEvent) => {
      if (e.data?.type === 'SYNC_OFFLINE_QUEUE') {
        onBackgroundSync?.();
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('moonlit:sw-waiting', onSwWaiting as EventListener);
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    return () => {
      mq?.removeEventListener?.('change', onDisplayChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('moonlit:sw-waiting', onSwWaiting as EventListener);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, [onBackgroundSync]);

  const applyUpdate = useCallback(() => {
    const worker = waitingWorker || window.__moonlitWaitingSw;
    if (!worker) {
      window.location.reload();
      return;
    }
    let reloaded = false;
    const onControllerChange = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange, { once: true });
    worker.postMessage({ type: 'SKIP_WAITING' });
  }, [waitingWorker]);

  const triggerInstall = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    if (choice.outcome === 'accepted') {
      setIsStandalone(true);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const dismissInstallBanner = useCallback(() => {
    setInstallDismissed(true);
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, '1');
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const requestBackgroundSync = useCallback(async () => {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const syncReg = reg as ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } };
      if (syncReg.sync) {
        await syncReg.sync.register('moonlit-offline-sync');
      }
    } catch {
      // Background Sync API is optional across browsers
    }
  }, []);

  return {
    isStandalone,
    isIosSafari,
    canInstall: Boolean(deferredPrompt) && !isStandalone,
    showInstallPrompt: !isStandalone && !installDismissed && (Boolean(deferredPrompt) || isIosSafari),
    updateAvailable: Boolean(waitingWorker),
    applyUpdate,
    triggerInstall,
    dismissInstallBanner,
    requestBackgroundSync,
  };
}
