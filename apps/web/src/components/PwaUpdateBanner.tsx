import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { warmCoreBanterVoices } from '../audio/voiceCacheWarmer';

const OFFLINE_READY_DISMISS_MS = 5000;

export function PwaUpdateBanner() {
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(
        () => {
          void warmCoreBanterVoices();
        },
        { timeout: 5000 },
      );
      return () => {
        win.cancelIdleCallback?.(idleId);
      };
    }
    const timer = window.setTimeout(() => {
      void warmCoreBanterVoices();
    }, 2500);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!offlineReady || needRefresh) {
      return;
    }
    const timer = window.setTimeout(() => {
      setOfflineReady(false);
    }, OFFLINE_READY_DISMISS_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [offlineReady, needRefresh, setOfflineReady]);

  if (!needRefresh && !offlineReady) {
    return null;
  }

  return (
    <aside className="hs-pwa-banner" role="status" aria-live="polite">
      {needRefresh ? (
        <>
          <p className="hs-pwa-banner-text">
            A new version of Hearthside is ready. Update when you are between moves.
          </p>
          <div className="hs-btn-group">
            <button
              type="button"
              className="hs-btn hs-btn-primary"
              onClick={() => void updateServiceWorker(true)}
            >
              Reload to update
            </button>
            <button
              type="button"
              className="hs-btn hs-btn-secondary"
              onClick={() => setNeedRefresh(false)}
            >
              Later
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="hs-pwa-banner-text">Ready for offline play.</p>
          <button
            type="button"
            className="hs-btn hs-btn-secondary"
            onClick={() => setOfflineReady(false)}
          >
            Dismiss
          </button>
        </>
      )}
    </aside>
  );
}
