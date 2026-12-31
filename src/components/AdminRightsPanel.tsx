import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Lock,
  Plus,
  QrCode,
  Shield,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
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
  ADMIN_BOOTSTRAP_EMAIL,
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '../lib/firebase';
import type {
  AdminRecord,
  AppWorkspaceMode,
  ErpPermission,
  QrAccessPass,
  UserProfile,
  UserRole,
} from '../types';
import { AdminApiKeyVaultPanel } from './AdminApiKeyVaultPanel';
import { SHARED_LIVE_ORIGIN } from './LiveAppLinksPanel';

export const ALL_ERP_PERMISSIONS: Array<{ id: ErpPermission; label: string }> = [
  { id: 'analytics', label: 'Sales & Analytics' },
  { id: 'billing', label: 'POS Billing' },
  { id: 'inventory', label: 'Inventory & Barcodes' },
  { id: 'orders', label: 'Orders & Invoices' },
  { id: 'courier', label: 'Courier Live Update' },
  { id: 'feedback', label: 'Customer Feedback' },
  { id: 'campaigns', label: 'Email Marketing' },
  { id: 'rights', label: 'Admin Rights' },
  { id: 'branding', label: 'Store & Links' },
];

interface AdminRightsPanelProps {
  currentUser: User;
  isFullAdmin: boolean;
  onNotify: (msg: string) => void;
}

