import {
  Activity,
  CheckSquare,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {useAdminAuth} from '../../context/AdminAuthContext';
import {AdminIdentityTimeline} from '../../components/admin/AdminIdentityTimeline';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatDateTime} from '../../lib/format';
import {Select} from '../../components/common/Select';

const MODERATOR_PERMISSIONS = [
  {key: 'dashboard', label: 'Analytics Dashboard'},
  {key: 'orders', label: 'Orders & COD Cash'},
  {key: 'products', label: 'Products & CSV'},
  {key: 'categories', label: 'Categories'},
  {key: 'sellers', label: 'Sellers & Marketplace Shops'},
  {key: 'delivery', label: 'Delivery Zones & Slots'},
  {key: 'customers', label: 'Userbase & Customers'},
  {key: 'banners', label: 'Homepage Banners & Offer Broadcasts'},
  {key: 'coupons', label: 'Coupons & Promos'},
  {key: 'settings', label: 'Settings & Themes'},
  {key: 'logs', label: 'Security & Audit Log'},
  {key: 'finance', label: 'Financial Overview (read-only)'},
  {key: 'trust', label: 'Reviews, Support & Risk'},
];

const PERM_LABELS = new Map(MODERATOR_PERMISSIONS.map((p) => [p.key, p.label]));

interface StaffRow {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'staff';
  permissions: string[];
  is_blocked: number;
  last_active_at: string | null;
  login_count: number;
  failed_login_attempts: number;
  locked_until: string | null;
  created_at: string;
  mfa_enabled?: boolean;
  recovery_codes_remaining?: number;
}

