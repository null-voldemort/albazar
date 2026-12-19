import {
  Activity,
  Copy,
  Eye,
  KeyRound,
  Link2,
  Repeat,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {Pagination} from '../../components/common/Pagination';
import {SearchInput} from '../../components/common/SearchInput';
import {useStore} from '../../context/StoreContext';
import {useAdminAuth} from '../../context/AdminAuthContext';
import {AdminIdentityTimeline} from '../../components/admin/AdminIdentityTimeline';
import {apiFetch, STOREFRONT_BASE_URL} from '../../lib/api';
import {formatDateTime, formatMoney, ORDER_STATUS_META} from '../../lib/format';
import type {OrderRecord, Pagination as PaginationType} from '../../types';
import {Select} from '../../components/common/Select';

interface CustomerRow {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  is_blocked: number;
  created_at: string;
  last_active_at: string | null;
  login_count: number;
  orders_count: number;
  total_spent: number;
  last_order_at: string | null;
}

interface UserbaseSummary {
  totalRegistered: number;
  active30d: number;
  repeatBuyers: number;
  blockedCount: number;
  visitors30d: number;
  guestOrders: number;
  registeredOrders: number;
}

type CustomerFilter = 'all' | 'active' | 'repeat' | 'blocked';
type CustomerSort = 'recent' | 'active' | 'orders' | 'spent';

export function AdminCustomersPage() {
  const {settings, addToast} = useStore();
  const {admin} = useAdminAuth();
  const [timelineCustomerId, setTimelineCustomerId] = useState<number | null>(null);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [summary, setSummary] = useState<UserbaseSummary | null>(null);
  const [pagination, setPagination] = useState<PaginationType>({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CustomerFilter>('all');
  const [sort, setSort] = useState<CustomerSort>('recent');
  const [page, setPage] = useState(1);

  const [historyModal, setHistoryModal] = useState<{
    customer: CustomerRow;
    orders: OrderRecord[];
  } | null>(null);

  const [recoveryCustomer, setRecoveryCustomer] = useState<CustomerRow | null>(
    null
  );
  const [resetResult, setResetResult] = useState<{
    resetToken: string;
    resetPath: string;
    expiresAt: string;
  } | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);

  const load = async (searchOverride?: string, pageOverride?: number) => {
    const qSearch = searchOverride !== undefined ? searchOverride : search;
    const qPage = pageOverride !== undefined ? pageOverride : page;

    const p = new URLSearchParams({
      page: String(qPage),
      limit: '15',
      filter,
      sort,
    });
    if (qSearch.trim()) p.set('search', qSearch.trim());

    const res = await apiFetch<{
      summary: UserbaseSummary;
      items: CustomerRow[];
      pagination: PaginationType;
    }>(`/api/admin/customers?${p.toString()}`);

    setSummary(res.summary);
    setCustomers(res.items);
    setPagination(res.pagination);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [page, filter, sort]);

  const handleToggleBlock = async (c: CustomerRow) => {
    try {
      const next = c.is_blocked !== 1;
      const result = await apiFetch<{ok: boolean; revokedSessions?: number}>(`/api/admin/customers/${c.id}/block`, {
        method: 'PATCH',
        body: JSON.stringify({is_blocked: next}),
      });
      addToast(next
        ? `Customer blocked. ${result.revokedSessions || 0} active session(s) revoked.`
        : `Customer unblocked. The customer must sign in again.`);
      load();
    } catch (err: any) {
      addToast(err?.message || 'Action failed.', 'error');
    }
  };

  const openHistory = async (c: CustomerRow) => {
    try {
      const res = await apiFetch<{customer: CustomerRow; orders: OrderRecord[]}>(
        `/api/admin/customers/${c.id}/orders`
      );
      setHistoryModal(res);
    } catch (err: any) {
      addToast(err?.message || 'Could not load orders.', 'error');
    }
  };

  const openRecoveryModal = (c: CustomerRow) => {
    setRecoveryCustomer(c);
    setResetResult(null);
    setTempPassword('');
  };

  const handleGenerateResetToken = async () => {
    if (!recoveryCustomer) return;
    setRecoveryBusy(true);
    try {
      const res = await apiFetch<{
        resetToken: string;
        resetPath: string;
        expiresAt: string;
      }>(`/api/admin/customers/${recoveryCustomer.id}/reset-token`, {
        method: 'POST',
      });
      setResetResult(res);
      addToast('One-time password reset link generated.');
    } catch (err: any) {
      addToast(err?.message || 'Could not generate reset token.', 'error');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleSetTempPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryCustomer) return;
    setRecoveryBusy(true);
    try {
      await apiFetch(`/api/admin/customers/${recoveryCustomer.id}/temp-password`, {
        method: 'POST',
        body: JSON.stringify({tempPassword}),
      });
      addToast(`Temporary password set for ${recoveryCustomer.name}.`);
      setTempPassword('');
    } catch (err: any) {
      addToast(err?.message || 'Could not update customer password.', 'error');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const copyText = (value: string, label: string) => {
    navigator.clipboard?.writeText(value).then(
      () => addToast(`${label} copied to clipboard.`),
      () => addToast(`Select and copy the ${label.toLowerCase()} manually.`, 'info')
    );
  };

  const filterTabs: Array<{id: CustomerFilter; label: string}> = [
    {id: 'all', label: 'All Accounts'},
    {id: 'active', label: 'Active (30d)'},
    {id: 'repeat', label: 'Repeat Buyers'},
    {id: 'blocked', label: 'Blocked'},
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-heading tracking-tight">
          Userbase &amp; Customer Activity
        </h1>
        <p className="text-sm text-muted">
          Track registered accounts, active shoppers, repeat buyers, site visitors, and order spend.
        </p>
      </div>

      {/* Userbase Summary KPIs */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Registered Accounts</span>
              <Users className="w-4 h-4 text-primary" />
            </div>
            <p className="font-mono text-2xl font-bold tabular-nums text-heading">
              {summary.totalRegistered}
            </p>
            <p className="text-[11px] text-muted">{summary.blockedCount} blocked</p>
          </div>

          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Active (Last 30d)</span>
              <Activity className="w-4 h-4 text-primary" />
            </div>
            <p className="font-mono text-2xl font-bold tabular-nums text-heading">
              {summary.active30d}
            </p>
            <p className="text-[11px] text-muted">Recent logins or orders</p>
          </div>

          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Repeat Buyers</span>
              <Repeat className="w-4 h-4 text-primary" />
            </div>
            <p className="font-mono text-2xl font-bold tabular-nums text-heading">
              {summary.repeatBuyers}
            </p>
            <p className="text-[11px] text-muted">2+ completed orders</p>
          </div>

          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Site Visitors (30d)</span>
              <Eye className="w-4 h-4 text-primary" />
            </div>
            <p className="font-mono text-2xl font-bold tabular-nums text-heading">
              {summary.visitors30d}
            </p>
            <p className="text-[11px] text-muted">Unique storefront visitors</p>
          </div>

          <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 space-y-1 col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Account vs Guest Orders</span>
              <ShoppingBag className="w-4 h-4 text-primary" />
            </div>
            <p className="font-mono text-xl font-bold tabular-nums text-heading">
              {summary.registeredOrders} / {summary.guestOrders}
            </p>
            <p className="text-[11px] text-muted">Registered vs guest checkout</p>
          </div>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                setPage(1);
              }}
              className={`h-9 px-3 rounded-[var(--ab-radius-btn)] text-xs font-medium border transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-primary-soft border-primary/30 text-primary'
                  : 'bg-bg border-border text-muted hover:text-heading'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              load(search, 1);
            }}
            className="flex-1 sm:w-72"
          >
            <SearchInput
              size="sm"
              value={search}
              onChange={setSearch}
              onClear={() => {
                setPage(1);
                load('', 1);
              }}
              placeholder="Name, email, or 01XXXXXXXXX"
              ariaLabel="Search customers"
            />
          </form>

          <Select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as CustomerSort);
              setPage(1);
            }}
            aria-label="Sort customers"
            className="h-9 px-3 text-xs font-medium border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          >
            <option value="recent">Sort: Newest Joined</option>
            <option value="active">Sort: Most Recently Active</option>
            <option value="orders">Sort: Most Orders</option>
            <option value="spent">Sort: Highest Spend</option>
          </Select>
        </div>
      </div>

      {/* Customer Table */}
      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface border-b border-border text-xs text-muted">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Customer</th>
                <th className="px-4 py-3 text-left font-medium">Last Active &amp; Logins</th>
                <th className="px-4 py-3 text-right font-medium">Orders</th>
                <th className="px-4 py-3 text-right font-medium">Total Spent</th>
                <th className="px-4 py-3 text-left font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted">
                    No customer accounts match this filter.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-surface/50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-heading">{c.name}</p>
                      <p className="text-xs text-muted font-mono">
                        {c.phone || '—'} · {c.email || '—'}
                      </p>
                      <p className="text-[11px] text-muted">
                        Joined {formatDateTime(c.created_at)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted tabular-nums">
                      <p className="text-heading font-medium">
                        {c.last_active_at
                          ? formatDateTime(c.last_active_at)
                          : 'No recent activity'}
                      </p>
                      <p>{c.login_count} sign-ins</p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <p className="font-mono tabular-nums font-semibold text-heading">
                        {c.orders_count}
                      </p>
                      {c.last_order_at && (
                        <p className="text-[11px] text-muted">
                          Last {formatDateTime(c.last_order_at).split(',')[0]}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-heading">
                      {formatMoney(c.total_spent, settings)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {c.is_blocked ? (
                        <span className="text-rose-600 font-semibold">Blocked</span>
                      ) : (
                        <span className="text-primary font-semibold">Active</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openRecoveryModal(c)}
                        className="text-xs font-medium text-heading hover:text-primary hover:underline cursor-pointer"
                      >
                        Reset Password
                      </button>
                      {admin?.role === 'admin' && (
                        <button type="button" onClick={() => setTimelineCustomerId(c.id)} className="text-xs font-medium text-muted hover:text-heading hover:underline cursor-pointer">
                          Activity
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openHistory(c)}
                        className="text-xs font-medium text-primary hover:underline cursor-pointer"
                      >
                        History
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleBlock(c)}
                        className={`text-xs font-medium cursor-pointer ${
                          c.is_blocked ? 'text-heading' : 'text-rose-600'
                        }`}
                      >
                        {c.is_blocked ? 'Unblock' : 'Block'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <Pagination pagination={pagination} onPageChange={setPage} />
        </div>
      </div>

      {/* Password Recovery Modal */}
      {recoveryCustomer && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setRecoveryCustomer(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-lg rounded-[var(--ab-radius-card)] border border-border p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-heading">
                  Customer Password Assistance
                </h2>
                <p className="text-xs text-muted">
                  {recoveryCustomer.name} ({recoveryCustomer.phone || recoveryCustomer.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecoveryCustomer(null)}
                className="text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-[var(--ab-radius-card)] bg-surface border border-border space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold text-heading flex items-center gap-1.5">
                    <Link2 className="w-4 h-4 text-primary" />
                    Option 1: Generate One-Time Reset Link
                  </h3>
                  <p className="text-xs text-muted mt-0.5">
                    Share this link privately with the customer (expires in 24 hours).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={recoveryBusy}
                  onClick={handleGenerateResetToken}
                  className="px-3 py-1.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  Generate Link
                </button>
              </div>

              {resetResult && (
                <div className="space-y-2 pt-2 border-t border-border text-xs">
                  <div>
                    <p className="text-muted mb-1">Reset URL</p>
                    <div className="flex gap-1.5">
                      <input
                        readOnly
                        value={`${STOREFRONT_BASE_URL}${resetResult.resetPath}`}
                        className="flex-1 px-2.5 py-1.5 font-mono text-[11px] border border-border rounded bg-bg text-heading"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          copyText(
                            `${STOREFRONT_BASE_URL}${resetResult.resetPath}`,
                            'Reset URL'
                          )
                        }
                        className="px-2.5 py-1.5 rounded border border-border bg-bg text-heading hover:bg-surface-alt cursor-pointer inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </button>
                    </div>
                  </div>
                  <div>
                    <p className="text-muted mb-1">Token Only</p>
                    <div className="flex gap-1.5">
                      <input
                        readOnly
                        value={resetResult.resetToken}
                        className="flex-1 px-2.5 py-1.5 font-mono text-[11px] border border-border rounded bg-bg text-heading"
                      />
                      <button
                        type="button"
                        onClick={() => copyText(resetResult.resetToken, 'Reset Token')}
                        className="px-2.5 py-1.5 rounded border border-border bg-bg text-heading hover:bg-surface-alt cursor-pointer inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={handleSetTempPassword}
              className="p-4 rounded-[var(--ab-radius-card)] bg-surface border border-border space-y-3"
            >
              <div>
                <h3 className="text-xs font-semibold text-heading flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-primary" />
                  Option 2: Set Temporary Password
                </h3>
                <p className="text-xs text-muted mt-0.5">
                  Immediately updates the customer&apos;s password and clears any login lock.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  required
                  minLength={6}
                  type="text"
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="flex-1 h-9 px-3 text-xs font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
                <button
                  type="submit"
                  disabled={recoveryBusy}
                  className="h-9 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  Set Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Order History Modal */}
      {historyModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setHistoryModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-xl rounded-[var(--ab-radius-card)] border border-border p-6 space-y-4 max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-heading">
                  {historyModal.customer.name}
                </h2>
                <p className="text-xs text-muted">
                  Order History · {historyModal.customer.login_count} total logins
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {historyModal.orders.length === 0 ? (
              <p className="text-sm text-muted">No orders placed by this customer.</p>
            ) : (
              <div className="divide-y divide-border">
                {historyModal.orders.map((o) => (
                  <div key={o.id} className="py-3 flex justify-between text-sm">
                    <div>
                      <p className="font-mono font-bold text-xs text-heading">
                        {o.order_number}
                      </p>
                      <p className="text-xs text-muted">
                        {formatDateTime(o.created_at)} · {o.delivery_zone_name}
                        {o.delivery_time_slot ? ` · ${o.delivery_time_slot}` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={`text-xs font-semibold ${ORDER_STATUS_META[o.status].textClass}`}
                      >
                        {ORDER_STATUS_META[o.status].label}
                      </p>
                      <p className="font-mono font-semibold tabular-nums text-heading">
                        {formatMoney(o.total_amount, settings)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {timelineCustomerId !== null && (
        <AdminIdentityTimeline accountType="customer" accountId={timelineCustomerId} onClose={() => setTimelineCustomerId(null)} />
      )}
    </div>
  );
}
