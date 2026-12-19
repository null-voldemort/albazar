import {CheckCircle2, Clock3, RefreshCw, Wallet} from 'lucide-react';
import React, {useCallback, useEffect, useState} from 'react';
import {apiFetch} from '../../lib/api';
import {formatDateTime, formatMoney} from '../../lib/format';
import {useStore} from '../../context/StoreContext';
import {useAdminAuth} from '../../context/AdminAuthContext';
import {Select} from '../../components/common/Select';

type AccountRow = {
  code: string; name: string; account_type: string; currency_code: string | null;
  debit_minor: number; credit_minor: number; balance_minor: number;
};
type PayoutRow = {
  id: number; seller_id: number; shop_id: number; amount_minor: number; currency_code: string;
  payout_method: string; status: string; seller_note: string; admin_note: string;
  external_reference: string; requested_at: string; seller_name: string; seller_email: string;
  seller_phone: string; shop_name: string;
};

type RefundRow = {
  id: number; refund_number: string; order_number: string; customer_name: string; customer_phone: string;
  amount_minor: number; currency_code: string; reason_code: string; customer_note: string; status: string;
  admin_note: string; external_reference: string; requested_at: string;
};
type Overview = {
  accountSummary: AccountRow[];
  reconciliation: {
    unbalancedJournals: number; orphanDraftJournals: number; minorUnitMismatches: number;
    legacyDeliveredOrdersNotPosted: number; paymentIntentAmountMismatches: number;
    paymentReceiptMismatches: number; payoutJournalMismatches: number;
    refundDisbursementMismatches: number; payoutReservationsExceedPayable: number;
  };
  payoutCounts: Array<{status: string; count: number; amount_minor: number}>;
  recentJournal: Array<{id: number; journal_number: string; journal_type: string; memo: string; currency_code: string; status: string; created_at: string; debit_minor: number; credit_minor: number}>;
};
type OpeningCandidate = {shop_id: number; shop_name: string; seller_id: number; seller_name: string; currency_code: string; legacy_order_count: number; legacy_return_count: number; legacy_gross_minor: number; legacy_seller_net_minor: number; legacy_returned_seller_net_minor: number};

function money(minor: number, settings: any, currencyCode?: string | null) {
  const currencySymbol = currencyCode === 'BDT' ? '৳' : currencyCode || settings.currency_symbol;
  return formatMoney(Number(minor || 0) / 100, {...settings, currency_symbol: currencySymbol, currency_show_decimals: 'true'});
}

