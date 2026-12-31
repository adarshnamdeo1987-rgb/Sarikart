import React, { useState } from 'react';
import { Bell, CheckCircle2, MessageCircle, X } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { StoreNotification } from '../types';

interface CustomerAlertsModalProps {
  open: boolean;
  onClose: () => void;
  notifications: StoreNotification[];
  storeName: string;
}

function normalizeIndianWaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return '';
}

export const CustomerAlertsModal: React.FC<CustomerAlertsModalProps> = ({
  open,
  onClose,
  notifications,
  storeName,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [pushPermission, setPushPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'default'
  );

  if (!open) return null;

  const handleEnableBrowserPush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setStatusMsg('Browser notifications are not supported on this device.');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPushPermission(result);
      if (result === 'granted') {
        setStatusMsg('Push notifications enabled for new arrivals & live sales!');
      } else {
        setStatusMsg('Notifications blocked in browser settings.');
      }
    } catch {
      setStatusMsg('Could not enable notifications right now.');
    }
  };

  const handleSubscribeWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    const formatted = normalizeIndianWaPhone(phone);
    if (!formatted) {
      setStatusMsg('Please enter a valid 10-digit WhatsApp mobile number.');
      return;
    }
    if (!consent) {
      setStatusMsg('Please tick consent to receive twice-weekly WhatsApp updates.');
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, 'whatsappSubscribers', `wa_${formatted}`), {
        phone: formatted,
        name: name.trim().slice(0, 80) || 'Customer',
        optedIn: true,
        source: 'storefront',
        createdAt: serverTimestamp(),
      });
      setName('');
      setPhone('');
      setStatusMsg(`Subscribed! You will receive twice-weekly updates from ${storeName} on WhatsApp.`);
    } catch {
      setStatusMsg('Could not save your subscription right now. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Store notifications and WhatsApp alerts"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#E5E0D8] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#1C1917] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#8B1E24]" />
              Alerts &amp; WhatsApp Updates
            </h2>
            <p className="text-[11px] text-[#78716C]">
              New arrivals &amp; twice-weekly handloom picks from {storeName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[#FAF8F5]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {statusMsg && (
            <div className="p-3 rounded-xl bg-[#F0FDF4] border border-[#86EFAC] text-xs font-medium text-[#166534] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{statusMsg}</span>
            </div>
          )}

          {/* Browser Push Opt-In */}
          <div className="p-3.5 rounded-xl bg-[#FAF5FC] border border-[#D8B4FE] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1C1917]">Instant Push Notifications</p>
              <p className="text-[11px] text-[#57534E]">
                {pushPermission === 'granted'
                  ? 'Active on this device'
                  : 'Get alerted the moment new sarees or kurtis are added'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleEnableBrowserPush()}
              disabled={pushPermission === 'granted'}
              className="shrink-0 px-3 py-1.5 rounded-full bg-[#7E22CE] text-white text-[11px] font-semibold disabled:bg-[#166534]"
            >
              {pushPermission === 'granted' ? 'Enabled ✓' : 'Enable'}
            </button>
          </div>

          {/* WhatsApp Twice-Weekly Opt-In */}
          <form
            onSubmit={(e) => void handleSubscribeWhatsApp(e)}
            className="p-3.5 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] space-y-2.5"
          >
            <p className="text-xs font-bold text-[#166534] flex items-center gap-1.5">
              <MessageCircle className="w-4 h-4" />
              Twice-Weekly WhatsApp Updates
            </p>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your Name (optional)"
              maxLength={80}
              className="w-full px-3 py-2 rounded-lg bg-white border border-[#BBF7D0] text-xs focus:outline-none focus:border-[#166534]"
            />
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit WhatsApp Mobile Number"
              className="w-full px-3 py-2 rounded-lg bg-white border border-[#BBF7D0] text-xs font-mono focus:outline-none focus:border-[#166534]"
            />
            <label className="flex items-start gap-2 text-[11px] text-[#14532D] cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 accent-[#166534]"
              />
              <span>Send me new arrivals &amp; featured collections on WhatsApp twice a week.</span>
            </label>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2 rounded-lg bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] disabled:opacity-50"
            >
              {saving ? 'Subscribing...' : 'Subscribe on WhatsApp'}
            </button>
          </form>

          {/* Latest Alerts Feed */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold text-[#78716C] uppercase tracking-wider">
              Latest Store Updates
            </p>
            {notifications.length === 0 ? (
              <p className="text-xs text-[#78716C] py-2">
                No updates yet — check back soon for new arrivals!
              </p>
            ) : (
              notifications.slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className="p-2.5 rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] flex items-start gap-2.5"
                >
                  {n.imageUrl ? (
                    <img
                      src={n.imageUrl}
                      alt={n.title}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover border border-[#E5E0D8] shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-white border border-[#E5E0D8] flex items-center justify-center shrink-0">
                      <Bell className="w-4 h-4 text-[#8B1E24]" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1C1917] leading-snug">{n.title}</p>
                    <p className="text-[11px] text-[#57534E] leading-snug mt-0.5">{n.message}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