export function AdminStaffPage() {
  const {admin} = useAdminAuth();
  const {addToast} = useStore();
  const isOwner = admin?.role === 'admin';

  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [timelineStaffId, setTimelineStaffId] = useState<number | null>(null);
  const [loadingStaff, setLoadingStaff] = useState(false);

  // Own password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [updatingOwnPw, setUpdatingOwnPw] = useState(false);

  // Create moderator/admin form
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'staff'>('staff');
  const [perms, setPerms] = useState<string[]>(['orders', 'products', 'customers']);
  const [creating, setCreating] = useState(false);

  // Edit modal
  const [editingRow, setEditingRow] = useState<StaffRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<'admin' | 'staff'>('staff');
  const [editPerms, setEditPerms] = useState<string[]>([]);
  const [editEnabled, setEditEnabled] = useState(true);
  const [editPassword, setEditPassword] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirmation inline state
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadStaff = async () => {
    if (!isOwner) return;
    setLoadingStaff(true);
    try {
      const res = await apiFetch<{items: StaffRow[]}>('/api/admin/staff');
      setStaff(res.items || []);
    } catch (err: any) {
      addToast(err?.message || 'Could not load team accounts.', 'error');
    } finally {
      setLoadingStaff(false);
    }
  };

  useEffect(() => {
    if (isOwner) {
      loadStaff();
    }
  }, [isOwner]);

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdatingOwnPw(true);
    try {
      await apiFetch('/api/admin/auth/password', {
        method: 'PUT',
        body: JSON.stringify({currentPassword, newPassword}),
      });
      setCurrentPassword('');
      setNewPassword('');
      addToast('Password updated and other sessions signed out.');
    } catch (err: any) {
      addToast(err?.message || 'Password update failed.', 'error');
    } finally {
      setUpdatingOwnPw(false);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role === 'staff' && perms.length === 0) {
      addToast('Choose the areas this moderator can manage.', 'error');
      return;
    }
    setCreating(true);
    try {
      await apiFetch('/api/admin/staff', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          role,
          permissions: role === 'admin' ? ['*'] : perms,
        }),
      });
      setName('');
      setEmail('');
      setPassword('');
      setRole('staff');
      setPerms(['orders', 'products', 'customers']);
      addToast(role === 'admin' ? 'Owner account created.' : 'Moderator account created.');
      await loadStaff();
    } catch (err: any) {
      addToast(err?.message || 'Could not create account.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleEnabled = async (s: StaffRow) => {
    try {
      const nextBlocked = s.is_blocked !== 1;
      const result = await apiFetch<{ok: boolean; revokedSessions?: number}>(`/api/admin/staff/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: s.name,
          role: s.role,
          permissions: s.permissions,
          is_blocked: nextBlocked,
        }),
      });
      addToast(
        nextBlocked
          ? `${s.name} disabled. ${result.revokedSessions || 0} active session(s) revoked.`
          : `${s.name} enabled. Previous sessions remain revoked; the account must sign in again.`
      );
      await loadStaff();
    } catch (err: any) {
      addToast(err?.message || 'Update failed.', 'error');
    }
  };

  const openEditModal = (s: StaffRow) => {
    setEditingRow(s);
    setEditName(s.name);
    setEditRole(s.role);
    setEditPerms(
      s.role === 'admin'
        ? MODERATOR_PERMISSIONS.map((p) => p.key)
        : s.permissions.filter((k) => PERM_LABELS.has(k))
    );
    setEditEnabled(s.is_blocked !== 1);
    setEditPassword('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    if (editRole === 'staff' && editPerms.length === 0) {
      addToast('Choose the areas this moderator can manage.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const result = await apiFetch<{ok: boolean; revokedSessions?: number}>(`/api/admin/staff/${editingRow.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editName,
          role: editRole,
          permissions: editRole === 'admin' ? ['*'] : editPerms,
          is_blocked: !editEnabled,
          password: editPassword.trim() || undefined,
        }),
      });
      addToast(`Updated ${editName}'s access. ${result.revokedSessions || 0} active session(s) revoked; a fresh sign-in is required.`);
      setEditingRow(null);
      await loadStaff();
    } catch (err: any) {
      addToast(err?.message || 'Could not update account.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRevokeSessions = async (s: StaffRow) => {
    try {
      const result = await apiFetch<{ok: boolean; revokedSessions?: number}>(`/api/admin/staff/${s.id}/revoke`, {method: 'POST'});
      addToast(`Revoked ${result.revokedSessions || 0} active session(s) for ${s.name}.`);
    } catch (err: any) {
      addToast(err?.message || 'Could not revoke sessions.', 'error');
    }
  };

  const handleResetMfa = async (s: StaffRow) => {
    if (!window.confirm(`Reset multi-factor authentication for ${s.name}? Their existing sessions will be revoked and they must enroll again.`)) return;
    try {
      const result = await apiFetch<{ok: boolean; revokedSessions: number}>(`/api/admin/auth/mfa/staff/${s.id}/reset`, {method: 'POST'});
      addToast(`MFA reset for ${s.name}. ${result.revokedSessions} session(s) revoked.`);
      await loadStaff();
    } catch (err: any) {
      addToast(err?.message || 'Could not reset multi-factor authentication.', 'error');
    }
  };

  const handleDeleteAccount = async (s: StaffRow) => {
    try {
      await apiFetch(`/api/admin/staff/${s.id}`, {method: 'DELETE'});
      setConfirmDeleteId(null);
      addToast(`Removed account ${s.email}.`);
      await loadStaff();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  const togglePerm = (
    list: string[],
    setList: React.Dispatch<React.SetStateAction<string[]>>,
    key: string,
    checked: boolean
  ) => {
    setList(checked ? Array.from(new Set([...list, key])) : list.filter((k) => k !== key));
  };

  const ownersCount = staff.filter((s) => s.role === 'admin').length;
  const activeModeratorsCount = staff.filter(
    (s) => s.role === 'staff' && s.is_blocked === 0
  ).length;
  const disabledCount = staff.filter((s) => s.is_blocked === 1).length;

  const passwordValid = password.length >= 12 && /[A-Za-z]/.test(password) && /\d/.test(password);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-heading tracking-tight">
            Moderators &amp; Security
          </h1>
          <p className="text-sm text-muted">
            {isOwner
              ? 'Manage primary owners, create moderators with module checkboxes, and disable or revoke sessions.'
              : 'Update your signed-in moderator password and rotate active sessions.'}
          </p>
        </div>
      </div>

      {isOwner && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Total Team</span>
              <Users className="w-4 h-4 text-primary" />
            </div>
            <p className="font-mono text-2xl font-bold tabular-nums text-heading">
              {staff.length}
            </p>
          </div>
          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Primary Owners</span>
              <Shield className="w-4 h-4 text-primary" />
            </div>
            <p className="font-mono text-2xl font-bold tabular-nums text-heading">
              {ownersCount}
            </p>
          </div>
          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Active Moderators</span>
              <UserCheck className="w-4 h-4 text-primary" />
            </div>
            <p className="font-mono text-2xl font-bold tabular-nums text-heading">
              {activeModeratorsCount}
            </p>
          </div>
          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Disabled</span>
              <ShieldAlert className="w-4 h-4 text-amber-600" />
            </div>
            <p className="font-mono text-2xl font-bold tabular-nums text-heading">
              {disabledCount}
            </p>
          </div>
        </div>
      )}

      {isOwner && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Accounts Table */}
          <section className="xl:col-span-7 bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-heading">
                  Admin &amp; Moderator Accounts
                </h2>
                <p className="text-xs text-muted">
                  Toggling status or editing permissions immediately takes effect on active logins.
                </p>
              </div>
              <button
                type="button"
                onClick={loadStaff}
                disabled={loadingStaff}
                className="h-8 px-2.5 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingStaff ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface border-b border-border text-muted">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Account</th>
                    <th className="px-4 py-3 text-left font-medium">Role &amp; Access</th>
                    <th className="px-4 py-3 text-left font-medium">Activity</th>
                    <th className="px-4 py-3 text-center font-medium">Enabled</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {staff.map((s) => {
                    const isSelf = s.id === admin?.id;
                    const enabled = s.is_blocked !== 1;
                    return (
                      <tr key={s.id} className="hover:bg-surface/50">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <p className="font-semibold text-heading text-sm">{s.name}</p>
                            {isSelf && (
                              <span className="text-[10px] font-semibold text-primary">
                                (You)
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[11px] text-muted">{s.email}</p>
                        </td>
                        <td className="px-4 py-3 max-w-[220px]">
                          <p className="font-semibold text-heading">
                            {s.role === 'admin' ? 'Primary Owner' : 'Moderator'}
                          </p>
                          <p className="text-[11px] text-muted truncate">
                            {s.role === 'admin' || s.permissions.includes('*')
                              ? 'Full system access'
                              : s.permissions.length === 0
                              ? 'No modules assigned'
                              : s.permissions
                                  .map((k) => PERM_LABELS.get(k) || k)
                                  .join(', ')}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-[11px] text-muted tabular-nums">
                          <p>{s.login_count} sign-ins</p>
                          <p>
                            {s.last_active_at
                              ? formatDateTime(s.last_active_at)
                              : 'Never signed in'}
                          </p>
                          <p className={s.mfa_enabled ? 'text-emerald-600' : 'text-amber-600'}>
                            {s.mfa_enabled ? `MFA enabled · ${s.recovery_codes_remaining ?? 0} recovery codes` : 'MFA enrollment required'}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            aria-label={`Toggle ${s.name}`}
                            disabled={isSelf}
                            onClick={() => handleToggleEnabled(s)}
                            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                              isSelf
                                ? 'bg-primary/50 cursor-not-allowed'
                                : enabled
                                ? 'bg-primary cursor-pointer'
                                : 'bg-border cursor-pointer'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                enabled ? 'translate-x-4.5' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                          <button type="button" onClick={() => setTimelineStaffId(s.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--ab-radius-btn)] border border-border font-medium text-muted hover:bg-surface hover:text-heading cursor-pointer" title="View account activity">
                            <Activity className="h-3.5 w-3.5" /> Activity
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(s)}
                            className="px-2.5 py-1 rounded-[var(--ab-radius-btn)] border border-border font-medium text-heading hover:bg-surface cursor-pointer"
                          >
                            Edit Access
                          </button>
                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleResetMfa(s)}
                                title="Reset authenticator and require re-enrollment"
                                className="px-2 py-1 rounded-[var(--ab-radius-btn)] border border-border text-muted hover:text-primary hover:bg-surface cursor-pointer"
                              >
                                MFA Reset
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRevokeSessions(s)}
                                title="Force sign out on all browsers"
                                className="px-2 py-1 rounded-[var(--ab-radius-btn)] border border-border text-muted hover:text-heading hover:bg-surface cursor-pointer"
                              >
                                Revoke
                              </button>
                              {confirmDeleteId === s.id ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAccount(s)}
                                  className="px-2 py-1 rounded-[var(--ab-radius-btn)] bg-rose-600 text-white font-semibold cursor-pointer"
                                >
                                  Confirm
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(s.id)}
                                  aria-label={`Delete ${s.name}`}
                                  className="p-1 text-muted hover:text-rose-600 cursor-pointer align-middle"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Create Moderator / Owner Form */}
          <form
            onSubmit={handleCreateStaff}
            className="xl:col-span-5 bg-bg border border-border rounded-[var(--ab-radius-card)] p-5 space-y-4"
          >
            <div>
              <h2 className="font-display text-base font-bold text-heading flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-primary" />
                Create Moderator / Admin Account
              </h2>
              <p className="text-xs text-muted mt-0.5">
                Grant specific dashboard module checkboxes to moderators.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Full Name *
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Tariq Hasan"
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Email Address *
                </label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="moderator@albazar.com.bd"
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Password (12+ chars, letters &amp; numbers) *
                </label>
                <input
                  required
                  type="password"
                  minLength={12}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Strong temporary password"
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
                {password.length > 0 && !passwordValid && (
                  <p className="text-[11px] text-amber-600 mt-1">
                    Use at least 12 characters with both letters and numbers.
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Account Role
                </label>
                <Select
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'admin' | 'staff')}
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                >
                  <option value="staff">Moderator (Custom Checkboxes)</option>
                  <option value="admin">Primary Owner (Full Access)</option>
                </Select>
              </div>
            </div>

            {role === 'staff' && (
              <div className="space-y-2 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-heading flex items-center gap-1.5">
                    <CheckSquare className="w-3.5 h-3.5 text-primary" />
                    Allowed Access ({perms.length}/{MODERATOR_PERMISSIONS.length})
                  </p>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPerms(MODERATOR_PERMISSIONS.map((p) => p.key))}
                      className="text-primary hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <span className="text-border">·</span>
                    <button
                      type="button"
                      onClick={() => setPerms([])}
                      className="text-muted hover:text-heading cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                  {MODERATOR_PERMISSIONS.map((p) => (
                    <label
                      key={p.key}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--ab-radius-input)] border border-border/70 bg-surface/50 hover:bg-surface cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={perms.includes(p.key)}
                        onChange={(e) =>
                          togglePerm(perms, setPerms, p.key, e.target.checked)
                        }
                        className="accent-primary"
                      />
                      <span className="text-text truncate">{p.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={creating}
              className="w-full h-10 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60"
            >
              {creating ? 'Creating Account...' : 'Create Account'}
            </button>
          </form>
        </div>
      )}

      {/* Own Password Card */}
      <form
        onSubmit={handleChangeOwnPassword}
        className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-5 max-w-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-heading flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" />
              Change Your Sign-In Password
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Signed in as <span className="font-mono text-heading">{admin?.email}</span>.
              Updating your password revokes all other open sessions.
            </p>
          </div>
          <Lock className="w-4 h-4 text-muted shrink-0" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            required
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
          <input
            required
            type="password"
            minLength={12}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (12+ chars, letter + digit)"
            className="h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          />
        </div>
        <button
          type="submit"
          disabled={updatingOwnPw}
          className="h-9 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60"
        >
          {updatingOwnPw ? 'Updating...' : 'Update Password'}
        </button>
      </form>

      {/* Edit Moderator Permissions & Status Modal */}
      {editingRow && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setEditingRow(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-lg rounded-[var(--ab-radius-card)] border border-border p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-heading">
                  Edit Access · {editingRow.name}
                </h2>
                <p className="text-xs font-mono text-muted">{editingRow.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Display Name
                </label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Role
                </label>
                <Select
                  value={editRole}
                  disabled={editingRow.id === admin?.id}
                  onChange={(e) => setEditRole(e.target.value as 'admin' | 'staff')}
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading disabled:opacity-60"
                >
                  <option value="staff">Moderator</option>
                  <option value="admin">Primary Owner</option>
                </Select>
              </div>
            </div>

            <div className="flex items-center justify-between p-3 rounded-[var(--ab-radius-input)] bg-surface border border-border">
              <div>
                <p className="text-xs font-semibold text-heading">Account Status</p>
                <p className="text-[11px] text-muted">
                  Disabling immediately blocks access and logs out active sessions.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-heading cursor-pointer">
                <input
                  type="checkbox"
                  disabled={editingRow.id === admin?.id}
                  checked={editEnabled}
                  onChange={(e) => setEditEnabled(e.target.checked)}
                  className="accent-primary w-4 h-4"
                />
                <span>{editEnabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>

            {editRole === 'staff' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-heading">
                    Module Permissions ({editPerms.length}/{MODERATOR_PERMISSIONS.length})
                  </p>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        setEditPerms(MODERATOR_PERMISSIONS.map((p) => p.key))
                      }
                      className="text-primary hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <span className="text-border">·</span>
                    <button
                      type="button"
                      onClick={() => setEditPerms([])}
                      className="text-muted hover:text-heading cursor-pointer"
                    >
                      Clear All
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                  {MODERATOR_PERMISSIONS.map((p) => (
                    <label
                      key={p.key}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-[var(--ab-radius-input)] border border-border bg-surface/40 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={editPerms.includes(p.key)}
                        onChange={(e) =>
                          togglePerm(editPerms, setEditPerms, p.key, e.target.checked)
                        }
                        className="accent-primary"
                      />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Reset Password (leave blank to keep unchanged)
              </label>
              <input
                type="password"
                minLength={12}
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="Optional new password (12+ chars, letter + digit)"
                className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="h-9 px-4 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="h-9 px-5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
      {timelineStaffId !== null && (
        <AdminIdentityTimeline accountType="staff" accountId={timelineStaffId} onClose={() => setTimelineStaffId(null)} />
      )}
    </div>
  );
}
