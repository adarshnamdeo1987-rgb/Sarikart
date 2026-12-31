import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Send,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, isFirestoreOfflineError, OperationType } from '../lib/firebase';
import type {
  Product,
  StoreNotification,
  StoreSettings,
  WhatsAppAutomationConfig,
  WhatsAppSubscriber,
} from '../types';

interface NotificationsAndWhatsappPanelProps {
  user: User;
  storeSettings: StoreSettings;
  products: Product[];
  isFullAdmin: boolean;
  onNotify: (msg: string) => void;
}

const WEEK_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function formatWaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return '';
}

export const NotificationsAndWhatsappPanel: React.FC<NotificationsAndWhatsappPanelProps> = ({
  user,
  storeSettings,
  products,
  isFullAdmin,
  onNotify,
}) => {
  const [notifications, setNotifications] = useState<StoreNotification[]>([]);
  const [subscribers, setSubscribers] = useState<WhatsAppSubscriber[]>([]);
  const [apiConfigured, setApiConfigured] = useState<boolean | null>(null);

  // Schedule state (from storeSettings.whatsappAutomation)
  const existingAuto = storeSettings.whatsappAutomation;
  const [enabled, setEnabled] = useState(existingAuto?.enabled ?? true);
  const [day1, setDay1] = useState(existingAuto?.day1 || 'Wednesday');
  const [day2, setDay2] = useState(existingAuto?.day2 || 'Saturday');
  const [timeIst, setTimeIst] = useState(existingAuto?.timeIst || '10:30');
  const [includeNewProducts, setIncludeNewProducts] = useState(
    existingAuto?.includeNewProducts ?? true
  );
  const [includeExistingHighlights, setIncludeExistingHighlights] = useState(
    existingAuto?.includeExistingHighlights ?? true
  );
  const [templateNote, setTemplateNote] = useState(
    existingAuto?.templateNote || 'Visit our Jaystambh Chowk, Satna boutique or order online with UPI QR & Free Insured Delivery.'
  );
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Custom Push Alert form
  const [pushType, setPushType] = useState<StoreNotification['type']>('WEEKLY_HIGHLIGHT');
  const [pushTitle, setPushTitle] = useState('This Week’s Handloom Highlights');
  const [pushMessage, setPushMessage] = useState(
    'Explore fresh Banarasi, Chanderi, Kurti & Plazo arrivals at SARI-KA Satna!'
  );
  const [sendingPush, setSendingPush] = useState(false);

  // Manual Subscriber Add
  const [subName, setSubName] = useState('');
  const [subPhone, setSubPhone] = useState('');
  const [dispatchingWa, setDispatchingWa] = useState(false);

  useEffect(() => {
    const q = query(
      collection(db, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(15)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setNotifications(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StoreNotification, 'id'>) }))
        );
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, 'notifications');
        }
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    if (!isFullAdmin) return;
    const q = query(
      collection(db, 'whatsappSubscribers'),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSubscribers(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WhatsAppSubscriber, 'id'>) }))
        );
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, 'whatsappSubscribers');
        }
      }
    );
    return unsub;
  }, [isFullAdmin]);

  useEffect(() => {
    if (!isFullAdmin) return;
    let active = true;
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/notifications/whatsapp/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { configured?: boolean };
        if (active) setApiConfigured(Boolean(data.configured));
      } catch {
        if (active) setApiConfigured(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isFullAdmin, user]);

  useEffect(() => {
    if (!existingAuto) return;
    setEnabled(existingAuto.enabled);
    setDay1(existingAuto.day1 || 'Wednesday');
    setDay2(existingAuto.day2 || 'Saturday');
    setTimeIst(existingAuto.timeIst || '10:30');
    setIncludeNewProducts(existingAuto.includeNewProducts);
    setIncludeExistingHighlights(existingAuto.includeExistingHighlights);
    if (existingAuto.templateNote !== undefined) setTemplateNote(existingAuto.templateNote);
  }, [existingAuto]);

  const broadcastMessage = useMemo(() => {
    const activeItems = products.filter((p) => p.active);
    const newest = activeItems.slice(0, 3);
    const highlights = activeItems.filter((p) => p.featured).slice(0, 3);
    const lines: string[] = [
      `Namaste from *${storeSettings.storeName || 'SARI-KA'}*!`,
      '',
    ];
    if (includeNewProducts && newest.length > 0) {
      lines.push('*✨ New Arrivals:*');
      newest.forEach((p) => {
        lines.push(`• ${p.name} (${p.category || 'Saree'}) — ₹${p.priceInr.toLocaleString('en-IN')}`);
      });
      lines.push('');
    }
    if (includeExistingHighlights && highlights.length > 0) {
      lines.push('*🌟 Bestsellers & Existing Favorites:*');
      highlights.forEach((p) => {
        lines.push(`• ${p.name} — ₹${p.priceInr.toLocaleString('en-IN')}`);
      });
      lines.push('');
    }
    lines.push('Use coupon *SARIKA200* (₹200 off ₹1,500+) or *SARIKA500* (₹500 off ₹3,000+)!');
    if (templateNote.trim()) {
      lines.push(templateNote.trim());
    }
    if (typeof window !== 'undefined') {
      lines.push(`Shop now: ${window.location.origin}/`);
    }
    return lines.join('\n');
  }, [products, storeSettings.storeName, includeNewProducts, includeExistingHighlights, templateNote]);

  const handleSaveSchedule = async () => {
    if (!isFullAdmin) {
      onNotify('Only Full Administrators can configure twice-weekly WhatsApp automation.');
      return;
    }
    const nextConfig: WhatsAppAutomationConfig = {
      enabled,
      day1,
      day2,
      timeIst,
      includeNewProducts,
      includeExistingHighlights,
      templateNote: templateNote.trim().slice(0, 240),
      ...(existingAuto?.lastBroadcastIso ? { lastBroadcastIso: existingAuto.lastBroadcastIso } : {}),
    };
    setSavingSchedule(true);
    try {
      const payload: Record<string, unknown> = {
        storeName: (storeSettings.storeName || 'SARI-KA').trim().slice(0, 80),
        tagline: (storeSettings.tagline || '').trim().slice(0, 160),
        address: (storeSettings.address || 'Satna (M.P.) 485001').trim().slice(0, 240),
        phone: (storeSettings.phone || '7028984796').trim().slice(0, 20),
        upiId: (storeSettings.upiId || '7028984796@upi').trim().slice(0, 80),
        logoUrl: storeSettings.logoUrl || '',
        returnPolicy: (storeSettings.returnPolicy || '').trim().slice(0, 1500),
        instagramHandle: (storeSettings.instagramHandle || '').trim().slice(0, 80),
        whatsappNumber: (storeSettings.whatsappNumber || '').trim().slice(0, 20),
        whatsappAutomation: nextConfig,
        updatedAt: serverTimestamp(),
      };
      if (storeSettings.catalogs?.length) payload.catalogs = storeSettings.catalogs;
      if (storeSettings.catalogImages && Object.keys(storeSettings.catalogImages).length > 0) {
        payload.catalogImages = storeSettings.catalogImages;
      }
      if (storeSettings.liveSale) payload.liveSale = storeSettings.liveSale;
      if (storeSettings.proSuite) payload.proSuite = storeSettings.proSuite;

      await setDoc(doc(db, 'storeSettings', 'main'), payload);

      const token = await user.getIdToken();
      await fetch('/api/notifications/whatsapp/schedule', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          enabled,
          day1,
          day2,
          timeIst,
          messageTemplate: broadcastMessage,
          recipients: subscribers.filter((s) => s.optedIn).map((s) => s.phone),
        }),
      });

      onNotify(
        enabled
          ? `Twice-weekly WhatsApp schedule saved: ${day1} & ${day2} at ${timeIst} IST.`
          : 'Automatic twice-weekly WhatsApp schedule paused.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'storeSettings/main');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleSendPushAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pushTitle.trim() || !pushMessage.trim()) return;
    setSendingPush(true);
    try {
      const id = `notif_${Date.now()}`;
      await setDoc(doc(db, 'notifications', id), {
        type: pushType,
        title: pushTitle.trim().slice(0, 120),
        message: pushMessage.trim().slice(0, 400),
        createdAt: serverTimestamp(),
      });
      onNotify('Push alert published live to all customers!');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'notifications');
    } finally {
      setSendingPush(false);
    }
  };

  const handleAddSubscriber = async (e: React.FormEvent) => {
    e.preventDefault();
    const formatted = formatWaPhone(subPhone);
    if (!formatted) {
      onNotify('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    try {
      const id = `wa_${formatted}`;
      await setDoc(doc(db, 'whatsappSubscribers', id), {
        phone: formatted,
        name: subName.trim().slice(0, 80) || 'Customer',
        optedIn: true,
        source: 'admin',
        createdAt: serverTimestamp(),
      });
      setSubName('');
      setSubPhone('');
      onNotify(`Added +${formatted} to WhatsApp updates list.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'whatsappSubscribers');
    }
  };

  const handleDispatchWhatsapp = async () => {
    const phones = subscribers.filter((s) => s.optedIn).map((s) => s.phone);
    if (phones.length === 0) {
      onNotify('No WhatsApp subscribers yet. Add one below or share the opt-in bell on the storefront.');
      return;
    }
    setDispatchingWa(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/notifications/whatsapp/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          recipients: phones,
          message: broadcastMessage,
        }),
      });
      const data = (await res.json()) as {
        configured?: boolean;
        sentCount?: number;
        failedCount?: number;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        onNotify(data.error || 'Failed to dispatch WhatsApp broadcast.');
        return;
      }
      if (!data.configured) {
        onNotify(
          'Add WHATSAPP_CLOUD_ACCESS_TOKEN & WHATSAPP_PHONE_NUMBER_ID in Secrets for automatic sending, or tap the 1-tap WhatsApp buttons below.'
        );
      } else {
        onNotify(
          `WhatsApp Cloud API sent ${data.sentCount || 0} messages (${data.failedCount || 0} failed).`
        );
      }
    } catch {
      onNotify('Network error while dispatching WhatsApp broadcast.');
    } finally {
      setDispatchingWa(false);
    }
  };

  const handleExportSubscribersCsv = () => {
    const lines = [
      'Name,Phone,Source,OptedIn',
      ...subscribers.map(
        (s) => `"${(s.name || '').replace(/"/g, '""')}",+${s.phone},${s.source},${s.optedIn}`
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sarika-whatsapp-subscribers.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(`Exported ${subscribers.length} subscribers for WhatsApp Broadcast List.`);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 1. Twice-Weekly WhatsApp Integration & Scheduler */}
        <section className="bg-white border border-[#E5E0D8] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#166534]">
                <MessageCircle className="w-3.5 h-3.5" />
                WhatsApp Automation
              </p>
              <h3 className="font-display text-xl font-semibold text-[#1C1917] mt-0.5">
                Twice-Weekly Product Updates
              </h3>
              <p className="text-xs text-[#57534E]">
                Automatically schedule new arrivals &amp; existing bestsellers to opted-in customers twice a week.
              </p>
            </div>
            <span
              className={`shrink-0 px-2.5 py-1 text-[10px] font-bold border ${
                apiConfigured
                  ? 'bg-[#F0FDF4] border-[#86EFAC] text-[#166534]'
                  : 'bg-[#FFF7ED] border-[#FDBA74] text-[#9A3412]'
              }`}
            >
              {apiConfigured ? 'CLOUD API READY' : '1-TAP READY'}
            </span>
          </div>

          {!apiConfigured && (
            <div className="p-3 bg-[#FFFBEB] border border-[#FCD34D] text-[11px] text-[#92400E] leading-relaxed">
              <strong>Automatic Cloud Sending Setup:</strong> Add{' '}
              <code className="font-mono bg-white px-1">WHATSAPP_CLOUD_ACCESS_TOKEN</code> and{' '}
              <code className="font-mono bg-white px-1">WHATSAPP_PHONE_NUMBER_ID</code> in AI
              Studio Secrets for hands-free twice-weekly WhatsApp Cloud API delivery. Until then,
              you can use the <strong>1-Tap WhatsApp</strong> links &amp; Broadcast List CSV export below.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                First Weekly Day
              </label>
              <select
                value={day1}
                onChange={(e) => setDay1(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-[#E5E0D8] text-xs font-medium"
              >
                {WEEK_DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                Second Weekly Day
              </label>
              <select
                value={day2}
                onChange={(e) => setDay2(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-[#E5E0D8] text-xs font-medium"
              >
                {WEEK_DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                Send Time (IST)
              </label>
              <input
                type="time"
                value={timeIst}
                onChange={(e) => setTimeIst(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-[#E5E0D8] text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-[#1C1917]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="accent-[#166534]"
              />
              Enable twice-weekly schedule
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeNewProducts}
                onChange={(e) => setIncludeNewProducts(e.target.checked)}
                className="accent-[#8B1E24]"
              />
              New arrivals
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeExistingHighlights}
                onChange={(e) => setIncludeExistingHighlights(e.target.checked)}
                className="accent-[#8B1E24]"
              />
              Existing favorites
            </label>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#57534E] mb-1">
              Custom Footer Note
            </label>
            <input
              type="text"
              value={templateNote}
              onChange={(e) => setTemplateNote(e.target.value)}
              maxLength={240}
              className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
            />
          </div>

          {/* Preview Message */}
          <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#166534]">
                WhatsApp Broadcast Message Preview
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(broadcastMessage);
                  onNotify('Copied WhatsApp broadcast message.');
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 bg-white border border-[#86EFAC] text-[10px] font-semibold text-[#166534]"
              >
                <Copy className="w-2.5 h-2.5" />
                Copy
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-[11px] text-[#14532D] leading-snug max-h-40 overflow-y-auto">
              {broadcastMessage}
            </pre>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!isFullAdmin || savingSchedule}
              onClick={() => void handleSaveSchedule()}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#1C1917] text-white text-xs font-semibold hover:bg-[#8B1E24] disabled:opacity-50"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              {savingSchedule ? 'Saving...' : 'Save Twice-Weekly Schedule'}
            </button>
            <button
              type="button"
              disabled={!isFullAdmin || dispatchingWa}
              onClick={() => void handleDispatchWhatsapp()}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#166534] text-white text-xs font-semibold hover:bg-[#14532D] disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {dispatchingWa ? 'Sending...' : `Broadcast Now (${subscribers.length})`}
            </button>
          </div>
        </section>

        {/* 2. Customer Push Notification Publisher & Feed */}
        <section className="bg-white border border-[#E5E0D8] p-5 space-y-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7E22CE]">
              <Bell className="w-3.5 h-3.5" />
              Customer Push Alerts
            </p>
            <h3 className="font-display text-xl font-semibold text-[#1C1917] mt-0.5">
              Send Push Notification
            </h3>
            <p className="text-xs text-[#57534E]">
              Adding any new product automatically alerts customers via the storefront Bell &amp; browser notifications. Use this form to push extra updates anytime.
            </p>
          </div>

          <form onSubmit={(e) => void handleSendPushAlert(e)} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={pushType}
                onChange={(e) => setPushType(e.target.value as StoreNotification['type'])}
                className="px-2.5 py-2 bg-white border border-[#E5E0D8] text-xs font-medium"
              >
                <option value="NEW_PRODUCT">New Product</option>
                <option value="WEEKLY_HIGHLIGHT">Weekly Highlight</option>
                <option value="LIVE_SALE">Live Sale Alert</option>
              </select>
              <input
                type="text"
                required
                value={pushTitle}
                onChange={(e) => setPushTitle(e.target.value)}
                maxLength={120}
                placeholder="Alert Headline"
                className="sm:col-span-2 px-3 py-2 border border-[#E5E0D8] text-xs"
              />
            </div>
            <textarea
              required
              rows={2}
              value={pushMessage}
              onChange={(e) => setPushMessage(e.target.value)}
              maxLength={400}
              placeholder="Write short alert message for customers..."
              className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
            />
            <button
              type="submit"
              disabled={sendingPush}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#7E22CE] text-white text-xs font-semibold hover:bg-[#6B21A8] disabled:opacity-50"
            >
              <Bell className="w-3.5 h-3.5" />
              {sendingPush ? 'Publishing...' : 'Push Alert to Customers Now'}
            </button>
          </form>

          <div className="pt-3 border-t border-[#E5E0D8] space-y-2 max-h-56 overflow-y-auto">
            <p className="text-[11px] font-semibold text-[#78716C]">
              Recent Customer Alerts ({notifications.length})
            </p>
            {notifications.length === 0 ? (
              <p className="text-xs text-[#78716C]">No alerts published yet.</p>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D8] flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-[#1C1917] flex items-center gap-1.5">
                      <CheckCircle2 className="w-3 h-3 text-[#166534] shrink-0" />
                      <span className="truncate">{n.title}</span>
                    </p>
                    <p className="text-[10px] text-[#57534E] mt-0.5 line-clamp-2">{n.message}</p>
                  </div>
                  {isFullAdmin && (
                    <button
                      type="button"
                      onClick={() => void deleteDoc(doc(db, 'notifications', n.id))}
                      aria-label="Delete notification"
                      className="p-1 text-[#78716C] hover:text-[#991B1B]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* 3. Opted-In WhatsApp Subscribers List */}
      <section className="bg-white border border-[#E5E0D8] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-semibold text-[#1C1917]">
              WhatsApp Subscribers ({subscribers.length})
            </h3>
            <p className="text-xs text-[#57534E]">
              Protected list (Admin-only). Customers opt in from the notification bell in your storefront.
            </p>
          </div>
          {subscribers.length > 0 && (
            <button
              type="button"
              onClick={handleExportSubscribersCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#166534] text-[#166534] text-xs font-semibold hover:bg-[#166534] hover:text-white"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV (Broadcast List)
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleAddSubscriber(e)} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={subName}
            onChange={(e) => setSubName(e.target.value)}
            placeholder="Customer Name"
            maxLength={80}
            className="flex-1 min-w-[140px] px-3 py-2 border border-[#E5E0D8] text-xs"
          />
          <input
            type="tel"
            required
            value={subPhone}
            onChange={(e) => setSubPhone(e.target.value)}
            placeholder="10-digit WhatsApp Mobile"
            className="flex-1 min-w-[160px] px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
          />
          <button
            type="submit"
            disabled={!isFullAdmin}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#8B1E24] text-white text-xs font-semibold disabled:opacity-50"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Subscriber
          </button>
        </form>

        {subscribers.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto">
            {subscribers.map((s) => (
              <div
                key={s.id}
                className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D8] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#1C1917] truncate">{s.name || 'Customer'}</p>
                  <p className="font-mono text-[10px] text-[#57534E]">+{s.phone}</p>
                </div>
                <div className="shrink-0 flex items-center gap-1">
                  <a
                    href={`https://wa.me/${s.phone}?text=${encodeURIComponent(broadcastMessage)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-1 bg-[#166534] text-white text-[10px] font-semibold"
                  >
                    WA <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                  {isFullAdmin && (
                    <button
                      type="button"
                      aria-label={`Remove subscriber ${s.phone}`}
                      onClick={() => void deleteDoc(doc(db, 'whatsappSubscribers', s.id))}
                      className="p-1 text-[#78716C] hover:text-[#991B1B]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
