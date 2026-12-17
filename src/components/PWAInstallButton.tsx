import React, {useEffect, useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {Download} from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      Capacitor.isNativePlatform() ||
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as {standalone?: boolean}).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const {outcome} = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {isInstallable: !!deferredPrompt, isInstalled, isIOS, install};
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="Install App"
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 sm:px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] transition-colors whitespace-nowrap shrink-0 min-h-[40px] sm:min-h-[38px]"
      >
        <Download className="w-3.5 h-3.5 text-[var(--cc-cyan)]" />
        <span className="hidden sm:inline">Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install App"
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 sm:px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] transition-colors whitespace-nowrap shrink-0 min-h-[40px] sm:min-h-[38px]"
        >
          <Download className="w-3.5 h-3.5 text-[var(--cc-cyan)]" />
          <span className="hidden min-[380px]:inline">Install</span>
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[var(--cc-surface)] p-6 shadow-2xl border border-[var(--cc-border)]">
              <h3 className="text-base font-bold text-[var(--cc-text)]">
                Install CC BMS PRO
              </h3>
              <p className="mt-2 text-sm text-[var(--cc-text-2)] leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-xl cc-grad-blue py-2.5 text-sm font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div className="no-print fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-4 left-3 right-3 sm:right-auto sm:left-4 z-50 rounded-xl border border-[var(--cc-warning)]/40 bg-[#182338] px-3.5 py-2 text-xs font-semibold text-[#FFB547] shadow-xl">
      Offline Mode — Reconnect before saving changes to server.
    </div>
  );
};