export const AdminRightsPanel: React.FC<AdminRightsPanelProps> = ({
  currentUser,
  isFullAdmin,
  onNotify,
}) => {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [adminMap, setAdminMap] = useState<Record<string, AdminRecord>>({});
  const [searchTerm, setSearchTerm] = useState('');
  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserRole>>({});
  const [permDrafts, setPermDrafts] = useState<Record<string, ErpPermission[]>>({});
  const [savingUid, setSavingUid] = useState<string | null>(null);

  // QR Access Passes state (Full Admin only)
  const [qrPasses, setQrPasses] = useState<QrAccessPass[]>([]);
  const [passLabel, setPassLabel] = useState('');
  const [passEmail, setPassEmail] = useState('');
  const [passRole, setPassRole] = useState<UserRole>('staff');
  const [passWorkspace, setPassWorkspace] = useState<AppWorkspaceMode>('erp');
  const [passDays, setPassDays] = useState(30);
  const [creatingPass, setCreatingPass] = useState(false);
  const [copiedPassId, setCopiedPassId] = useState<string | null>(null);
  const [confirmRevokePassId, setConfirmRevokePassId] = useState<string | null>(null);

  useEffect(() => {
    if (!isFullAdmin) return;
    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(60)),
      (snap) => {
        setUsers(
          snap.docs.map((d) => ({
            ...(d.data() as UserProfile),
            uid: d.id,
          }))
        );
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, 'users');
        }
      }
    );

    const unsubAdmins = onSnapshot(
      query(collection(db, 'admins'), limit(40)),
      (snap) => {
        const next: Record<string, AdminRecord> = {};
        snap.docs.forEach((d) => {
          next[d.id] = d.data() as AdminRecord;
        });
        setAdminMap(next);
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, 'admins');
        }
      }
    );

    const unsubPasses = onSnapshot(
      query(collection(db, 'qrAccessPasses'), limit(30)),
      (snap) => {
        setQrPasses(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<QrAccessPass, 'id'>),
          }))
        );
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, 'qrAccessPasses');
        }
      }
    );

    return () => {
      unsubUsers();
      unsubAdmins();
      unsubPasses();
    };
  }, [isFullAdmin]);

  if (!isFullAdmin) {
    return (
      <div className="bg-white border border-[#E5E0D8] p-8 text-center space-y-2">
        <Lock className="w-7 h-7 text-[#8B1E24] mx-auto" />
        <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
          Full Administrator Privileges Required
        </h2>
        <p className="text-xs text-[#57534E] max-w-md mx-auto">
          Only Full Administrators can grant or revoke RBAC Admin Rights and module permissions.
        </p>
      </div>
    );
  }

  const filteredUsers = users.filter((u) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.uid.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  const getEffectiveRole = (u: UserProfile): UserRole => {
    if (roleDrafts[u.uid]) return roleDrafts[u.uid];
    if (adminMap[u.uid]?.role === 'admin') return 'admin';
    return u.role || 'customer';
  };

  const getEffectivePerms = (u: UserProfile): ErpPermission[] => {
    if (permDrafts[u.uid]) return permDrafts[u.uid];
    if (adminMap[u.uid]?.permissions?.length) return adminMap[u.uid].permissions;
    if (u.permissions?.length) return u.permissions;
    return getEffectiveRole(u) === 'admin'
      ? ALL_ERP_PERMISSIONS.map((p) => p.id)
      : getEffectiveRole(u) === 'staff'
        ? ['billing', 'inventory', 'orders', 'courier', 'feedback']
        : [];
  };

  const togglePermission = (u: UserProfile, perm: ErpPermission) => {
    const current = getEffectivePerms(u);
    const next = current.includes(perm)
      ? current.filter((p) => p !== perm)
      : [...current, perm];
    setPermDrafts((prev) => ({ ...prev, [u.uid]: next }));
  };

  const handleSaveUserRights = async (u: UserProfile) => {
    const nextRole = getEffectiveRole(u);
    const nextPerms =
      nextRole === 'customer'
        ? []
        : nextRole === 'admin'
          ? ALL_ERP_PERMISSIONS.map((p) => p.id)
          : getEffectivePerms(u);

    setSavingUid(u.uid);
    try {
      await updateDoc(doc(db, 'users', u.uid), {
        role: nextRole,
        permissions: nextPerms,
        updatedAt: serverTimestamp(),
      });

      if (nextRole === 'admin') {
        await setDoc(doc(db, 'admins', u.uid), {
          uid: u.uid,
          displayName: (u.displayName || 'Admin User').slice(0, 100),
          role: 'admin',
          permissions: nextPerms,
          updatedAt: serverTimestamp(),
        });
      } else if (adminMap[u.uid]) {
        await deleteDoc(doc(db, 'admins', u.uid));
      }

      onNotify(`Saved RBAC rights for ${u.displayName} (${nextRole.toUpperCase()}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.uid}`);
    } finally {
      setSavingUid(null);
    }
  };

  const buildQrLoginUrl = (passId: string) =>
    `${SHARED_LIVE_ORIGIN}/?login=qr&pass=${encodeURIComponent(passId)}`;

  const handleCreateQrPass = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = passLabel.trim();
    const cleanEmail = passEmail.trim().toLowerCase();
    if (cleanLabel.length < 2 || !cleanEmail.includes('@')) {
      onNotify('Enter a display name/label and a valid email address for the QR pass.');
      return;
    }

    const days = Math.max(1, Math.min(365, Number(passDays) || 30));
    const expiresAtIso = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    const passId = `qr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    setCreatingPass(true);
    try {
      await setDoc(doc(db, 'qrAccessPasses', passId), {
        label: cleanLabel.slice(0, 80),
        email: cleanEmail.slice(0, 160),
        targetRole: passRole,
        workspace: passWorkspace,
        active: true,
        expiresAtIso,
        createdBy: (currentUser.email || currentUser.uid).slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setPassLabel('');
      setPassEmail('');
      onNotify(`Created Login QR Access Badge for ${cleanLabel}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `qrAccessPasses/${passId}`);
    } finally {
      setCreatingPass(false);
    }
  };

  const handleToggleQrPass = async (pass: QrAccessPass) => {
    try {
      await updateDoc(doc(db, 'qrAccessPasses', pass.id), {
        active: !pass.active,
        updatedAt: serverTimestamp(),
      });
      onNotify(
        `${pass.label} QR pass ${!pass.active ? 'activated' : 'deactivated'}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `qrAccessPasses/${pass.id}`);
    }
  };

  const handleDeleteQrPass = async (pass: QrAccessPass) => {
    try {
      await deleteDoc(doc(db, 'qrAccessPasses', pass.id));
      setConfirmRevokePassId(null);
      onNotify(`Revoked and deleted QR pass for ${pass.label}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `qrAccessPasses/${pass.id}`);
    }
  };

  const handleCopyPassUrl = async (passId: string) => {
    try {
      await navigator.clipboard.writeText(buildQrLoginUrl(passId));
      setCopiedPassId(passId);
      window.setTimeout(() => setCopiedPassId((p) => (p === passId ? null : p)), 2000);
      onNotify('Copied QR login link to clipboard.');
    } catch {
      onNotify('Clipboard access blocked in this browser.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Owner Anchor */}
      <div className="bg-white border border-[#E5E0D8] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#8B1E24] font-medium">
            <Shield className="w-3.5 h-3.5" />
            <span>Role-Based Access Control (RBAC)</span>
          </div>
          <h2 className="font-display text-2xl font-semibold text-[#1C1917] mt-1">
            Admin Rights, Staff Roles &amp; Module Permissions
          </h2>
          <p className="text-xs text-[#57534E] mt-1">
            Master Owner: <span className="font-mono text-[#1C1917]">{ADMIN_BOOTSTRAP_EMAIL}</span> · Signed in as{' '}
            <span className="font-mono">{currentUser.email}</span>
          </p>
        </div>

        <input
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search user name, role or UID..."
          className="w-full sm:w-64 px-3 py-2 border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#8B1E24]"
        />
      </div>

      {/* Role Hierarchy Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E5E0D8] p-4 space-y-1">
          <p className="text-xs font-semibold text-[#8B1E24]">ADMIN (Full ERP Rights)</p>
          <p className="text-xs text-[#57534E]">
            Full access to POS Billing, Inventory &amp; Barcodes, Orders, Courier Updates, Store Branding, Campaigns, and assigning Staff/Admin rights.
          </p>
        </div>
        <div className="bg-white border border-[#E5E0D8] p-4 space-y-1">
          <p className="text-xs font-semibold text-[#1C1917]">STAFF (Scoped ERP Operator)</p>
          <p className="text-xs text-[#57534E]">
            Accesses enabled operational modules (e.g. Counter Billing, Barcode Inventory, Courier Dispatch Updates, Customer Feedback replies). Cannot alter Store Branding or Admin Rights.
          </p>
        </div>
        <div className="bg-white border border-[#E5E0D8] p-4 space-y-1">
          <p className="text-xs font-semibold text-[#57534E]">CUSTOMER (Mobile &amp; Web Store)</p>
          <p className="text-xs text-[#57534E]">
            Browses catalogs, scans items, places orders, tracks live courier delivery, downloads invoices, and submits verified feedback.
          </p>
        </div>
      </div>

      {/* Directory List */}
      <div className="bg-white border border-[#E5E0D8] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#8B1E24]" />
            <h3 className="font-display text-xl font-semibold text-[#1C1917]">
              Registered Accounts ({filteredUsers.length})
            </h3>
          </div>
          <span className="text-[11px] font-mono text-[#78716C]">
            Active Admins in Vault: {Object.keys(adminMap).length + 1}
          </span>
        </div>

        <div className="divide-y divide-[#E5E0D8]">
          {filteredUsers.map((u) => {
            const effRole = getEffectiveRole(u);
            const effPerms = getEffectivePerms(u);
            const isSelf = u.uid === currentUser.uid;
            return (
              <div key={u.uid} className="py-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#1C1917] flex items-center gap-2">
                      <span>{u.displayName}</span>
                      {isSelf && (
                        <span className="text-[10px] font-mono text-[#8B1E24]">(You)</span>
                      )}
                      {u.twoFactorEnabled && (
                        <span className="text-[10px] font-mono text-[#166534]">· 2FA Active</span>
                      )}
                    </p>
                    <p className="text-[11px] font-mono text-[#78716C]">UID: {u.uid}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={effRole}
                      disabled={isSelf}
                      onChange={(e) => {
                        const r = e.target.value as UserRole;
                        setRoleDrafts((prev) => ({ ...prev, [u.uid]: r }));
                        if (r === 'admin') {
                          setPermDrafts((prev) => ({
                            ...prev,
                            [u.uid]: ALL_ERP_PERMISSIONS.map((p) => p.id),
                          }));
                        } else if (r === 'staff' && (!permDrafts[u.uid] || permDrafts[u.uid].length === 0)) {
                          setPermDrafts((prev) => ({
                            ...prev,
                            [u.uid]: ['billing', 'inventory', 'orders', 'courier', 'feedback'],
                          }));
                        }
                      }}
                      className="px-3 py-1.5 border border-[#E5E0D8] bg-white text-xs font-mono disabled:opacity-60"
                    >
                      <option value="customer">customer</option>
                      <option value="staff">staff</option>
                      <option value="admin">admin</option>
                    </select>

                    <button
                      type="button"
                      disabled={savingUid === u.uid || isSelf}
                      onClick={() => void handleSaveUserRights(u)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:bg-[#D6D3CD]"
                    >
                      {savingUid === u.uid ? (
                        'Saving...'
                      ) : (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          Apply Rights
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {effRole !== 'customer' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {ALL_ERP_PERMISSIONS.map((perm) => {
                      const checked = effRole === 'admin' || effPerms.includes(perm.id);
                      return (
                        <label
                          key={perm.id}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 border text-[11px] cursor-pointer ${
                            checked
                              ? 'border-[#8B1E24] bg-[#FAF8F5] text-[#1C1917]'
                              : 'border-[#E5E0D8] bg-white text-[#78716C]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={effRole === 'admin' || isSelf}
                            checked={checked}
                            onChange={() => togglePermission(u, perm.id)}
                          />
                          <span>{perm.label}</span>
                        </label>
                      );
                    })}
                  </div>
                )}

                {adminMap[u.uid] && (
                  <p className="text-[11px] text-[#166534] flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Active in Admin Vault
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* QR Login Access Passes (Non-Secret) */}
      <div className="bg-white border border-[#E5E0D8] p-6 space-y-5">
        <div className="border-b border-[#E5E0D8] pb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#8B1E24] font-medium">
              <QrCode className="w-3.5 h-3.5" />
              <span>Multi-User QR Sign-In Badges (Password-Free Pass IDs)</span>
            </div>
            <h3 className="font-display text-2xl font-semibold text-[#1C1917] mt-1">
              Issue Scannable Login QR Passes
            </h3>
            <p className="text-xs text-[#57534E] mt-1 max-w-2xl">
              Generate a scannable QR badge for any staff member, co-admin, or VIP customer. Scanning
              it opens the login screen pre-filled with their email—no passwords or API keys are ever
              stored inside a QR code.
            </p>
          </div>
          <span className="text-[11px] font-mono text-[#78716C] shrink-0">
            Active Passes: {qrPasses.filter((p) => p.active).length}
          </span>
        </div>

        <form
          onSubmit={(e) => void handleCreateQrPass(e)}
          className="bg-[#FAF8F5] border border-[#E5E0D8] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <div className="lg:col-span-1">
            <label className="block text-[11px] text-[#57534E] mb-1">Staff / User Name</label>
            <input
              type="text"
              value={passLabel}
              onChange={(e) => setPassLabel(e.target.value)}
              placeholder="e.g. Ananya Counter"
              required
              className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs focus:outline-none focus:border-[#8B1E24]"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-[11px] text-[#57534E] mb-1">Registered Email ID</label>
            <input
              type="email"
              value={passEmail}
              onChange={(e) => setPassEmail(e.target.value)}
              placeholder="staff@gmail.com"
              required
              className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs focus:outline-none focus:border-[#8B1E24]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#57534E] mb-1">Role</label>
            <select
              value={passRole}
              onChange={(e) => {
                const r = e.target.value as UserRole;
                setPassRole(r);
                setPassWorkspace(r === 'customer' ? 'customer' : 'erp');
              }}
              className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs"
            >
              <option value="staff">staff</option>
              <option value="admin">admin</option>
              <option value="customer">customer</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[#57534E] mb-1">Valid Days</label>
            <input
              type="number"
              min={1}
              max={365}
              value={passDays}
              onChange={(e) => setPassDays(Number(e.target.value) || 30)}
              className="w-full px-3 py-2 border border-[#E5E0D8] bg-white text-xs font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={creatingPass}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {creatingPass ? 'Generating...' : 'Generate QR'}
          </button>
        </form>

        {qrPasses.length === 0 ? (
          <p className="text-xs text-[#78716C] border border-dashed border-[#E5E0D8] p-5 text-center">
            No QR login passes created yet. Create one above for your staff or boutique members.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {qrPasses.map((pass) => {
              const url = buildQrLoginUrl(pass.id);
              const expDate = new Date(pass.expiresAtIso);
              const expired = Number.isFinite(expDate.getTime()) && expDate.getTime() <= Date.now();
              return (
                <div
                  key={pass.id}
                  className="border border-[#E5E0D8] bg-white p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-1.5 border border-[#E5E0D8] bg-white shrink-0">
                      <QRCodeSVG value={url} size={78} level="M" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-[#1C1917] truncate">{pass.label}</p>
                      <p className="text-[11px] font-mono text-[#57534E] truncate">{pass.email}</p>
                      <p className="text-[11px] text-[#78716C]">
                        <span className="uppercase font-semibold text-[#8B1E24]">
                          {pass.targetRole}
                        </span>{' '}
                        · {pass.workspace === 'erp' ? 'Desktop ERP' : 'Customer App'}
                      </p>
                      <p className="text-[10px] font-mono text-[#78716C]">
                        {expired
                          ? 'Expired'
                          : pass.active
                            ? `Valid until ${expDate.toLocaleDateString('en-IN')}`
                            : 'Inactive'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E0D8]">
                    <button
                      type="button"
                      onClick={() => void handleCopyPassUrl(pass.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#E5E0D8] text-[11px] text-[#1C1917] hover:border-[#8B1E24]"
                    >
                      {copiedPassId === pass.id ? (
                        <>
                          <Check className="w-3 h-3 text-[#166534]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy Link
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleQrPass(pass)}
                      className="px-2.5 py-1 border border-[#E5E0D8] text-[11px] text-[#57534E] hover:text-[#1C1917]"
                    >
                      {pass.active ? 'Disable' : 'Enable'}
                    </button>

                    {confirmRevokePassId === pass.id ? (
                      <div className="inline-flex items-center gap-1 ml-auto">
                        <button
                          type="button"
                          onClick={() => void handleDeleteQrPass(pass)}
                          className="px-2 py-1 bg-[#B91C1C] text-white text-[11px]"
                        >
                          Revoke
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRevokePassId(null)}
                          className="px-2 py-1 border border-[#E5E0D8] text-[11px]"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRevokePassId(pass.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-[#FECACA] bg-[#FEF2F2] text-[11px] text-[#991B1B] ml-auto"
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
      </div>

      {/* Strictly Full-Admin-Only API Key Vault */}
      <AdminApiKeyVaultPanel
        currentUser={currentUser}
        isFullAdmin={isFullAdmin}
        onNotify={onNotify}
      />
    </div>
  );
};
