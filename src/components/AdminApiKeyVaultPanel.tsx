import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '../lib/firebase';
import type { AdminApiSecret, AdminApiSecretProvider } from '../types';

const PROVIDERS: AdminApiSecretProvider[] = [
  'WhatsApp Business',
  'Baat.ai',
  'Delhivery / Courier',
  'Payment Gateway',
  'Google Maps',
  'SMS / OTP',
  'Other',
];

interface AdminApiKeyVaultPanelProps {
  currentUser: User;
  isFullAdmin: boolean;
  onNotify: (msg: string) => void;
}

export const AdminApiKeyVaultPanel: React.FC<AdminApiKeyVaultPanelProps> = ({
  currentUser,
  isFullAdmin,
  onNotify,
}) => {
  const [secrets, setSecrets] = useState<AdminApiSecret[]>([]);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add / Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<AdminApiSecretProvider>('WhatsApp Business');
  const [keyValue, setKeyValue] = useState('');
  const [showInputKey, setShowInputKey] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isFullAdmin) {
      setSecrets([]);
      setRevealedIds({});
      return;
    }

    const q = query(collection(db, 'adminSecrets'), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSecrets(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AdminApiSecret, 'id'>),
          }))
        );
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, 'adminSecrets');
        }
      }
    );

    return () => {
      unsub();
      setRevealedIds({});
    };
  }, [isFullAdmin]);

  // Strict UI guard — Firestore rules independently enforce isStrictOwnerAdmin()
  if (!isFullAdmin) {
    return (
      <div className="bg-white border border-[#E5E0D8] p-6 text-center space-y-2">
        <Lock className="w-6 h-6 text-[#8B1E24] mx-auto" />
        <h3 className="font-display text-xl font-semibold text-[#1C1917]">
          API Key Vault Locked
        </h3>
        <p className="text-xs text-[#57534E] max-w-md mx-auto">
          Only verified Full Administrators can store, view, reveal, or edit API keys.
        </p>
      </div>
    );
  }

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setProvider('WhatsApp Business');
    setKeyValue('');
    setShowInputKey(false);
    setNote('');
    setFormError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanName = name.trim();
    const cleanKey = keyValue.trim();
    const cleanNote = note.trim();

    if (cleanName.length < 2 || cleanName.length > 80) {
      setFormError('Enter a key label between 2 and 80 characters.');
      return;
    }
    if (cleanKey.length < 4 || cleanKey.length > 512) {
      setFormError('Enter a valid API key between 4 and 512 characters.');
      return;
    }

    const lastFour = cleanKey.slice(-4);
    const updatedBy = (currentUser.email || currentUser.uid).slice(0, 160);
    setSaving(true);
    try {
      if (editingId) {
        await updateDoc(doc(db, 'adminSecrets', editingId), {
          name: cleanName,
          provider,
          keyValue: cleanKey,
          lastFour,
          ...(cleanNote ? { note: cleanNote.slice(0, 240) } : { note: '' }),
          updatedBy,
          updatedAt: serverTimestamp(),
        });
        onNotify(`Updated API key "${cleanName}" in Admin Vault.`);
      } else {
        const newId = `key_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await setDoc(doc(db, 'adminSecrets', newId), {
          name: cleanName,
          provider,
          keyValue: cleanKey,
          lastFour,
          ...(cleanNote ? { note: cleanNote.slice(0, 240) } : {}),
          updatedBy,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        onNotify(`Saved API key "${cleanName}" securely in Admin Vault.`);
      }
      resetForm();
    } catch (err) {
      handleFirestoreError(
        err,
        editingId ? OperationType.UPDATE : OperationType.CREATE,
        editingId ? `adminSecrets/${editingId}` : 'adminSecrets'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (secret: AdminApiSecret) => {
    setEditingId(secret.id);
    setName(secret.name);
    setProvider(secret.provider);
    setKeyValue(secret.keyValue);
    setShowInputKey(false);
    setNote(secret.note || '');
    setFormError(null);
  };

  const handleCopy = async (secret: AdminApiSecret) => {
    try {
      await navigator.clipboard.writeText(secret.keyValue);
      setCopiedId(secret.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === secret.id ? null : prev)), 2000);
      onNotify(`Copied "${secret.name}" to clipboard.`);
    } catch {
      setFormError('Clipboard permission unavailable in this browser.');
    }
  };

  const handleDelete = async (secret: AdminApiSecret) => {
    try {
      await deleteDoc(doc(db, 'adminSecrets', secret.id));
      setConfirmDeleteId(null);
      if (editingId === secret.id) resetForm();
      onNotify(`Deleted "${secret.name}" from Admin Vault.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `adminSecrets/${secret.id}`);
    }
  };

  return (
    <div className="bg-white border border-[#E5E0D8] p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#E5E0D8] pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#8B1E24] font-medium">
            <KeyRound className="w-3.5 h-3.5" />
            <span>Admin-Only API Key Vault (Hidden From Staff &amp; Customers)</span>
          </div>
          <h3 className="font-display text-2xl font-semibold text-[#1C1917] mt-1">
            Private Integration API Keys
          </h3>
          <p className="text-xs text-[#57534E] mt-1 max-w-2xl">
            Keys saved here are stored in an isolated database vault accessible exclusively to verified
            Full Administrators. No staff member, customer, or QR code can read or reveal them.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#E5E0D8] text-[11px] font-mono text-[#1C1917] shrink-0">
          <Lock className="w-3.5 h-3.5 text-[#8B1E24]" />
          <span>{secrets.length} Stored</span>
        </div>
      </div>

      {/* Add / Edit Key Form */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-[#FAF8F5] border border-[#E5E0D8] p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-[#1C1917]">
            {editingId ? 'Rotate / Edit Stored API Key' : 'Add New API Key'}
          </h4>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-[11px] text-[#8B1E24] hover:underline"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] text-[#57534E] mb-1">Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as AdminApiSecretProvider)}
              className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs focus:outline-none focus:border-[#8B1E24]"
            >
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[#57534E] mb-1">Key Name / Label</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Baat.ai Production Key"
              required
              className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs focus:outline-none focus:border-[#8B1E24]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#57534E] mb-1">Optional Note</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Rotate every quarter"
              className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs focus:outline-none focus:border-[#8B1E24]"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <input
              type={showInputKey ? 'text' : 'password'}
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
              placeholder="Paste secret API key (masked by default)"
              autoComplete="off"
              spellCheck={false}
              required
              className="w-full px-3 py-2 pr-10 border border-[#E5E0D8] bg-white text-xs font-mono focus:outline-none focus:border-[#8B1E24]"
            />
            <button
              type="button"
              onClick={() => setShowInputKey((v) => !v)}
              aria-label={showInputKey ? 'Hide key input' : 'Show key input'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917]"
            >
              {showInputKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : editingId ? 'Update Key' : 'Save to Admin Vault'}
          </button>
        </div>

        {formError && (
          <p className="text-xs text-[#991B1B] flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>{formError}</span>
          </p>
        )}
      </form>

      {/* Saved Keys Table */}
      {secrets.length === 0 ? (
        <div className="border border-dashed border-[#E5E0D8] p-6 text-center text-xs text-[#78716C]">
          No integration API keys saved yet. Add your first key above—it stays masked and hidden from
          everyone except verified Full Admins.
        </div>
      ) : (
        <div className="divide-y divide-[#E5E0D8] border border-[#E5E0D8]">
          {secrets.map((secret) => {
            const revealed = Boolean(revealedIds[secret.id]);
            const maskedValue = `••••••••••••${secret.lastFour}`;
            return (
              <div
                key={secret.id}
                className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#1C1917]">{secret.name}</span>
                    <span className="text-[11px] font-mono text-[#8B1E24] border border-[#E5E0D8] bg-[#FAF8F5] px-2 py-0.5">
                      {secret.provider}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-[#1C1917] break-all">
                    {revealed ? secret.keyValue : maskedValue}
                  </p>
                  <p className="text-[11px] text-[#78716C]">
                    Updated by <span className="font-mono">{secret.updatedBy}</span>
                    {secret.note ? ` · ${secret.note}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setRevealedIds((prev) => ({
                        ...prev,
                        [secret.id]: !prev[secret.id],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E5E0D8] bg-white text-[11px] font-medium text-[#1C1917] hover:border-[#8B1E24]"
                  >
                    {revealed ? (
                      <>
                        <EyeOff className="w-3 h-3" />
                        Hide
                      </>
                    ) : (
                      <>
                        <Eye className="w-3 h-3" />
                        Reveal
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopy(secret)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E5E0D8] bg-white text-[11px] font-medium text-[#1C1917] hover:border-[#8B1E24]"
                  >
                    {copiedId === secret.id ? (
                      <>
                        <Check className="w-3 h-3 text-[#166534]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleEdit(secret)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E5E0D8] bg-white text-[11px] font-medium text-[#1C1917] hover:border-[#8B1E24]"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>

                  {confirmDeleteId === secret.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDelete(secret)}
                        className="px-2.5 py-1.5 bg-[#B91C1C] text-white text-[11px] font-medium hover:bg-[#991B1B]"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 border border-[#E5E0D8] text-[11px] text-[#57534E]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(secret.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#FECACA] bg-[#FEF2F2] text-[11px] font-medium text-[#991B1B] hover:bg-[#FEE2E2]"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-[#78716C] border-t border-[#E5E0D8] pt-3">
        Note: Server-side platform AI keys remain in secure environment secrets and are never exposed
        in the browser. This vault stores boutique-owned third-party API keys strictly for verified
        Full Admin accounts.
      </p>
    </div>
  );
};
