import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  QrCode,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, isFirestoreOfflineError } from '../lib/firebase';
import type { QrAccessPass } from '../types';
import { BarcodeScannerModal } from './BarcodeWidget';

export type AuthModalTab = 'email' | 'google' | 'qr';
type EmailMode = 'signin' | 'signup' | 'reset';

interface MultiUserAuthModalProps {
  open: boolean;
  initialTab?: AuthModalTab;
  initialEmail?: string;
  initialQrPassId?: string;
  storeName: string;
  onClose: () => void;
  onSignedIn: (info: { method: 'google' | 'email'; qrPass?: QrAccessPass | null }) => void;
}

const VALID_PASS_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function extractPassId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes('://') || trimmed.includes('pass=')) {
    try {
      const url = new URL(trimmed, window.location.origin);
      const fromParam = url.searchParams.get('pass')?.trim();
      if (fromParam && VALID_PASS_ID_RE.test(fromParam)) return fromParam;
    } catch {
      const match = trimmed.match(/[?&]pass=([a-zA-Z0-9_-]{1,128})/);
      if (match?.[1]) return match[1];
    }
  }
  return VALID_PASS_ID_RE.test(trimmed) ? trimmed : null;
}

function getFriendlyAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email & Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Please use Google Sign-In for now or ask the store owner to enable it.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Double-check your details or use Forgot Password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign In instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a minute and try again.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google Sign-In popup was closed before finishing.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'This email is already linked with Google Sign-In. Please continue using the Google tab.';
    default:
      return error instanceof Error ? error.message : 'Unable to complete sign-in. Please try again.';
  }
}

