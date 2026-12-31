import React, { useState } from 'react';
import { Bell, Download, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-2 px-3 py-1.5 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] hover:text-[#8B1E24] transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 px-3 py-1.5 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Install iOS App
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm bg-white border border-[#E5E0D8] p-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display text-xl font-semibold text-[#1C1917]">
                  Install SARI-KA on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install guide"
                  className="p-1 text-[#57534E] hover:text-[#1C1917]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#57534E] leading-relaxed">
                1. Tap the <strong>Share</strong> icon in your Safari toolbar.
                <br />
                2. Scroll down and select <strong>Add to Home Screen</strong> for offline catalog browsing and quick order tracking.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full py-2.5 bg-[#8B1E24] text-white text-sm font-medium"
              >
                Done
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
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 bg-[#1C1917] text-[#FAF8F5] px-4 py-2 text-xs font-medium border border-[#B4843E]">
      <WifiOff className="w-3.5 h-3.5 text-[#E2B96F]" />
      <span>Offline Mode — Cached saree catalog & bag active</span>
    </div>
  );
};

export const PushNotificationToggle: React.FC<{
  onNotify?: (msg: string) => void;
}> = ({ onNotify }) => {
  const [permission, setPermission] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const requestPush = async () => {
    if (typeof Notification === 'undefined') {
      onNotify?.('Browser push notifications are not supported on this device.');
      return;
    }
    const res = await Notification.requestPermission();
    setPermission(res);
    if (res === 'granted') {
      new Notification('SARI-KA Satna Alerts Enabled', {
        body: 'You will receive live order dispatch updates and festive handloom drops.',
        icon: '/pwa-192x192.png',
      });
      onNotify?.('Push notifications enabled for order and delivery alerts.');
    }
  };

  if (permission === 'unsupported') return null;

  return (
    <button
      type="button"
      onClick={() => void requestPush()}
      className="inline-flex items-center gap-2 px-3 py-1.5 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] transition-colors whitespace-nowrap shrink-0"
    >
      <Bell className="w-3.5 h-3.5 text-[#8B1E24]" />
      {permission === 'granted' ? 'Alerts Active' : 'Enable Push Alerts'}
    </button>
  );
};
