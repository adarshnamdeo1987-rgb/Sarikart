import React, { useEffect, useState } from 'react';
import {
  Download,
  FileText,
  LogOut,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Truck,
  User as UserIcon,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { sendEmailVerification, type User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  Order,
  OrderPrivateContact,
  StoreSettings,
  UserPrivateInfo,
  UserProfile,
} from '../types';
import { InvoiceModal } from './InvoiceModal';

interface AccountViewProps {
  user: User | null;
  profile: UserProfile | null;
  privateInfo: UserPrivateInfo | null;
  orders: Order[];
  storeSettings: StoreSettings;
  twoFactorToken: string | null;
  onTwoFactorTokenChange: (token: string | null) => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onTrackOrder: (trackingCode: string) => void;
  onOpenPrivacyPolicy?: () => void;
}

export const AccountView: React.FC<AccountViewProps> = ({
  user,
  profile,
  privateInfo,
  orders,
  storeSettings,
  twoFactorToken,
  onTwoFactorTokenChange,
  onSignIn,
  onSignOut,
  onTrackOrder,
  onOpenPrivacyPolicy,
}) => {
  const [displayName, setDisplayName] = useState(profile?.displayName || user?.displayName || '');
  const [phone, setPhone] = useState(privateInfo?.phone || '');
  const [addressLine, setAddressLine] = useState(privateInfo?.addressLine || '');
  const [city, setCity] = useState(privateInfo?.city || 'Satna');
  const [stateName, setStateName] = useState(privateInfo?.state || 'Madhya Pradesh');
  const [pincode, setPincode] = useState(privateInfo?.pincode || '485001');
  const [savingProfile, setSavingProfile] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // 2FA State
  const [tfaEnabled, setTfaEnabled] = useState(Boolean(profile?.twoFactorEnabled));
  const [tfaSetupData, setTfaSetupData] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [tfaCode, setTfaCode] = useState('');
  const [tfaMessage, setTfaMessage] = useState<string | null>(null);

  // Invoice & Return State
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [invoiceContact, setInvoiceContact] = useState<OrderPrivateContact | null>(null);
  const [returnTarget, setReturnTarget] = useState<Order | null>(null);
  const [returnReason, setReturnReason] = useState('');

  useEffect(() => {
    setDisplayName(profile?.displayName || user?.displayName || '');
    setPhone(privateInfo?.phone || '');
    setAddressLine(privateInfo?.addressLine || '');
    setCity(privateInfo?.city || 'Satna');
    setStateName(privateInfo?.state || 'Madhya Pradesh');
    setPincode(privateInfo?.pincode || '485001');
  }, [profile, privateInfo, user]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/2fa/status', {
          headers: {
            Authorization: `Bearer ${token}`,
            ...(twoFactorToken ? { 'x-2fa-token': twoFactorToken } : {}),
          },
        });
        if (res.ok && active) {
          const data = (await res.json()) as { enabled: boolean; verified: boolean };
          setTfaEnabled(data.enabled);
        }
      } catch {
        // ignore network hiccup
      }
    })();
    return () => {
      active = false;
    };
  }, [user, twoFactorToken]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-[#E5E0D8] p-10">
          <UserIcon className="w-8 h-8 text-[#8B1E24] mx-auto mb-3" />
          <h1 className="font-display text-3xl font-semibold text-[#1C1917]">
            SARI-KA Customer Account & 2FA Vault
          </h1>
          <p className="text-sm text-[#57534E] mt-2 max-w-md mx-auto">
            Sign in with Google, your email &amp; password, or scan an admin-issued QR pass to manage
            your delivery profile, Two-Factor Authentication (TOTP), GST invoices, and returns.
          </p>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="mt-6 px-6 py-3 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B]"
          >
            Sign In (Google / Email / QR)
          </button>
        </div>
      </div>
    );
  }

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setStatusMessage(null);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: displayName.trim().slice(0, 100) || 'Customer',
        updatedAt: serverTimestamp(),
      });
      await setDoc(
        doc(db, 'users', user.uid, 'private', 'info'),
        {
          uid: user.uid,
          email: (user.email || '').slice(0, 160),
          phone: phone.trim().slice(0, 24),
          addressLine: addressLine.trim().slice(0, 240),
          city: city.trim().slice(0, 80),
          state: stateName.trim().slice(0, 80),
          pincode: pincode.trim().slice(0, 12),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setStatusMessage('Profile and delivery address saved securely.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setSavingProfile(false);
    }
  };

  const start2FASetup = async () => {
    setTfaMessage(null);
    const token = await user.getIdToken();
    const res = await fetch('/api/2fa/setup', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = (await res.json()) as { secret: string; otpauthUrl: string };
      setTfaSetupData(data);
    }
  };

  const verify2FACode = async (e: React.FormEvent) => {
    e.preventDefault();
    setTfaMessage(null);
    const token = await user.getIdToken();
    const res = await fetch('/api/2fa/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ code: tfaCode }),
    });
    const data = (await res.json()) as {
      enabled?: boolean;
      twoFactorToken?: string;
      error?: string;
    };
    if (!res.ok) {
      setTfaMessage(data.error || 'Verification failed.');
      return;
    }
    setTfaEnabled(true);
    setTfaSetupData(null);
    setTfaCode('');
    onTwoFactorTokenChange(data.twoFactorToken || null);
    await updateDoc(doc(db, 'users', user.uid), {
      twoFactorEnabled: true,
      updatedAt: serverTimestamp(),
    });
    setTfaMessage('Two-Factor Authentication verified for this session.');
  };

  const disable2FA = async () => {
    const token = await user.getIdToken();
    const res = await fetch('/api/2fa/disable', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ code: tfaCode }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setTfaMessage(data.error || 'Enter your current 6-digit code to disable 2FA.');
      return;
    }
    setTfaEnabled(false);
    setTfaCode('');
    onTwoFactorTokenChange(null);
    await updateDoc(doc(db, 'users', user.uid), {
      twoFactorEnabled: false,
      updatedAt: serverTimestamp(),
    });
    setTfaMessage('2FA disabled.');
  };

  const openInvoice = async (order: Order) => {
    setInvoiceOrder(order);
    try {
      const snap = await getDoc(doc(db, 'orders', order.id, 'private', 'contact'));
      setInvoiceContact(snap.exists() ? (snap.data() as OrderPrivateContact) : null);
    } catch {
      setInvoiceContact(null);
    }
  };

  const handleExportMyData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      store: storeSettings.storeName,
      profile: {
        uid: user.uid,
        displayName,
        role: profile?.role || 'customer',
        twoFactorEnabled: tfaEnabled,
      },
      privateContact: {
        email: user.email || privateInfo?.email || '',
        phone,
        addressLine,
        city,
        state: stateName,
        pincode,
      },
      orders: orders.map((o) => ({
        orderNumber: o.orderNumber,
        invoiceNumber: o.invoiceNumber,
        subtotalInr: o.subtotalInr,
        ...(o.couponCode ? { couponCode: o.couponCode } : {}),
        ...(o.discountInr ? { discountInr: o.discountInr } : {}),
        totalInr: o.totalInr,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        orderStatus: o.orderStatus,
        trackingCode: o.trackingCode,
        items: o.items,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `SARIKA-My-Data-${user.uid.slice(0, 8)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    setStatusMessage('Downloaded your encrypted-transit account & order data archive.');
  };

  const handleEraseSavedAddress = async () => {
    setSavingProfile(true);
    setStatusMessage(null);
    try {
      await setDoc(doc(db, 'users', user.uid, 'private', 'info'), {
        uid: user.uid,
        email: (user.email || '').slice(0, 160),
        phone: '',
        addressLine: '',
        city: '',
        state: '',
        pincode: '',
        updatedAt: serverTimestamp(),
      });
      setPhone('');
      setAddressLine('');
      setCity('');
      setStateName('');
      setPincode('');
      setStatusMessage('Saved mobile number and delivery address erased from your private vault.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/private/info`);
    } finally {
      setSavingProfile(false);
    }
  };

  const submitReturnRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget || returnReason.trim().length < 5) return;
    try {
      await updateDoc(doc(db, 'orders', returnTarget.id), {
        orderStatus: 'RETURN_REQUESTED',
        returnReason: returnReason.trim().slice(0, 400),
        updatedAt: serverTimestamp(),
      });
      setReturnTarget(null);
      setReturnReason('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${returnTarget.id}`);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="bg-white border border-[#E5E0D8] p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#78716C]">
            Role: <span className="font-mono text-[#8B1E24]">{profile?.role || 'customer'}</span> ·{' '}
            {user.emailVerified ? (
              <span className="text-[#166534]">Verified Email</span>
            ) : (
              <span className="text-[#9A3412] font-medium">Email Verification Pending</span>
            )}
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#1C1917] mt-0.5">
            {profile?.displayName || user.displayName}
          </h1>
          <p className="text-xs font-mono text-[#57534E]">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="inline-flex items-center gap-2 px-4 py-2 border border-[#E5E0D8] text-xs font-medium text-[#1C1917] hover:border-[#8B1E24]"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>

      {!user.emailVerified && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#92400E]">
          <p>
            Please verify your email address (<strong>{user.email}</strong>) to save delivery
            addresses, place orders, or unlock staff/admin access.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                void sendEmailVerification(user)
                  .then(() => setStatusMessage(`Verification email sent to ${user.email}.`))
                  .catch(() => setStatusMessage('Please wait a moment before requesting another email.'));
              }}
              className="px-3 py-1.5 border border-[#F59E0B] bg-white font-medium text-[#92400E] hover:bg-[#FEF3C7]"
            >
              Resend Verification Email
            </button>
            <button
              type="button"
              onClick={() => {
                void user
                  .reload()
                  .then(() => user.getIdToken(true))
                  .then(() => {
                    if (user.emailVerified) {
                      window.location.reload();
                    } else {
                      setStatusMessage('Email is still unverified. Click the link in your inbox first.');
                    }
                  })
                  .catch(() => setStatusMessage('Could not refresh status right now.'));
              }}
              className="px-3 py-1.5 bg-[#8B1E24] text-white font-medium hover:bg-[#6E161B]"
            >
              I Verified — Refresh
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profile Form */}
        <form
          onSubmit={(e) => void saveProfile(e)}
          className="lg:col-span-7 bg-white border border-[#E5E0D8] p-6 space-y-4"
        >
          <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
            Customer Profile & Satna Delivery Address
          </h2>
          {statusMessage && (
            <p className="text-xs text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] p-2.5">
              {statusMessage}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#57534E] mb-1">Full Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#57534E] mb-1">Mobile Number</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="7028984796"
                className="w-full px-3 py-2 border border-[#E5E0D8] text-sm font-mono focus:outline-none focus:border-[#8B1E24]"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#57534E] mb-1">Street / Landmark</label>
            <input
              type="text"
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
              placeholder="Near Shiv Temple, Jaystambh Chowk"
              className="w-full px-3 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City"
              className="px-3 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
            />
            <input
              type="text"
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              placeholder="State"
              className="px-3 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
            />
            <input
              type="text"
              value={pincode}
              onChange={(e) => setPincode(e.target.value)}
              placeholder="485001"
              className="px-3 py-2 border border-[#E5E0D8] text-sm font-mono focus:outline-none focus:border-[#8B1E24]"
            />
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="px-5 py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
          >
            {savingProfile ? 'Saving...' : 'Save Profile Details'}
          </button>
        </form>

        {/* Two-Factor Authentication Card */}
        <div className="lg:col-span-5 bg-white border border-[#E5E0D8] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
              Two-Factor Security (2FA)
            </h2>
            {tfaEnabled ? (
              <ShieldCheck className="w-5 h-5 text-[#166534]" />
            ) : (
              <ShieldOff className="w-5 h-5 text-[#78716C]" />
            )}
          </div>
          <p className="text-xs text-[#57534E] leading-relaxed">
            Protect account changes and admin inventory operations with RFC-6238 TOTP codes via Google Authenticator or Authy.
          </p>

          {tfaMessage && (
            <p className="text-xs text-[#8B1E24] bg-[#FAF8F5] border border-[#E5E0D8] p-2.5">
              {tfaMessage}
            </p>
          )}

          {!tfaEnabled && !tfaSetupData && (
            <button
              type="button"
              onClick={() => void start2FASetup()}
              className="w-full py-2.5 bg-[#1C1917] text-white text-xs font-medium hover:bg-[#292524]"
            >
              Enroll TOTP Authenticator
            </button>
          )}

          {tfaSetupData && (
            <div className="space-y-3 border-t border-[#E5E0D8] pt-4">
              <div className="flex justify-center bg-white p-3 border border-[#E5E0D8]">
                <QRCodeSVG value={tfaSetupData.otpauthUrl} size={140} />
              </div>
              <p className="text-[11px] font-mono text-[#57534E] break-all">
                Secret: {tfaSetupData.secret}
              </p>
              <form onSubmit={(e) => void verify2FACode(e)} className="flex gap-2">
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={tfaCode}
                  onChange={(e) => setTfaCode(e.target.value)}
                  placeholder="6-digit OTP"
                  className="flex-1 px-3 py-2 border border-[#E5E0D8] text-sm font-mono focus:outline-none focus:border-[#8B1E24]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#8B1E24] text-white text-xs font-medium"
                >
                  Verify & Activate
                </button>
              </form>
            </div>
          )}

          {tfaEnabled && (
            <div className="space-y-3 border-t border-[#E5E0D8] pt-4">
              <p className="text-xs text-[#166534] font-medium">
                2FA Active {twoFactorToken ? '· Session Verified' : '· Step-up required for admin mutations'}
              </p>
              <form onSubmit={(e) => void verify2FACode(e)} className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={tfaCode}
                  onChange={(e) => setTfaCode(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="flex-1 px-3 py-2 border border-[#E5E0D8] text-sm font-mono focus:outline-none focus:border-[#8B1E24]"
                />
                <button
                  type="submit"
                  className="px-3 py-2 bg-[#8B1E24] text-white text-xs font-medium"
                >
                  Verify
                </button>
                <button
                  type="button"
                  onClick={() => void disable2FA()}
                  className="px-3 py-2 border border-[#E5E0D8] text-xs text-[#57534E]"
                >
                  Disable
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Customer Privacy & Data Controls */}
      <div className="bg-white border border-[#E5E0D8] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#166534]" />
            <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
              Customer Privacy &amp; Data Security Controls
            </h2>
          </div>
          <p className="text-xs text-[#57534E] max-w-2xl leading-relaxed">
            Your phone number, email, and delivery street address are isolated inside owner-only private records, transmitted over HTTPS, never shared with ad networks, and hosted invoice PDF links auto-expire after 24 hours.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenPrivacyPolicy && (
            <button
              type="button"
              onClick={onOpenPrivacyPolicy}
              className="px-3.5 py-2 border border-[#E5E0D8] bg-[#FAF8F5] text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] whitespace-nowrap"
            >
              Read Privacy Policy
            </button>
          )}
          <button
            type="button"
            onClick={handleExportMyData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#1C1917] bg-white text-xs font-medium text-[#1C1917] hover:bg-[#FAF8F5] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download My Data
          </button>
          <button
            type="button"
            disabled={savingProfile}
            onClick={() => void handleEraseSavedAddress()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#B91C1C]/40 bg-[#FEF2F2] text-xs font-medium text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Erase Saved Address &amp; Phone
          </button>
        </div>
      </div>

      {/* Orders & Invoices Table */}
      <div className="bg-white border border-[#E5E0D8] p-6">
        <h2 className="font-display text-2xl font-semibold text-[#1C1917] mb-4">
          Orders, Billing & GST Invoices
        </h2>
        {orders.length === 0 ? (
          <p className="text-sm text-[#57534E]">No orders placed yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-y border-[#E5E0D8] text-xs text-[#78716C]">
                  <th className="py-2.5 pr-4 font-medium">Order / Invoice</th>
                  <th className="py-2.5 pr-4 font-medium">Items</th>
                  <th className="py-2.5 pr-4 font-medium">Payment</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Total (INR)</th>
                  <th className="py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D8]">
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="py-3 pr-4 font-mono text-xs">
                      <p className="font-semibold text-[#1C1917]">{ord.orderNumber}</p>
                      <p className="text-[#78716C]">{ord.invoiceNumber}</p>
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#57534E]">
                      {ord.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                    </td>
                    <td className="py-3 pr-4 text-xs font-mono">
                      {ord.paymentMethod} · {ord.paymentStatus}
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium text-[#1C1917]">
                      {ord.orderStatus.replaceAll('_', ' ')}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono tabular-nums font-semibold">
                      <p>₹{ord.totalInr.toLocaleString('en-IN')}</p>
                      {(ord.discountInr ?? 0) > 0 && (
                        <p className="text-[10px] font-normal text-[#166534]">
                          {ord.couponCode || 'COUPON'} (-₹{(ord.discountInr ?? 0).toLocaleString('en-IN')})
                        </p>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void openInvoice(ord)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#E5E0D8] text-xs hover:border-[#8B1E24]"
                        >
                          <FileText className="w-3 h-3" />
                          Invoice
                        </button>
                        <button
                          type="button"
                          onClick={() => onTrackOrder(ord.trackingCode)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#E5E0D8] text-xs hover:border-[#8B1E24]"
                        >
                          <Truck className="w-3 h-3" />
                          Track
                        </button>
                        {ord.orderStatus === 'DELIVERED' && (
                          <button
                            type="button"
                            onClick={() => setReturnTarget(ord)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#E5E0D8] text-xs text-[#8B1E24]"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Return
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {invoiceOrder && (
        <InvoiceModal
          order={invoiceOrder}
          contact={invoiceContact}
          storeSettings={storeSettings}
          onConfirmPayment={
            invoiceOrder.paymentStatus === 'PENDING' && invoiceOrder.orderStatus === 'PLACED'
              ? async (utr) => {
                  try {
                    await updateDoc(doc(db, 'orders', invoiceOrder.id), {
                      paymentStatus: 'PAID',
                      ...(utr ? { utrRef: utr.slice(0, 80) } : {}),
                      updatedAt: serverTimestamp(),
                    });
                    setInvoiceOrder((prev) =>
                      prev
                        ? {
                            ...prev,
                            paymentStatus: 'PAID',
                            ...(utr ? { utrRef: utr.slice(0, 80) } : {}),
                          }
                        : null
                    );
                  } catch (err) {
                    handleFirestoreError(err, OperationType.UPDATE, `orders/${invoiceOrder.id}`);
                  }
                }
              : undefined
          }
          onClose={() => setInvoiceOrder(null)}
        />
      )}

      {returnTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void submitReturnRequest(e)}
            className="w-full max-w-md bg-white border border-[#E5E0D8] p-6 space-y-4"
          >
            <h3 className="font-display text-2xl font-semibold text-[#1C1917]">
              Request Return — {returnTarget.orderNumber}
            </h3>
            <p className="text-xs text-[#57534E]">{storeSettings.returnPolicy}</p>
            <textarea
              required
              rows={3}
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Reason for return or exchange..."
              className="w-full px-3 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                className="px-4 py-2 border border-[#E5E0D8] text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#8B1E24] text-white text-xs font-medium"
              >
                Submit Return Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