export function AdminFinancePage() {
  const {settings} = useStore();
  const {admin} = useAdminAuth();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [requests, setRequests] = useState<PayoutRow[]>([]);
  const [openingCandidates, setOpeningCandidates] = useState<OpeningCandidate[]>([]);
  const [refundRequests, setRefundRequests] = useState<RefundRow[]>([]);
  const [filter, setFilter] = useState('all');
  const [openingShopId, setOpeningShopId] = useState('');
  const [openingAmount, setOpeningAmount] = useState('');
  const [openingDirection, setOpeningDirection] = useState('payable_to_seller');
  const [openingEvidence, setOpeningEvidence] = useState('');
  const [openingNote, setOpeningNote] = useState('');
  const [savingOpening, setSavingOpening] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [summary, payouts, opening, refunds] = await Promise.all([
        apiFetch<Overview>('/api/admin/finance/overview'),
        apiFetch<{items: PayoutRow[]}>('/api/admin/finance/payout-requests?status=' + filter + '&page=1&limit=100'),
        apiFetch<{items: OpeningCandidate[]}>('/api/admin/finance/opening-balances/shops'),
        apiFetch<{items: RefundRow[]}>('/api/admin/finance/refund-requests?status=all&page=1&limit=100'),
      ]);
      setOverview(summary);
      setRequests(payouts.items);
      setOpeningCandidates(opening.items);
      setRefundRequests(refunds.items);
      setOpeningShopId((current) => current && opening.items.some((item) => String(item.shop_id) === current)
        ? current : String(opening.items[0]?.shop_id || ''));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load financial records.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  const act = async (row: PayoutRow, action: 'approve' | 'reject' | 'mark_paid') => {
    if (action === 'mark_paid' && admin?.role !== 'admin') return;
    if (action !== 'mark_paid' && admin?.role !== 'admin') return;
    let external_reference: string | undefined;
    if (action === 'mark_paid') {
      external_reference = window.prompt('Enter the external bank / payment transfer reference:')?.trim();
      if (!external_reference || external_reference.length < 3) return;
    }
    const actionLabel = action === 'mark_paid' ? 'record this payout as manually paid' : action + ' this payout request';
    if (!window.confirm(`Are you sure you want to ${actionLabel} for ${row.seller_name}?`)) return;
    setBusyId(row.id);
    setError('');
    try {
      await apiFetch(`/api/admin/finance/payout-requests/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({action, external_reference, admin_note: ''}),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Payout update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const actRefund = async (row: RefundRow, action: 'approve' | 'reject' | 'mark_paid') => {
    if (admin?.role !== 'admin') return;
    let refund_method: 'cash' | 'bank_transfer' | 'mobile_financial_service' | undefined;
    let external_reference: string | undefined;
    if (action === 'mark_paid') {
      const method = window.prompt('Refund method: cash, bank_transfer, or mobile_financial_service', 'mobile_financial_service')?.trim();
      if (method !== 'cash' && method !== 'bank_transfer' && method !== 'mobile_financial_service') return;
      refund_method = method;
      external_reference = window.prompt('Enter the completed refund transfer reference:')?.trim();
      if (!external_reference || external_reference.length < 3) return;
    }
    if (!window.confirm(`Confirm ${action.replaceAll('_', ' ')} for refund ${row.refund_number} (${row.order_number})?`)) return;
    setBusyId(row.id); setError('');
    try {
      await apiFetch(`/api/admin/finance/refund-requests/${row.id}`, {
        method: 'PATCH', body: JSON.stringify({action, refund_method, external_reference, admin_note: ''}),
      });
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Refund update failed.'); }
    finally { setBusyId(null); }
  };

  const recon = overview?.reconciliation;
  const isOwner = admin?.role === 'admin';
  const submitOpeningBalance = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isOwner || !openingShopId || !openingEvidence.trim()) return;
    const amount = Number(openingAmount || 0);
    if (!Number.isFinite(amount) || amount < 0) { setError('Enter a valid opening balance amount.'); return; }
    if (!window.confirm('Confirm that the historical seller deliveries and all off-platform settlements for this shop have been reconciled against evidence. This opening balance is permanent and cannot be edited.')) return;
    setSavingOpening(true); setError('');
    try {
      await apiFetch('/api/admin/finance/opening-balances', {
        method: 'POST', body: JSON.stringify({shop_id: Number(openingShopId), amount,
          direction: openingDirection, evidence_reference: openingEvidence, admin_note: openingNote}),
      });
      setOpeningAmount(''); setOpeningEvidence(''); setOpeningNote(''); setOpeningDirection('payable_to_seller');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Opening-balance reconciliation failed.'); }
    finally { setSavingOpening(false); }
  };
  const reconHealthy = !!recon && Object.values(recon).every((value) => value === 0);
  const reconChecks = recon ? [
    ['Unbalanced journals', recon.unbalancedJournals],
    ['Unposted draft journals', recon.orphanDraftJournals],
    ['Minor-unit mismatches', recon.minorUnitMismatches],
    ['Legacy seller orders awaiting reconciliation', recon.legacyDeliveredOrdersNotPosted],
    ['Payment intent amount mismatches', recon.paymentIntentAmountMismatches],
    ['Payment receipt journal mismatches', recon.paymentReceiptMismatches],
    ['Seller payout journal mismatches', recon.payoutJournalMismatches],
    ['Refund disbursement mismatches', recon.refundDisbursementMismatches],
    ['Payout reservations above payable', recon.payoutReservationsExceedPayable],
  ] as Array<[string, number]> : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-heading">Financial Control</h1>
          <p className="text-sm text-muted mt-1">Immutable accounting journals, seller payable balances and manual payout approvals.</p>
        </div>
        <button type="button" onClick={() => void load()} className="h-9 px-3 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-semibold inline-flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-sm p-3">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="theme-card p-4"><div className="flex items-center gap-2 text-xs text-muted"><Wallet className="w-4 h-4"/> Posted journals</div><p className="text-2xl font-bold text-heading mt-2">{overview?.recentJournal.length ?? '—'}</p><p className="text-xs text-muted">Latest 40 entries shown below</p></div>
        <div className="theme-card p-4"><div className="flex items-center gap-2 text-xs text-muted"><CheckCircle2 className="w-4 h-4"/> Ledger integrity</div><p className={`text-lg font-bold mt-2 ${reconHealthy ? 'text-emerald-700' : 'text-rose-700'}`}>{reconHealthy ? 'Checks clear' : overview ? 'Review required' : '—'}</p><p className="text-xs text-muted">Balanced journals, drafts and mirror checks</p></div>
        <div className="theme-card p-4"><div className="flex items-center gap-2 text-xs text-muted"><Clock3 className="w-4 h-4"/> Requested payouts</div><p className="text-2xl font-bold text-heading mt-2">{overview?.payoutCounts.find(x => x.status === 'requested')?.count ?? 0}</p><p className="text-xs text-muted">Awaiting owner review</p></div>
      </div>

      <section className="theme-card overflow-hidden">
        <div className="p-4 border-b border-border"><h2 className="font-semibold text-heading">Chart of Accounts</h2><p className="text-xs text-muted mt-1">Balances are presented in integer minor units, converted only for display.</p></div>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="text-left px-4 py-3">Code</th><th className="text-left px-4 py-3">Account</th><th className="text-left px-4 py-3">Type</th><th className="text-right px-4 py-3">Balance</th></tr></thead><tbody className="divide-y divide-border">{overview?.accountSummary.map((a, i) => <tr key={`${a.code}-${a.currency_code || 'none'}-${i}`}><td className="px-4 py-3 font-mono text-xs">{a.code}</td><td className="px-4 py-3">{a.name}</td><td className="px-4 py-3 capitalize text-muted">{a.account_type}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{a.currency_code ? money(a.balance_minor, settings, a.currency_code) : '—'}</td></tr>)}</tbody></table></div>
      </section>

      <section className="theme-card overflow-hidden">
        <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-heading">Seller payout requests</h2><p className="text-xs text-muted mt-1">Approvals reserve the seller's payable balance; “Mark paid” records a transfer already made outside this system.</p></div><Select value={filter} onChange={e => setFilter(e.target.value)} className="h-9 rounded-lg border border-border bg-bg px-3 text-xs"><option value="all">All requests</option><option value="requested">Requested</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="paid">Paid</option></Select></div>
        {loading ? <div className="p-8 text-sm text-muted text-center">Loading financial records…</div> : requests.length === 0 ? <div className="p-8 text-sm text-muted text-center">No payout requests in this view.</div> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="text-left px-4 py-3">Seller / Shop</th><th className="text-left px-4 py-3">Requested</th><th className="text-right px-4 py-3">Amount</th><th className="text-left px-4 py-3">Method</th><th className="text-left px-4 py-3">Status</th><th className="text-right px-4 py-3">Actions</th></tr></thead><tbody className="divide-y divide-border">{requests.map(row => <tr key={row.id}><td className="px-4 py-3"><div className="font-semibold text-heading">{row.seller_name}</div><div className="text-xs text-muted">{row.shop_name} · {row.seller_phone}</div></td><td className="px-4 py-3 text-xs text-muted">{formatDateTime(row.requested_at)}</td><td className="px-4 py-3 text-right font-mono font-semibold">{money(row.amount_minor, settings, row.currency_code)}</td><td className="px-4 py-3 text-xs">{row.payout_method.replaceAll('_', ' ')}</td><td className="px-4 py-3"><span className="text-xs font-semibold capitalize">{row.status}</span></td><td className="px-4 py-3"><div className="flex justify-end gap-2">{isOwner && row.status === 'requested' && <><button type="button" disabled={busyId === row.id || !reconHealthy} title={!reconHealthy ? 'Resolve financial reconciliation issues before approving payouts.' : undefined} onClick={() => void act(row, 'approve')} className="text-xs px-2.5 py-1.5 rounded bg-emerald-600 text-white disabled:opacity-50">Approve</button><button type="button" disabled={busyId === row.id} onClick={() => void act(row, 'reject')} className="text-xs px-2.5 py-1.5 rounded border border-rose-300 text-rose-700 disabled:opacity-50">Reject</button></>}{isOwner && row.status === 'approved' && <button type="button" disabled={busyId === row.id || !reconHealthy} title={!reconHealthy ? 'Resolve financial reconciliation issues before recording a payout.' : undefined} onClick={() => void act(row, 'mark_paid')} className="text-xs px-2.5 py-1.5 rounded bg-primary text-white disabled:opacity-50">Mark paid</button>}{row.status === 'paid' && <span title={row.external_reference} className="inline-flex items-center gap-1 text-xs text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5"/> Recorded</span>}</div></td></tr>)}</tbody></table></div>}
      </section>

      <section className="theme-card overflow-hidden">
        <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-heading">Customer refund requests</h2><p className="text-xs text-muted mt-1">Approvals create customer refund liabilities; “Mark paid” records a refund already transferred outside the application.</p></div><span className="text-xs text-muted">{refundRequests.filter(r => r.status === 'requested').length} awaiting review</span></div>
        {refundRequests.length === 0 ? <div className="p-8 text-center text-sm text-muted">No customer refund requests.</div> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="text-left px-4 py-3">Order / Customer</th><th className="text-left px-4 py-3">Reason</th><th className="text-right px-4 py-3">Amount</th><th className="text-left px-4 py-3">Status</th><th className="text-right px-4 py-3">Actions</th></tr></thead><tbody className="divide-y divide-border">{refundRequests.map(row => <tr key={row.id}><td className="px-4 py-3"><div className="font-mono text-xs font-semibold">{row.order_number}</div><div className="text-xs text-muted">{row.customer_name} · {row.customer_phone}</div><div className="text-[11px] text-muted">{row.refund_number}</div></td><td className="px-4 py-3"><div className="text-xs font-medium capitalize">{row.reason_code.replaceAll('_', ' ')}</div><div className="text-xs text-muted max-w-xs">{row.customer_note || '—'}</div></td><td className="px-4 py-3 text-right font-mono font-semibold">{money(row.amount_minor, settings, row.currency_code)}</td><td className="px-4 py-3 text-xs font-semibold capitalize">{row.status.replaceAll('_', ' ')}</td><td className="px-4 py-3"><div className="flex justify-end gap-2">{isOwner && row.status === 'requested' && <><button type="button" disabled={busyId === row.id} onClick={() => void actRefund(row, 'approve')} className="text-xs px-2.5 py-1.5 rounded bg-emerald-600 text-white disabled:opacity-50">Approve</button><button type="button" disabled={busyId === row.id} onClick={() => void actRefund(row, 'reject')} className="text-xs px-2.5 py-1.5 rounded border border-rose-300 text-rose-700 disabled:opacity-50">Reject</button></>}{isOwner && row.status === 'approved' && <button type="button" disabled={busyId === row.id} onClick={() => void actRefund(row, 'mark_paid')} className="text-xs px-2.5 py-1.5 rounded bg-primary text-primary-contrast disabled:opacity-50">Record paid</button>}{row.status === 'paid' && <span className="text-xs text-emerald-700 inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5"/> Paid</span>}</div></td></tr>)}</tbody></table></div>}
      </section>

      {recon && <section className="theme-card p-4 space-y-3"><h2 className="font-semibold text-heading">Reconciliation checks</h2><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">{reconChecks.map(([label, value]) => <div key={label} className="flex items-center justify-between gap-3 rounded-lg bg-surface px-3 py-2"><span className="text-muted">{label}</span><strong className={value ? 'text-rose-700' : 'text-emerald-700'}>{value}</strong></div>)}</div>{!reconHealthy && <p className="text-xs text-rose-700">Seller payout approval and payment are locked until all financial reconciliation discrepancies are investigated and cleared. Rejections remain available to release reservations.</p>}</section>}

      <section className="theme-card overflow-hidden">
        <div className="p-4 border-b border-border"><h2 className="font-semibold text-heading">Historical seller balance reconciliation</h2><p className="text-xs text-muted mt-1">Legacy delivered and returned orders are not automatically treated as new liabilities. Reconcile all prior off-platform settlements before confirming one opening balance per shop.</p></div>
        {openingCandidates.length === 0 ? <div className="p-5 text-sm text-emerald-700">No historical seller shops are awaiting opening-balance reconciliation.</div> : <>
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="text-left px-4 py-3">Seller / Shop</th><th className="text-right px-4 py-3">Legacy orders</th><th className="text-right px-4 py-3">Returned</th><th className="text-right px-4 py-3">Delivered gross</th><th className="text-right px-4 py-3">Delivered seller net</th><th className="text-right px-4 py-3">Returned seller net</th></tr></thead><tbody className="divide-y divide-border">{openingCandidates.map(c => <tr key={c.shop_id}><td className="px-4 py-3"><div className="font-semibold text-heading">{c.seller_name}</div><div className="text-xs text-muted">{c.shop_name}</div></td><td className="px-4 py-3 text-right tabular-nums">{c.legacy_order_count}</td><td className="px-4 py-3 text-right tabular-nums">{c.legacy_return_count}</td><td className="px-4 py-3 text-right font-mono">{money(c.legacy_gross_minor, settings, c.currency_code)}</td><td className="px-4 py-3 text-right font-mono">{money(c.legacy_seller_net_minor, settings, c.currency_code)}</td><td className="px-4 py-3 text-right font-mono">{money(c.legacy_returned_seller_net_minor, settings, c.currency_code)}</td></tr>)}</tbody></table></div>
          {isOwner && <form onSubmit={submitOpeningBalance} className="p-4 border-t border-border grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            <label className="text-xs text-muted space-y-1 xl:col-span-1">Shop<Select value={openingShopId} onChange={e => setOpeningShopId(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-border bg-bg text-sm text-heading">{openingCandidates.map(c => <option key={c.shop_id} value={c.shop_id}>{c.seller_name} — {c.shop_name}</option>)}</Select></label>
            <label className="text-xs text-muted space-y-1">Reconciled balance amount<input type="number" min="0" step="0.01" max="100000000" required value={openingAmount} onChange={e => setOpeningAmount(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-border bg-bg text-sm text-heading" placeholder="0.00"/></label>
            <label className="text-xs text-muted space-y-1">Balance direction<Select value={openingDirection} onChange={e => setOpeningDirection(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-border bg-bg text-sm text-heading"><option value="payable_to_seller">Marketplace owes seller</option><option value="receivable_from_seller">Seller owes marketplace</option><option value="fully_settled">All legacy deliveries fully settled</option></Select></label>
            <label className="text-xs text-muted space-y-1">Evidence reference<input value={openingEvidence} onChange={e => setOpeningEvidence(e.target.value)} minLength={3} maxLength={120} required className="w-full h-10 px-3 rounded-lg border border-border bg-bg text-sm text-heading" placeholder="Statement / receipt reference"/></label>
            <label className="text-xs text-muted space-y-1 xl:col-span-2">Admin reconciliation note<input value={openingNote} onChange={e => setOpeningNote(e.target.value)} maxLength={500} className="w-full h-10 px-3 rounded-lg border border-border bg-bg text-sm text-heading" placeholder="How the opening amount was verified"/></label>
            <div className="xl:col-span-3 flex flex-wrap items-center justify-between gap-2"><p className="text-[11px] text-amber-700">This record is permanent. Use zero amount only when prior seller settlements are fully complete.</p><button type="submit" disabled={savingOpening || !openingShopId} className="h-10 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">{savingOpening ? 'Recording…' : 'Confirm opening balance'}</button></div>
          </form>}
        </>}
      </section>

      <section className="theme-card overflow-hidden"><div className="p-4 border-b border-border"><h2 className="font-semibold text-heading">Recent journal activity</h2></div><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="text-left px-4 py-3">Journal</th><th className="text-left px-4 py-3">Source</th><th className="text-left px-4 py-3">Date</th><th className="text-right px-4 py-3">Debit</th><th className="text-right px-4 py-3">Credit</th></tr></thead><tbody className="divide-y divide-border">{overview?.recentJournal.map(j => <tr key={j.id}><td className="px-4 py-3"><div className="font-mono text-xs">{j.journal_number}</div><div className="text-xs text-muted">{j.journal_type}</div></td><td className="px-4 py-3 text-xs">{j.memo}</td><td className="px-4 py-3 text-xs text-muted">{formatDateTime(j.created_at)}</td><td className="px-4 py-3 text-right font-mono">{money(j.debit_minor, settings, j.currency_code)}</td><td className="px-4 py-3 text-right font-mono">{money(j.credit_minor, settings, j.currency_code)}</td></tr>)}</tbody></table></div></section>
    </div>
  );
}
