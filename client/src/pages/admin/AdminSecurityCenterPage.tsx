import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Laptop,
  LockKeyhole,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldX,
} from 'lucide-react';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatDateTime} from '../../lib/format';

type AccountType = 'customer' | 'admin' | 'seller';
type SessionStatus = 'active' | 'revoked' | 'expired' | 'all';
type Tab = 'sessions' | 'events' | 'locked';
type SecurityEventType = 'all' | 'login_success' | 'login_failed' | 'account_locked' | 'account_blocked' | 'session_created' | 'session_revoked' | 'sessions_revoked' | 'password_changed' | 'account_unlocked';

type SecurityOverview = {
  activeSessions: number;
  adminSessions: number;
  failedSignins24h: number;
  lockedAccounts: number;
  recentEvents: number;
};

type SessionRow = {
  session_id: string;
  account_type: AccountType;
  account_id: number;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string;
  ip_address: string;
  user_agent: string;
  account_name: string | null;
  email: string | null;
  account_role: string | null;
  status: 'active' | 'revoked' | 'expired';
};

type SecurityEvent = {
  id: number;
  account_type: AccountType | null;
  account_id: number | null;
  event_type: string;
  masked_identifier: string;
  ip_address: string;
  user_agent: string;
  details: string;
  actor_admin_id: number | null;
  actor_name: string;
  created_at: string;
  account_name: string | null;
  email: string | null;
};

type LockedAccount = {
  account_type: AccountType;
  account_id: number;
  account_name: string;
  email: string | null;
  failed_login_attempts: number;
  locked_until: string;
  account_status: string;
};

function Metric({label, value, caption, icon: Icon, tone = 'neutral'}: {
  label: string; value: number; caption: string; icon: React.ComponentType<{className?: string}>; tone?: 'neutral' | 'warning' | 'danger';
}) {
  const iconTone = tone === 'danger' ? 'text-rose-600 bg-rose-50' : tone === 'warning' ? 'text-amber-700 bg-amber-50' : 'text-primary bg-surface';
  return <section className="theme-card p-4 min-w-0">
    <div className="flex items-center justify-between gap-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <span className={`rounded-xl p-2 ${iconTone}`}><Icon className="h-4 w-4" /></span>
    </div>
    <p className="mt-3 font-display text-2xl font-bold tabular-nums text-heading">{value.toLocaleString()}</p>
    <p className="mt-1 text-xs text-muted">{caption}</p>
  </section>;
}

function accountLabel(type: AccountType | null): string {
  return type === 'admin' ? 'Staff / Admin' : type === 'seller' ? 'Seller' : type === 'customer' ? 'Customer' : 'Unknown';
}