export const MultiUserAuthModal: React.FC<MultiUserAuthModalProps> = ({
  open,
  initialTab = 'email',
  initialEmail = '',
  initialQrPassId,
  storeName,
  onClose,
  onSignedIn,
}) => {
  const [activeTab, setActiveTab] = useState<AuthModalTab>(initialTab);
  const [emailMode, setEmailMode] = useState<EmailMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [needsVerification, setNeedsVerification] = useState(false);

  // QR Pass state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualQrInput, setManualQrInput] = useState('');
  const [qrLoading, setQrLoading] = useState(false);
  const [verifiedPass, setVerifiedPass] = useState<QrAccessPass | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setErrorMsg(null);
    setSuccessMsg(null);
    setNeedsVerification(false);
    setPassword('');
    if (initialEmail) setEmail(initialEmail);
  }, [open, initialTab, initialEmail]);

  const lookupQrPass = async (rawValue: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const passId = extractPassId(rawValue);
    if (!passId) {
      setErrorMsg('Invalid QR code or pass ID. Scan a SARI-KA Login Access QR issued by your admin.');
      return;
    }

    setQrLoading(true);
    try {
      const snap = await getDoc(doc(db, 'qrAccessPasses', passId));
      if (!snap.exists()) {
        setVerifiedPass(null);
        setErrorMsg('This QR Access Pass was not found or has been revoked by the administrator.');
        return;
      }
      const data = { id: snap.id, ...(snap.data() as Omit<QrAccessPass, 'id'>) };
      if (!data.active) {
        setVerifiedPass(null);
        setErrorMsg('This QR Access Pass is inactive. Contact the store administrator for a new badge.');
        return;
      }
      const expiresAtMs = Date.parse(data.expiresAtIso);
      if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
        setVerifiedPass(null);
        setErrorMsg('This QR Access Pass has expired. Please request a fresh QR pass from the admin.');
        return;
      }
      setVerifiedPass(data);
      setEmail(data.email);
      setManualQrInput(passId);
      setSuccessMsg(`QR Pass verified for ${data.label}. Complete sign-in below with Google or your password.`);
    } catch (err) {
      if (isFirestoreOfflineError(err)) {
        setErrorMsg('Unable to verify QR Pass while offline. Check your connection and try again.');
      } else {
        setErrorMsg('Could not verify this QR Pass. Please confirm the pass ID and try again.');
      }
    } finally {
      setQrLoading(false);
    }
  };

  useEffect(() => {
    if (open && initialQrPassId) {
      setActiveTab('qr');
      void lookupQrPass(initialQrPassId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialQrPassId]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const provider = new GoogleAuthProvider();
      const hintEmail = (verifiedPass?.email || email).trim();
      if (hintEmail) {
        provider.setCustomParameters({ login_hint: hintEmail });
      } else {
        provider.setCustomParameters({ prompt: 'select_account' });
      }
      await signInWithPopup(auth, provider);
      setPassword('');
      onSignedIn({ method: 'google', qrPass: verifiedPass });
      onClose();
    } catch (err) {
      setErrorMsg(getFriendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    setBusy(true);
    try {
      if (emailMode === 'reset') {
        await sendPasswordResetEmail(auth, cleanEmail);
        setSuccessMsg(
          `Password reset link sent to ${cleanEmail}. Check your inbox (and spam folder).`
        );
        return;
      }

      if (password.length < 6) {
        setErrorMsg('Password must be at least 6 characters.');
        return;
      }

      if (emailMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        const cleanName = displayName.trim().slice(0, 100);
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName });
        }
        await sendEmailVerification(cred.user);
        setPassword('');
        setNeedsVerification(true);
        setSuccessMsg(
          `Account created! We sent a verification link to ${cleanEmail}. Please verify your email to unlock orders, reviews, and staff access.`
        );
        onSignedIn({ method: 'email', qrPass: verifiedPass });
        return;
      }

      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
      setPassword('');
      if (!cred.user.emailVerified) {
        setNeedsVerification(true);
        setSuccessMsg(
          'Signed in. Your email is not verified yet—click below to resend the verification email so you can place orders or open ERP tools.'
        );
        onSignedIn({ method: 'email', qrPass: verifiedPass });
        return;
      }
      onSignedIn({ method: 'email', qrPass: verifiedPass });
      onClose();
    } catch (err) {
      setErrorMsg(getFriendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setSuccessMsg(`Verification email re-sent to ${auth.currentUser.email}.`);
    } catch (err) {
      setErrorMsg(getFriendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshVerified = async () => {
    if (!auth.currentUser) return;
    setBusy(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      if (auth.currentUser.emailVerified) {
        setNeedsVerification(false);
        setSuccessMsg('Email verified! You are all set.');
        onSignedIn({ method: 'email', qrPass: verifiedPass });
        onClose();
      } else {
        setErrorMsg('Email is still unverified. Open the link in your inbox and click refresh again.');
      }
    } catch (err) {
      setErrorMsg(getFriendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Multi-User Sign In"
    >
      <div className="w-full max-w-md bg-white border border-[#E5E0D8] shadow-2xl overflow-hidden">
        {/* Top Brand Bar */}
        <div className="bg-[#1C1917] text-white px-6 py-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] text-[#E2B96F] font-medium tracking-wide">
              {storeName} · Secure Multi-User Access
            </p>
            <h2 className="font-display text-2xl font-semibold leading-tight mt-0.5">
              Sign In to Your Account
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1 text-white/70 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3 Sign-In Method Tabs */}
        <div className="grid grid-cols-3 border-b border-[#E5E0D8] bg-[#FAF8F5]">
          {(
            [
              { id: 'email', label: 'Email & Pass', icon: Mail },
              { id: 'google', label: 'Google', icon: ShieldCheck },
              { id: 'qr', label: 'Scan QR', icon: QrCode },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setErrorMsg(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-3 text-xs font-medium border-b-2 transition-colors ${
                  active
                    ? 'border-[#8B1E24] text-[#8B1E24] bg-white'
                    : 'border-transparent text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Verified QR Badge Banner */}
        {verifiedPass && (
          <div className="mx-6 mt-4 p-3 bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] text-xs space-y-0.5">
            <p className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>QR Pass Verified: {verifiedPass.label}</span>
            </p>
            <p className="font-mono text-[11px]">{verifiedPass.email}</p>
            <p className="text-[11px] text-[#15803D]">
              Role: <span className="uppercase font-semibold">{verifiedPass.targetRole}</span> · Portal:{' '}
              {verifiedPass.workspace === 'erp' ? 'Desktop ERP' : 'Customer Store'}
            </p>
          </div>
        )}

        {/* Messages */}
        <div className="px-6 pt-4 space-y-2">
          {errorMsg && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}
          {needsVerification && auth.currentUser && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResendVerification()}
                className="px-3 py-1.5 border border-[#E5E0D8] bg-[#FAF8F5] text-[11px] font-medium text-[#1C1917] hover:border-[#8B1E24]"
              >
                Resend Verification Email
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRefreshVerified()}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#8B1E24] text-white text-[11px] font-medium hover:bg-[#6E161B]"
              >
                <RefreshCw className="w-3 h-3" />
                I Verified — Refresh
              </button>
            </div>
          )}
        </div>

        {/* Body Content */}
        <div className="p-6">
          {activeTab === 'email' && (
            <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3.5">
              {/* Sub-mode switcher */}
              <div className="flex items-center justify-between text-xs pb-1">
                <div className="inline-flex border border-[#E5E0D8] bg-[#FAF8F5]">
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signin');
                      setErrorMsg(null);
                    }}
                    className={`px-3 py-1.5 font-medium ${
                      emailMode === 'signin'
                        ? 'bg-[#1C1917] text-white'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signup');
                      setErrorMsg(null);
                    }}
                    className={`px-3 py-1.5 font-medium ${
                      emailMode === 'signup'
                        ? 'bg-[#1C1917] text-white'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                {emailMode !== 'reset' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('reset');
                      setErrorMsg(null);
                    }}
                    className="text-[11px] text-[#8B1E24] hover:underline"
                  >
                    Forgot password?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signin');
                      setErrorMsg(null);
                    }}
                    className="text-[11px] text-[#57534E] hover:underline"
                  >
                    Back to sign in
                  </button>
                )}
              </div>

              {emailMode === 'signup' && (
                <div>
                  <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Priya Sharma"
                    autoComplete="name"
                    required
                    className="w-full px-3 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                  Google / Email ID
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  autoComplete="email"
                  required
                  className="w-full px-3 py-2 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
                />
              </div>

              {emailMode !== 'reset' && (
                <div>
                  <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        emailMode === 'signup' ? 'Create a password (6+ chars)' : 'Enter password'
                      }
                      autoComplete={
                        emailMode === 'signup' ? 'new-password' : 'current-password'
                      }
                      required
                      className="w-full px-3 py-2 pr-10 border border-[#E5E0D8] text-sm focus:outline-none focus:border-[#8B1E24]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917]"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B] disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                <KeyRound className="w-4 h-4" />
                {busy
                  ? 'Please wait...'
                  : emailMode === 'signup'
                    ? 'Create Account & Send Verification'
                    : emailMode === 'reset'
                      ? 'Send Password Reset Email'
                      : 'Sign In with Email & Password'}
              </button>

              <p className="text-[11px] text-[#78716C] text-center pt-1">
                Prefer one-tap Google login?{' '}
                <button
                  type="button"
                  onClick={() => setActiveTab('google')}
                  className="text-[#8B1E24] font-medium hover:underline"
                >
                  Switch to Google
                </button>
              </p>
            </form>
          )}

          {activeTab === 'google' && (
            <div className="space-y-4 text-center">
              <p className="text-xs text-[#57534E] leading-relaxed">
                Sign in quickly with any Google account (customers, staff, or boutique administrator).
                Access permissions are verified automatically from your role.
              </p>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                className="w-full py-3 px-4 border border-[#E5E0D8] bg-white hover:border-[#8B1E24] hover:bg-[#FAF8F5] text-sm font-medium text-[#1C1917] flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12S6.6 21.8 12 21.8c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12z"
                  />
                </svg>
                <span>{busy ? 'Opening Google Sign-In...' : 'Continue with Google Account'}</span>
              </button>

              <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D8] text-[11px] text-[#57534E] flex items-start gap-2 text-left">
                <Lock className="w-3.5 h-3.5 text-[#8B1E24] shrink-0 mt-0.5" />
                <span>
                  Admin &amp; Staff privileges require a verified email. API keys are strictly isolated
                  and visible only to Full Administrators.
                </span>
              </div>
            </div>
          )}

          {activeTab === 'qr' && (
            <div className="space-y-4">
              <p className="text-xs text-[#57534E] leading-relaxed">
                Scan the Login Access QR badge issued by your SARI-KA administrator. QR badges only
                carry a non-secret pass ID—never passwords or API keys—and pre-fill your verified login.
              </p>

              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="w-full py-3 bg-[#1C1917] text-white text-xs font-medium hover:bg-[#8B1E24] transition-colors flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4" />
                <span>Open Camera to Scan QR Code</span>
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void lookupQrPass(manualQrInput);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={manualQrInput}
                  onChange={(e) => setManualQrInput(e.target.value)}
                  placeholder="Or paste QR link / pass ID"
                  className="flex-1 px-3 py-2 border border-[#E5E0D8] text-xs font-mono focus:outline-none focus:border-[#8B1E24]"
                />
                <button
                  type="submit"
                  disabled={qrLoading}
                  className="px-3.5 py-2 border border-[#E5E0D8] bg-[#FAF8F5] text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] whitespace-nowrap"
                >
                  {qrLoading ? 'Checking...' : 'Verify Pass'}
                </button>
              </form>

              {verifiedPass && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('email')}
                    className="py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
                  >
                    Use Password
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignIn()}
                    disabled={busy}
                    className="py-2.5 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#8B1E24]"
                  >
                    Use Google
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Safety Line */}
        <div className="px-6 py-3 bg-[#FAF8F5] border-t border-[#E5E0D8] flex items-center justify-between text-[10px] text-[#78716C]">
          <span>Role-based access · Satna Boutique</span>
          <span className="flex items-center gap-1">
            <Lock className="w-3 h-3" />
            Protected Vault
          </span>
        </div>
      </div>

      {scannerOpen && (
        <BarcodeScannerModal
          title="Scan Login QR Access Badge"
          subtitle="Point your camera at the QR badge created in Admin Rights, or paste the pass ID below."
          submitLabel="Verify QR"
          onDetected={(code) => {
            setScannerOpen(false);
            void lookupQrPass(code);
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
};
