import {ArrowDownToLine, RefreshCw, Wallet} from 'lucide-react';
import React, {useCallback, useEffect, useState} from 'react';
import {useSellerAuth} from '../../context/SellerAuthContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatDateTime, formatMoney} from '../../lib/format';
import {Select} from '../../components/common/Select';

type FinanceData = {
  currencyCode: string; currencySymbol: string; payableMinor: number; reservedPayoutMinor: number; availableForRequestMinor: number;
  payoutRequests: Array<{id: number; amount_minor: number; currency_code: string; payout_method: string; status: string; seller_note: string; admin_note: string; external_reference: string; requested_at: string; reviewed_at: string; paid_at: string}>;
  ledgerEntries: Array<{journal_number: string; journal_type: string; memo: string; created_at: string; debit_minor: number; credit_minor: number; account_code: string; account_name: string}>;
};

export function SellerFinancePage() {
  const {shop} = useSellerAuth();
  const {settings} = useStore();
  const [data, setData] = useState<FinanceData | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('mobile_financial_service');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await apiFetch<FinanceData>('/api/seller/finance')); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to load financial records.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) { setError('Enter a valid payout amount.'); return; }
    setSaving(true); setError(''); setMessage('');
    try {
      const result = await apiFetch<{id: number}>('/api/seller/finance/payout-requests', {
        method: 'POST', headers: {'Idempotency-Key': crypto.randomUUID()},
        body: JSON.stringify({amount: value, payout_method: method, seller_note: note}),
      });
      setMessage(`Payout request #${result.id} submitted for administrator review.`);
      setAmount(''); setNote(''); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Payout request could not be submitted.'); }
    finally { setSaving(false); }
  };
  const money = (minor: number) => formatMoney(Number(minor || 0) / 100, {...settings, currency_symbol: data?.currencySymbol || settings.currency_symbol, currency_show_decimals: 'true'});

  if (loading && !data) return <div className="theme-card p-8 text-sm text-muted">Loading your financial statement…</div>;
  return <div className="space-y-6">
    <div className="flex items-center justify-between gap-3"><div><h1 className="font-display text-2xl font-bold text-heading">Earnings & Settlements</h1><p className="text-sm text-muted mt-1">Your posted seller payable balance and payout request history for {shop?.name}.</p></div><button type="button" onClick={() => void load()} className="h-9 px-3 rounded-[var(--ab-radius-btn)] border border-border text-xs font-semibold inline-flex items-center gap-2"><RefreshCw className="w-3.5 h-3.5"/> Refresh</button></div>
    {error && <div role="alert" className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-sm">{error}</div>}
    {message && <div role="status" className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-sm">{message}</div>}
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div className="theme-card p-4"><p className="text-xs text-muted">Seller payable balance</p><p className="font-mono text-2xl font-bold text-heading mt-2">{money(data?.payableMinor || 0)}</p></div>
      <div className="theme-card p-4"><p className="text-xs text-muted">Reserved requests</p><p className="font-mono text-2xl font-bold text-amber-700 mt-2">{money(data?.reservedPayoutMinor || 0)}</p></div>
      <div className="theme-card p-4"><p className="text-xs text-muted">Available to request</p><p className="font-mono text-2xl font-bold text-primary mt-2">{money(data?.availableForRequestMinor || 0)}</p></div>
    </div>
    <section className="theme-card p-5 space-y-4"><div className="flex items-center gap-2"><Wallet className="w-5 h-5 text-primary"/><h2 className="font-semibold text-heading">Request a payout</h2></div><p className="text-xs text-muted">Submitting a request reserves the amount; payment is not transferred automatically. The administrator will review the request and arrange payment separately.</p>
      <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="text-xs text-muted space-y-1">Amount ({data?.currencyCode || 'BDT'})<input type="number" min="0.01" step="0.01" max="100000000" value={amount} onChange={e => setAmount(e.target.value)} required className="w-full h-10 px-3 rounded-lg border border-border bg-bg text-sm text-heading" placeholder="0.00"/></label>
        <label className="text-xs text-muted space-y-1">Preferred payout method<Select value={method} onChange={e => setMethod(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-border bg-bg text-sm text-heading"><option value="mobile_financial_service">Mobile financial service</option><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option></Select></label>
        <label className="text-xs text-muted space-y-1 md:col-span-2">Note (optional)<textarea value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={2} className="w-full px-3 py-2 rounded-lg border border-border bg-bg text-sm text-heading" placeholder="Add a note for the administrator"/></label>
        <div className="md:col-span-2"><button type="submit" disabled={saving || !data || data.availableForRequestMinor <= 0} className="h-10 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-2"><ArrowDownToLine className="w-4 h-4"/>{saving ? 'Submitting…' : 'Submit payout request'}</button></div>
      </form>
    </section>
    <section className="theme-card overflow-hidden"><div className="p-4 border-b border-border"><h2 className="font-semibold text-heading">Payout history</h2></div><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="text-left px-4 py-3">Request</th><th className="text-left px-4 py-3">Date</th><th className="text-right px-4 py-3">Amount</th><th className="text-left px-4 py-3">Method</th><th className="text-left px-4 py-3">Status</th><th className="text-left px-4 py-3">Reference / Note</th></tr></thead><tbody className="divide-y divide-border">{!data?.payoutRequests.length ? <tr><td colSpan={6} className="px-4 py-8 text-center text-muted">No payout requests yet.</td></tr> : data.payoutRequests.map(p => <tr key={p.id}><td className="px-4 py-3 font-mono text-xs">#{p.id}</td><td className="px-4 py-3 text-xs text-muted">{formatDateTime(p.requested_at)}</td><td className="px-4 py-3 text-right font-mono">{money(p.amount_minor)}</td><td className="px-4 py-3 text-xs">{p.payout_method.replaceAll('_', ' ')}</td><td className="px-4 py-3 text-xs font-semibold capitalize">{p.status}</td><td className="px-4 py-3 text-xs text-muted">{p.external_reference || p.admin_note || p.seller_note || '—'}</td></tr>)}</tbody></table></div></section>
    <section className="theme-card overflow-hidden"><div className="p-4 border-b border-border"><h2 className="font-semibold text-heading">Seller ledger</h2><p className="text-xs text-muted mt-1">Read-only journal entries posted to your shop account.</p></div><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="text-left px-4 py-3">Date / Journal</th><th className="text-left px-4 py-3">Description</th><th className="text-right px-4 py-3">Debit</th><th className="text-right px-4 py-3">Credit</th></tr></thead><tbody className="divide-y divide-border">{!data?.ledgerEntries.length ? <tr><td colSpan={4} className="px-4 py-8 text-center text-muted">No posted financial entries yet.</td></tr> : data.ledgerEntries.map((e, i) => <tr key={`${e.journal_number}-${e.account_code}-${i}`}><td className="px-4 py-3 text-xs"><div>{formatDateTime(e.created_at)}</div><div className="font-mono text-muted">{e.journal_number}</div></td><td className="px-4 py-3 text-xs"><div>{e.memo}</div><div className="text-muted">{e.account_name}</div></td><td className="px-4 py-3 text-right font-mono">{e.debit_minor ? money(e.debit_minor) : '—'}</td><td className="px-4 py-3 text-right font-mono">{e.credit_minor ? money(e.credit_minor) : '—'}</td></tr>)}</tbody></table></div></section>
  </div>;
}