function eventLabel(type: string): string {
  return type.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusClass(status: string): string {
  if (status === 'active' || status === 'login_success' || status === 'session_created') return 'bg-emerald-50 text-emerald-700';
  if (status === 'login_failed' || status === 'account_locked' || status === 'account_blocked') return 'bg-rose-50 text-rose-700';
  if (status === 'revoked' || status === 'session_revoked' || status === 'sessions_revoked') return 'bg-amber-50 text-amber-800';
  return 'bg-surface text-muted';
}

function CompactUserAgent({value}: {value: string}) {
  const short = value ? value.split(' ').slice(0, 5).join(' ') : 'Not recorded';
  return <span title={value || 'Not recorded'} className="block max-w-[230px] truncate text-xs text-muted">{short}</span>;
}

export function AdminSecurityCenterPage() {
  const {addToast} = useStore();
  const [overview, setOverview] = useState<SecurityOverview | null>(null);
  const [tab, setTab] = useState<Tab>('sessions');
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [locked, setLocked] = useState<LockedAccount[]>([]);
  const [status, setStatus] = useState<SessionStatus>('active');
  const [accountType, setAccountType] = useState<AccountType | 'all'>('all');
  const [eventType, setEventType] = useState<SecurityEventType>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [error, setError] = useState('');
  const pageSize = 50;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const stats = await apiFetch<{overview: SecurityOverview}>('/api/admin/security/overview');
      setOverview(stats.overview);
      if (tab === 'sessions') {
        const params = new URLSearchParams({status, limit: String(pageSize), offset: String(offset)});
        if (accountType !== 'all') params.set('accountType', accountType);
        if (search) params.set('q', search);
        const result = await apiFetch<{items: SessionRow[]; total: number}>(`/api/admin/security/sessions?${params.toString()}`);
        setSessions(result.items);
        setTotal(result.total);
      } else if (tab === 'events') {
        const params = new URLSearchParams({limit: String(pageSize), offset: String(offset)});
        if (accountType !== 'all') params.set('accountType', accountType);
        if (eventType !== 'all') params.set('eventType', eventType);
        const result = await apiFetch<{items: SecurityEvent[]; total: number}>(`/api/admin/security/events?${params.toString()}`);
        setEvents(result.items);
        setTotal(result.total);
      } else {
        const result = await apiFetch<{items: LockedAccount[]}>('/api/admin/security/locked-accounts');
        setLocked(result.items);
        setTotal(result.items.length);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load security information.');
    } finally {
      setLoading(false);
    }
  }, [tab, status, accountType, eventType, search, offset]);

  useEffect(() => { void refresh(); }, [refresh]);

  const pageLabel = useMemo(() => total === 0 ? '0 records' : `${offset + 1}–${Math.min(offset + pageSize, total)} of ${total}`, [offset, total]);

  const runAction = async (key: string, action: () => Promise<unknown>, successMessage: string) => {
    setBusyKey(key);
    setError('');
    try {
      await action();
      await refresh();
      addToast(successMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Security action could not be completed.');
    } finally {
      setBusyKey('');
    }
  };

  const revokeSession = (session: SessionRow) => {
    if (!window.confirm(`Revoke this ${session.account_type} session for ${session.account_name || `account #${session.account_id}`}? The device will be signed out on its next request.`)) return;
    void runAction(session.session_id, () => apiFetch(`/api/admin/security/sessions/${session.session_id}/revoke`, {method: 'POST', body: JSON.stringify({reason: 'administrator_security_review'})}), 'Session revoked.');
  };

  const revokeAccount = (session: SessionRow) => {
    if (!window.confirm(`Revoke all active sessions for ${session.account_name || `account #${session.account_id}`}? If this is your own administrator account, the session you are using will be preserved. This cannot be undone.`)) return;
    void runAction(`account-${session.account_type}-${session.account_id}`, () => apiFetch(`/api/admin/security/accounts/${session.account_type}/${session.account_id}/revoke-sessions`, {method: 'POST', body: JSON.stringify({reason: 'administrator_account_security_review'})}), 'Account sessions revoked.');
  };

  const unlockAccount = (item: LockedAccount) => {
    if (!window.confirm(`Clear the sign-in lockout for ${item.account_name}? This does not remove an account suspension or disablement.`)) return;
    void runAction(`unlock-${item.account_type}-${item.account_id}`, () => apiFetch(`/api/admin/security/accounts/${item.account_type}/${item.account_id}/unlock`, {method: 'POST', body: JSON.stringify({})}), 'Sign-in lockout cleared.');
  };

  return <div className="space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2"><ShieldCheck className="h-6 w-6 text-primary" /><h1 className="font-display text-2xl font-bold text-heading">Security Centre</h1></div>
        <p className="mt-1 max-w-3xl text-sm text-muted">Review sign-in activity, monitor active sessions and respond to account lockouts. Restricted to the primary administrator.</p>
      </div>
      <button type="button" onClick={() => void refresh()} disabled={loading} className="theme-btn-secondary inline-flex items-center gap-2 px-3 py-2 text-sm"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
    </header>

    {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Metric label="Active sessions" value={overview?.activeSessions ?? 0} caption="Unrevoked sessions before expiry" icon={Laptop} />
      <Metric label="Admin sessions" value={overview?.adminSessions ?? 0} caption="Owner and moderator sessions" icon={ShieldCheck} />
      <Metric label="Failed sign-ins · 24h" value={overview?.failedSignins24h ?? 0} caption="Failed authentication attempts" icon={AlertTriangle} tone={(overview?.failedSignins24h ?? 0) > 0 ? 'warning' : 'neutral'} />
      <Metric label="Security events · 24h" value={overview?.recentEvents ?? 0} caption="Recorded security activity" icon={Activity} />
      <Metric label="Locked accounts" value={overview?.lockedAccounts ?? 0} caption="Current active lockouts" icon={LockKeyhole} tone={(overview?.lockedAccounts ?? 0) > 0 ? 'danger' : 'neutral'} />
    </div>

    <section className="theme-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div className="flex flex-wrap gap-1 rounded-xl bg-surface p-1" role="tablist" aria-label="Security records">
          {([['sessions', 'Sessions', Laptop], ['events', 'Security activity', Activity], ['locked', 'Locked accounts', LockKeyhole]] as const).map(([value, label, Icon]) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => {setTab(value); setOffset(0);}} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${tab === value ? 'bg-bg text-heading shadow-sm' : 'text-muted hover:text-heading'}`}><Icon className="h-3.5 w-3.5" />{label}</button>)}
        </div>
        <div className="text-xs text-muted">{pageLabel}</div>
      </div>

      {tab === 'sessions' && <>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
          <label className="relative min-w-[210px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} onKeyDown={(event) => {if (event.key === 'Enter') {setOffset(0); setSearch(searchInput.trim());}}} placeholder="Search name, email or IP" className="theme-input w-full pl-9 pr-3 py-2 text-sm" />
          </label>
          <button type="button" onClick={() => {setOffset(0); setSearch(searchInput.trim());}} className="theme-btn-secondary px-3 py-2 text-sm">Search</button>
          <select value={status} onChange={(event) => {setStatus(event.target.value as SessionStatus); setOffset(0);}} className="theme-input px-3 py-2 text-sm"><option value="active">Active</option><option value="revoked">Revoked</option><option value="expired">Expired</option><option value="all">All sessions</option></select>
          <select value={accountType} onChange={(event) => {setAccountType(event.target.value as AccountType | 'all'); setOffset(0);}} className="theme-input px-3 py-2 text-sm"><option value="all">All accounts</option><option value="customer">Customers</option><option value="seller">Sellers</option><option value="admin">Admins / Staff</option></select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] text-left text-sm">
            <thead className="bg-surface text-[11px] uppercase tracking-wide text-muted"><tr><th className="px-4 py-3">Account</th><th className="px-4 py-3">Device / browser</th><th className="px-4 py-3">Network</th><th className="px-4 py-3">Last active</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead>
            <tbody className="divide-y divide-border">
              {loading && sessions.length === 0 ? <tr><td colSpan={6} className="p-10 text-center text-muted">Loading sessions…</td></tr> : sessions.length === 0 ? <tr><td colSpan={6} className="p-10 text-center text-muted">No sessions match these filters.</td></tr> : sessions.map((session) => <tr key={session.session_id} className="align-top hover:bg-surface/60">
                <td className="px-4 py-3"><div className="font-semibold text-heading">{session.account_name || `Account #${session.account_id}`}</div><div className="mt-0.5 text-xs text-muted">{session.email || 'No email'} · {accountLabel(session.account_type)}</div><div className="mt-1 font-mono text-[10px] text-muted">{session.session_id.slice(0, 12)}…</div></td>
                <td className="px-4 py-3"><CompactUserAgent value={session.user_agent} /><p className="mt-1 text-[11px] text-muted">Created {formatDateTime(session.created_at)}</p></td>
                <td className="px-4 py-3 font-mono text-xs text-muted">{session.ip_address || 'Not recorded'}</td>
                <td className="px-4 py-3 text-xs text-muted">{formatDateTime(session.last_seen_at)}<div className="mt-1">Expires {formatDateTime(session.expires_at)}</div></td>
                <td className="px-4 py-3"><span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold capitalize ${statusClass(session.status)}`}>{session.status}</span>{session.revoked_reason && <p className="mt-1 max-w-[130px] text-[10px] text-muted">{session.revoked_reason}</p>}</td>
                <td className="px-4 py-3"><div className="flex flex-col items-start gap-2">{session.status === 'active' && <><button type="button" disabled={Boolean(busyKey)} onClick={() => revokeSession(session)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 hover:underline disabled:opacity-50"><ShieldX className="h-3.5 w-3.5" /> Revoke session</button><button type="button" disabled={Boolean(busyKey)} onClick={() => revokeAccount(session)} className="text-xs text-muted hover:text-heading disabled:opacity-50">Revoke all sessions</button></>}</div></td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </>}

      {tab === 'events' && <div className="overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3"><p className="text-sm font-semibold text-heading">Security activity log</p><div className="flex flex-wrap items-center gap-2"><select aria-label="Filter security events by type" value={eventType} onChange={(event) => {setEventType(event.target.value as SecurityEventType); setOffset(0);}} className="theme-input px-3 py-2 text-xs"><option value="all">All event types</option><option value="login_failed">Failed sign-ins</option><option value="login_success">Successful sign-ins</option><option value="account_locked">Account lockouts</option><option value="account_blocked">Blocked sign-ins</option><option value="session_created">Sessions created</option><option value="session_revoked">Session revoked</option><option value="sessions_revoked">Sessions revoked</option><option value="password_changed">Password changed</option><option value="account_unlocked">Lockouts cleared</option></select><select aria-label="Filter security events by account type" value={accountType} onChange={(event) => {setAccountType(event.target.value as AccountType | 'all'); setOffset(0);}} className="theme-input px-3 py-2 text-xs"><option value="all">All account types</option><option value="customer">Customers</option><option value="seller">Sellers</option><option value="admin">Admins / Staff</option></select></div></div>
        <table className="w-full min-w-[950px] text-left text-sm"><thead className="bg-surface text-[11px] uppercase tracking-wide text-muted"><tr><th className="px-4 py-3">Event</th><th className="px-4 py-3">Identity</th><th className="px-4 py-3">IP address</th><th className="px-4 py-3">Actor</th><th className="px-4 py-3">When</th><th className="px-4 py-3">Details</th></tr></thead><tbody className="divide-y divide-border">{loading && events.length === 0 ? <tr><td colSpan={6} className="p-10 text-center text-muted">Loading activity…</td></tr> : events.length === 0 ? <tr><td colSpan={6} className="p-10 text-center text-muted">No security events recorded yet.</td></tr> : events.map((event) => <tr key={event.id} className="align-top"><td className="px-4 py-3"><span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ${statusClass(event.event_type)}`}>{eventLabel(event.event_type)}</span></td><td className="px-4 py-3"><p className="font-medium text-heading">{event.account_name || event.masked_identifier || 'Unknown identifier'}</p><p className="mt-0.5 text-xs text-muted">{accountLabel(event.account_type)}{event.account_id ? ` · #${event.account_id}` : ''}</p></td><td className="px-4 py-3 font-mono text-xs text-muted">{event.ip_address || 'Not recorded'}</td><td className="px-4 py-3 text-xs text-muted">{event.actor_name || (event.actor_admin_id ? `Admin #${event.actor_admin_id}` : 'System')}</td><td className="px-4 py-3 whitespace-nowrap text-xs text-muted">{formatDateTime(event.created_at)}</td><td className="px-4 py-3 text-xs text-muted"><p className="max-w-[260px]">{event.details || '—'}</p><CompactUserAgent value={event.user_agent} /></td></tr>)}</tbody></table>
      </div>}

      {tab === 'locked' && <div className="overflow-x-auto">
        <div className="border-b border-border px-4 py-3"><p className="text-sm font-semibold text-heading">Active sign-in lockouts</p><p className="mt-1 text-xs text-muted">Unlocking clears the failed-login counter only. Suspensions and disabled accounts remain disabled.</p></div>
        <table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-surface text-[11px] uppercase tracking-wide text-muted"><tr><th className="px-4 py-3">Account</th><th className="px-4 py-3">Type / status</th><th className="px-4 py-3">Failed attempts</th><th className="px-4 py-3">Unlock time</th><th className="px-4 py-3">Action</th></tr></thead><tbody className="divide-y divide-border">{loading && locked.length === 0 ? <tr><td colSpan={5} className="p-10 text-center text-muted">Loading locked accounts…</td></tr> : locked.length === 0 ? <tr><td colSpan={5} className="p-10 text-center text-muted"><CheckCircle2 className="mx-auto mb-2 h-5 w-5 text-emerald-600" />No active account lockouts.</td></tr> : locked.map((item) => <tr key={`${item.account_type}-${item.account_id}`}><td className="px-4 py-3"><p className="font-semibold text-heading">{item.account_name}</p><p className="text-xs text-muted">{item.email || 'No email'} · #{item.account_id}</p></td><td className="px-4 py-3 text-xs text-muted">{accountLabel(item.account_type)} · {item.account_status}</td><td className="px-4 py-3 tabular-nums text-heading">{item.failed_login_attempts}</td><td className="px-4 py-3 whitespace-nowrap text-xs text-muted">{formatDateTime(item.locked_until)}</td><td className="px-4 py-3"><button type="button" disabled={Boolean(busyKey)} onClick={() => unlockAccount(item)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline disabled:opacity-50"><LockKeyhole className="h-3.5 w-3.5" /> Clear lockout</button></td></tr>)}</tbody></table>
      </div>}

      {tab !== 'locked' && <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
        <p className="text-xs text-muted">{tab === 'sessions' ? 'Session metadata is restricted to the primary administrator.' : 'Security event records are retained for 90 days.'}</p>
        <div className="flex items-center gap-2"><button type="button" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - pageSize))} className="theme-btn-secondary px-3 py-1.5 text-xs disabled:opacity-40">Previous</button><button type="button" disabled={offset + pageSize >= total || loading} onClick={() => setOffset(offset + pageSize)} className="theme-btn-secondary px-3 py-1.5 text-xs disabled:opacity-40">Next</button></div>
      </div>}
    </section>

    <section className="flex items-start gap-3 rounded-xl border border-border bg-surface/70 p-4 text-xs leading-relaxed text-muted">
      <Ban className="mt-0.5 h-4 w-4 shrink-0" />
      <p><strong className="text-heading">Privacy and retention:</strong> network addresses and browser user-agent strings are sensitive operational metadata. They are visible only to the primary administrator and security event history is automatically trimmed to 90 days. A revoked session is rejected on its next authenticated request; the affected device may continue to display cached content until it makes another request or is closed.</p>
    </section>
  </div>;
}
