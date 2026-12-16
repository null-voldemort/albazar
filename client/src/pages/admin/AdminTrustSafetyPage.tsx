import {AlertTriangle, MessageSquare, RefreshCw, ShieldAlert, Star} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {Select} from '../../components/common/Select';
import {EvidenceFiles} from '../../components/common/EvidenceFiles';

function parseDetails(value: string | null | undefined): unknown {
  if (!value) return {};
  try { return JSON.parse(value); } catch { return {unparsed_details: value}; }
}

 type TrustTab = 'reviews' | 'support' | 'disputes' | 'risk';
interface Overview {
  reviews: {pending: number; published: number; total: number};
  support: {open: number; urgent: number; total: number};
  disputes: {open: number; total: number};
  risk: {open: number; critical: number; total: number};
}

export function AdminTrustSafetyPage() {
  const {addToast} = useStore();
  const [tab, setTab] = useState<TrustTab>('reviews');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [assignees, setAssignees] = useState<Array<{id: number; name: string}>>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedTicket, setSelectedTicket] = useState<number | null>(null);
  const [ticketDetail, setTicketDetail] = useState<any>(null);
  const [reply, setReply] = useState('');
  const [internalOnly, setInternalOnly] = useState(false);
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});
  const [disputeNotes, setDisputeNotes] = useState<Record<number, string>>({});
  const [evidencePolicy, setEvidencePolicy] = useState({enabled: false});
  const [riskDraft, setRiskDraft] = useState({severity: 'medium', entity_type: 'user', entity_id: '', user_id: '', order_id: '', signal_code: 'manual_review', details: ''});

  const loadAssignees = async () => {
    try { const [result, policy] = await Promise.all([apiFetch<{items: Array<{id: number; name: string}>}>('/api/admin/trust/assignees'), apiFetch<{enabled: boolean}>('/api/admin/trust/evidence-policy')]); setAssignees(result.items || []); setEvidencePolicy(policy); }
    catch (error: any) { addToast(error?.message || 'Could not load support assignees.', 'error'); }
  };

  const loadOverview = async () => {
    try { setOverview(await apiFetch<Overview>('/api/admin/trust/overview')); } catch (error: any) { addToast(error?.message || 'Could not load trust overview.', 'error'); }
  };

  const loadRows = async () => {
    setLoading(true);
    try {
      const path = tab === 'reviews' ? `/api/admin/trust/reviews?status=${statusFilter}`
        : tab === 'support' ? `/api/admin/trust/tickets?status=${statusFilter}`
        : tab === 'disputes' ? `/api/admin/trust/disputes?status=${statusFilter}`
        : `/api/admin/trust/risk-flags?status=${statusFilter}`;
      const result = await apiFetch<{items: any[]}>(path);
      setRows(result.items || []);
    } catch (error: any) { addToast(error?.message || 'Could not load records.', 'error'); setRows([]); }
    finally { setLoading(false); }
  };

  useEffect(() => { void loadOverview(); void loadAssignees(); }, []);
  useEffect(() => { setSelectedTicket(null); setTicketDetail(null); void loadRows(); }, [tab, statusFilter]);

  const moderateReview = async (id: number, status: string) => {
    try {
      await apiFetch(`/api/admin/trust/reviews/${id}`, {method: 'PATCH', body: JSON.stringify({status, admin_note: reviewNotes[id] || ''})});
      setReviewNotes((current) => ({...current, [id]: ''}));
      addToast(`Review ${status}.`);
      await Promise.all([loadRows(), loadOverview()]);
    } catch (error: any) { addToast(error?.message || 'Could not moderate review.', 'error'); }
  };

  const openTicket = async (id: number) => {
    setSelectedTicket(id);
    setTicketDetail(null);
    try { setTicketDetail(await apiFetch(`/api/admin/trust/tickets/${id}/messages`)); }
    catch (error: any) { addToast(error?.message || 'Could not load ticket conversation.', 'error'); }
  };

  const updateTicket = async (id: number, patch: {status?: string; priority?: string; assigned_admin_id?: number | null}) => {
    try {
      const note = patch.status ? `Status changed to ${patch.status}` : 'Ticket assignment or priority updated.';
      await apiFetch(`/api/admin/trust/tickets/${id}`, {method: 'PATCH', body: JSON.stringify({...patch, note})});
      addToast('Ticket updated.');
      await Promise.all([loadRows(), loadOverview()]);
      if (selectedTicket === id) await openTicket(id);
    } catch (error: any) { addToast(error?.message || 'Ticket update failed.', 'error'); }
  };

  const sendTicketMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedTicket || !reply.trim()) return;
    try {
      await apiFetch(`/api/admin/trust/tickets/${selectedTicket}/messages`, {method: 'POST', body: JSON.stringify({body: reply, internal_only: internalOnly})});
      setReply('');
      await openTicket(selectedTicket);
      await loadRows();
      addToast(internalOnly ? 'Internal note saved.' : 'Customer reply sent.');
    } catch (error: any) { addToast(error?.message || 'Could not save support message.', 'error'); }
  };

  const updateDispute = async (id: number, status: string) => {
    try {
      await apiFetch(`/api/admin/trust/disputes/${id}`, {method: 'PATCH', body: JSON.stringify({status, resolution_note: disputeNotes[id] || ''})});
      setDisputeNotes((current) => ({...current, [id]: ''}));
      addToast('Dispute status updated.');
      await Promise.all([loadRows(), loadOverview()]);
    } catch (error: any) { addToast(error?.message || 'Dispute update failed.', 'error'); }
  };

  const updateRisk = async (id: number, status: string) => {
    const note = window.prompt('Add a review note for the audit record:', '') ?? null;
    if (note === null) return;
    try {
      await apiFetch(`/api/admin/trust/risk-flags/${id}`, {method: 'PATCH', body: JSON.stringify({status, review_note: note})});
      addToast('Risk record updated.');
      await Promise.all([loadRows(), loadOverview()]);
    } catch (error: any) { addToast(error?.message || 'Risk review failed.', 'error'); }
  };

  const createRisk = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await apiFetch('/api/admin/trust/risk-flags', {method: 'POST', body: JSON.stringify({
        ...riskDraft,
        user_id: riskDraft.user_id ? Number(riskDraft.user_id) : null,
        order_id: riskDraft.order_id ? Number(riskDraft.order_id) : null,
      })});
      setRiskDraft({...riskDraft, entity_id: '', user_id: '', order_id: '', details: ''});
      addToast('Risk review record created.');
      await Promise.all([loadRows(), loadOverview()]);
    } catch (error: any) { addToast(error?.message || 'Could not create risk record.', 'error'); }
  };

  const tabs: Array<{id: TrustTab; label: string; count: number; icon: React.ElementType}> = [
    {id: 'reviews', label: 'Reviews', count: overview?.reviews.pending || 0, icon: Star},
    {id: 'support', label: 'Support', count: overview?.support.open || 0, icon: MessageSquare},
    {id: 'disputes', label: 'Disputes', count: overview?.disputes.open || 0, icon: AlertTriangle},
    {id: 'risk', label: 'Risk Review', count: overview?.risk.open || 0, icon: ShieldAlert},
  ];

  const filters: Record<TrustTab, Array<[string, string]>> = {
    reviews: [['pending','Pending'],['published','Published'],['rejected','Rejected'],['hidden','Hidden'],['all','All']],
    support: [['all','All'],['open','Open'],['in_progress','In progress'],['waiting_customer','Waiting customer'],['resolved','Resolved'],['closed','Closed']],
    disputes: [['all','All'],['open','Open'],['under_review','Under review'],['awaiting_customer','Awaiting customer'],['awaiting_seller','Awaiting seller'],['resolved_customer','Resolved for customer'],['resolved_seller','Resolved for seller'],['rejected','Rejected']],
    risk: [['open','Open'],['reviewing','Reviewing'],['confirmed','Confirmed'],['cleared','Cleared'],['all','All']],
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="font-display text-2xl font-bold text-heading">Trust & Safety</h1><p className="text-sm text-muted mt-1">Moderate customer feedback, handle cases and review risk signals. Risk signals never block accounts automatically. Evidence files are privately stored and malware-scanned when enabled.</p></div>
        <button type="button" onClick={() => {void loadOverview(); void loadRows();}} className="inline-flex items-center gap-2 px-3 py-2 rounded-btn border border-border bg-bg text-xs font-semibold text-heading"><RefreshCw className="w-3.5 h-3.5"/>Refresh</button>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {tabs.map(({id, label, count, icon: Icon}) => <button key={id} type="button" onClick={() => {setTab(id); setStatusFilter(id === 'reviews' || id === 'risk' ? (id === 'reviews' ? 'pending' : 'open') : 'all');}} className={`theme-card p-4 text-left ${tab === id ? 'border-primary ring-1 ring-primary' : ''}`}><div className="flex items-center justify-between gap-2"><Icon className="w-5 h-5 text-primary"/><span className="text-[10px] text-muted">{label}</span></div><p className="font-mono text-2xl font-bold text-heading mt-2">{count}</p><p className="text-[11px] text-muted">Needs attention / active</p></button>)}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 overflow-x-auto">{tabs.map(({id,label}) => <button key={id} type="button" onClick={() => {setTab(id); setStatusFilter(id === 'reviews' ? 'pending' : id === 'risk' ? 'open' : 'all');}} className={`px-3 py-2 rounded-btn text-xs font-semibold whitespace-nowrap ${tab === id ? 'bg-primary text-primary-contrast' : 'bg-surface text-muted'}`}>{label}</button>)}</div>
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="border border-border bg-bg text-heading rounded-btn px-3 py-2 text-xs">{filters[tab].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</Select>
      </div>

      {loading ? <div className="theme-card p-8 text-center text-sm text-muted">Loading records…</div> : tab === 'reviews' ? (
        <div className="theme-card overflow-hidden"><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="p-3 text-left">Customer / Order</th><th className="p-3 text-left">Product / Seller</th><th className="p-3 text-left">Review</th><th className="p-3 text-left">Rating</th><th className="p-3 text-right">Moderation</th></tr></thead><tbody className="divide-y divide-border">{rows.map((row) => <tr key={row.id}><td className="p-3 align-top"><p className="font-semibold text-heading">{row.customer_name}</p><p className="text-[11px] text-muted">{row.order_number}</p></td><td className="p-3 align-top"><p className="font-medium text-heading">{row.product_name}</p><p className="text-[11px] text-muted">{row.shop_name || 'Store'}</p></td><td className="p-3 align-top max-w-md"><p className="font-semibold text-heading">{row.title || 'Customer review'}</p><p className="text-xs text-text whitespace-pre-wrap">{row.review_text}</p></td><td className="p-3 align-top text-amber-500 whitespace-nowrap">{'★'.repeat(row.rating)}{'☆'.repeat(5-row.rating)}</td><td className="p-3 align-top text-right"><div className="space-y-2 min-w-36"><input aria-label="Private moderation note" value={reviewNotes[row.id] ?? row.admin_note ?? ''} onChange={(e) => setReviewNotes((current) => ({...current,[row.id]:e.target.value}))} maxLength={1000} placeholder="Private moderation note" className="w-full border border-border rounded px-2 py-1 bg-bg text-xs text-heading"/><div className="flex flex-wrap justify-end gap-1">{row.status === 'pending' && <button type="button" onClick={() => moderateReview(row.id,'published')} className="px-2 py-1 rounded bg-emerald-600 text-white text-[10px]">Publish</button>}{row.status === 'pending' && <button type="button" onClick={() => moderateReview(row.id,'rejected')} className="px-2 py-1 rounded bg-rose-600 text-white text-[10px]">Reject</button>}{row.status === 'published' && <button type="button" onClick={() => moderateReview(row.id,'hidden')} className="px-2 py-1 rounded bg-surface text-heading text-[10px] border border-border">Hide</button>}{row.status === 'hidden' && <button type="button" onClick={() => moderateReview(row.id,'published')} className="px-2 py-1 rounded bg-emerald-600 text-white text-[10px]">Republish</button>}</div><p className="text-[10px] text-muted mt-1 capitalize">{row.status}</p></div></td></tr>)}{rows.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-sm text-muted">No reviews in this view.</td></tr>}</tbody></table></div></div>
      ) : tab === 'support' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start"><div className="theme-card divide-y divide-border overflow-hidden">{rows.map((row) => <div key={row.id} className={`p-4 ${selectedTicket === row.id ? 'bg-primary-soft' : ''}`}><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-xs text-primary">{row.ticket_number}</p><p className="font-semibold text-sm text-heading mt-1">{row.subject}</p><p className="text-[11px] text-muted">{row.customer_name} · {row.customer_email || row.customer_phone || 'Customer'}{row.order_number ? ` · ${row.order_number}` : ''}</p></div><span className="text-[10px] text-muted uppercase">{row.priority}</span></div><div className="flex flex-wrap items-center gap-2 mt-3"><Select aria-label="Ticket status" value={row.status} onChange={(e) => updateTicket(row.id,{status:e.target.value})} className="border border-border rounded px-2 py-1 bg-bg text-xs text-heading"><option value="open">Open</option><option value="in_progress">In progress</option><option value="waiting_customer">Waiting customer</option><option value="resolved">Resolved</option><option value="closed">Closed</option></Select><Select aria-label="Ticket priority" value={row.priority} onChange={(e) => updateTicket(row.id,{priority:e.target.value})} className="border border-border rounded px-2 py-1 bg-bg text-xs text-heading"><option value="normal">Normal priority</option><option value="high">High priority</option><option value="urgent">Urgent priority</option></Select><Select aria-label="Ticket assignee" value={row.assigned_admin_id ?? ''} onChange={(e) => updateTicket(row.id,{assigned_admin_id:e.target.value ? Number(e.target.value) : null})} className="border border-border rounded px-2 py-1 bg-bg text-xs text-heading"><option value="">Unassigned</option>{assignees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</Select><button type="button" onClick={() => openTicket(row.id)} className="px-3 py-1.5 rounded-btn border border-border text-xs font-semibold">Open conversation</button></div></div>)}{rows.length === 0 && <p className="p-8 text-center text-sm text-muted">No support tickets.</p>}</div>
          <div className="theme-card p-4 space-y-3">{ticketDetail ? <><div><p className="font-semibold text-heading">{ticketDetail.ticket.ticket_number} · {ticketDetail.ticket.subject}</p><p className="text-xs text-muted">Internal notes are hidden from customers.</p></div><div className="max-h-[430px] overflow-y-auto space-y-2">{ticketDetail.messages.map((message: any) => <div key={message.id} className={`rounded-btn p-3 text-xs ${message.is_internal ? 'bg-amber-50 text-amber-950' : message.sender_type === 'customer' ? 'bg-primary-soft text-text' : 'bg-surface text-text'}`}><div className="flex justify-between gap-2"><strong className="capitalize">{message.sender_type}{message.is_internal ? ' · internal' : ''}</strong><span className="text-[10px] opacity-70">{new Date(message.created_at).toLocaleString()}</span></div><p className="whitespace-pre-wrap mt-1">{message.body}</p></div>)}</div><EvidenceFiles files={ticketDetail.evidence || []} enabled={evidencePolicy.enabled} uploadUrl={`/api/admin/trust/tickets/${selectedTicket}/evidence`} downloadBase="/api/admin/trust/evidence" onUploaded={() => selectedTicket ? openTicket(selectedTicket) : Promise.resolve()} title="Case evidence"/><form onSubmit={sendTicketMessage} className="space-y-2"><textarea value={reply} onChange={(e) => setReply(e.target.value)} required maxLength={5000} rows={3} placeholder="Reply to customer or add an internal note" className="w-full border border-border rounded-btn bg-bg text-heading px-3 py-2 text-sm"/><label className="inline-flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={internalOnly} onChange={(e) => setInternalOnly(e.target.checked)}/> Internal note (not visible to customer)</label><div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold">{internalOnly ? 'Save internal note' : 'Send customer reply'}</button></div></form></> : <p className="text-sm text-muted">Choose a ticket to view the conversation and reply.</p>}</div>
        </div>
      ) : tab === 'disputes' ? (
        <div className="theme-card overflow-hidden"><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-surface text-xs text-muted"><tr><th className="p-3 text-left">Dispute / Customer</th><th className="p-3 text-left">Order / Shop</th><th className="p-3 text-left">Issue</th><th className="p-3 text-left">Seller response</th><th className="p-3 text-right">Status</th></tr></thead><tbody className="divide-y divide-border">{rows.map((row) => <tr key={row.id}><td className="p-3 align-top"><p className="font-mono text-xs text-primary">{row.dispute_number}</p><p className="text-xs text-heading mt-1">{row.customer_name}</p></td><td className="p-3 align-top"><p className="text-xs font-semibold text-heading">{row.order_number}</p><p className="text-[11px] text-muted">{row.shop_name || 'Store'}</p></td><td className="p-3 align-top"><p className="text-xs font-semibold text-heading capitalize">{row.reason_code.replaceAll('_',' ')}</p><p className="text-xs text-text max-w-sm whitespace-pre-wrap">{row.description}</p></td><td className="p-3 align-top text-xs max-w-xs">{row.seller_reply || 'No seller response yet'}<div className="mt-2"><EvidenceFiles files={row.evidence || []} enabled={evidencePolicy.enabled} uploadUrl={`/api/admin/trust/disputes/${row.id}/evidence`} downloadBase="/api/admin/trust/evidence" onUploaded={loadRows} title="Case evidence"/></div></td><td className="p-3 align-top text-right"><div className="space-y-2 min-w-40"><textarea aria-label="Private resolution note" value={disputeNotes[row.id] ?? row.resolution_note ?? ''} onChange={(e) => setDisputeNotes((current) => ({...current,[row.id]:e.target.value}))} maxLength={2000} rows={2} placeholder="Private resolution note" className="w-full border border-border rounded px-2 py-1 bg-bg text-xs text-heading"/><Select value={row.status} onChange={(e) => updateDispute(row.id,e.target.value)} className="border border-border rounded px-2 py-1 bg-bg text-xs text-heading"><option value={row.status}>{row.status.replaceAll('_',' ')}</option>{['under_review','awaiting_customer','awaiting_seller','resolved_customer','resolved_seller','rejected'].filter((s) => s !== row.status).map((s) => <option key={s} value={s}>{s.replaceAll('_',' ')}</option>)}</Select></div></td></tr>)}{rows.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-sm text-muted">No disputes in this view.</td></tr>}</tbody></table></div></div>
      ) : (
        <div className="space-y-4"><form onSubmit={createRisk} className="theme-card p-4 space-y-3"><div><h2 className="font-semibold text-heading text-sm">Create manual risk record</h2><p className="text-xs text-muted">Record evidence for review. This does not block or suspend an account.</p></div><div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><Select value={riskDraft.severity} onChange={(e) => setRiskDraft({...riskDraft,severity:e.target.value})} className="border border-border rounded-btn px-3 py-2 bg-bg text-heading text-xs"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></Select><Select value={riskDraft.entity_type} onChange={(e) => setRiskDraft({...riskDraft,entity_type:e.target.value})} className="border border-border rounded-btn px-3 py-2 bg-bg text-heading text-xs"><option value="user">User</option><option value="order">Order</option><option value="seller">Seller</option><option value="phone">Phone</option></Select><input required value={riskDraft.entity_id} onChange={(e) => setRiskDraft({...riskDraft,entity_id:e.target.value})} placeholder="Entity ID / phone" className="border border-border rounded-btn px-3 py-2 bg-bg text-heading text-xs"/></div><div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><input value={riskDraft.signal_code} onChange={(e) => setRiskDraft({...riskDraft,signal_code:e.target.value})} placeholder="Signal code" className="border border-border rounded-btn px-3 py-2 bg-bg text-heading text-xs"/><input value={riskDraft.user_id} onChange={(e) => setRiskDraft({...riskDraft,user_id:e.target.value})} placeholder="Optional user ID" className="border border-border rounded-btn px-3 py-2 bg-bg text-heading text-xs"/><input value={riskDraft.order_id} onChange={(e) => setRiskDraft({...riskDraft,order_id:e.target.value})} placeholder="Optional order ID" className="border border-border rounded-btn px-3 py-2 bg-bg text-heading text-xs"/></div><div className="flex flex-wrap items-center gap-3"><input required value={riskDraft.details} onChange={(e) => setRiskDraft({...riskDraft,details:e.target.value})} placeholder="Evidence summary" className="flex-1 min-w-[220px] border border-border rounded-btn px-3 py-2 bg-bg text-heading text-xs"/><button type="submit" className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold">Create record</button></div></form>
          <div className="theme-card divide-y divide-border">{rows.map((row) => <div key={row.id} className="p-4 flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><span className="font-mono text-xs text-primary">#{row.id} · {row.signal_code}</span><span className={`text-[10px] uppercase font-semibold ${row.severity === 'critical' || row.severity === 'high' ? 'text-rose-600' : 'text-amber-600'}`}>{row.severity}</span></div><p className="text-sm font-semibold text-heading mt-1">{row.entity_type === 'phone' ? `Protected phone token: ${String(row.entity_id || '').slice(0,12)}…` : `${row.entity_type}: ${row.entity_id}` }</p><p className="text-xs text-muted">{row.user_name || ''} {row.order_number ? `· ${row.order_number}` : ''} · {row.source}</p><pre className="text-[11px] text-text mt-2 whitespace-pre-wrap break-words">{JSON.stringify(parseDetails(row.details_json), null, 2)}</pre>{row.review_note && <p className="text-xs text-muted mt-2">Review note: {row.review_note}</p>}</div><div className="flex flex-wrap gap-1"><button type="button" onClick={() => updateRisk(row.id,'reviewing')} className="px-2 py-1 rounded bg-surface border border-border text-[10px]">Review</button><button type="button" onClick={() => updateRisk(row.id,'cleared')} className="px-2 py-1 rounded bg-emerald-600 text-white text-[10px]">Clear</button><button type="button" onClick={() => updateRisk(row.id,'confirmed')} className="px-2 py-1 rounded bg-rose-600 text-white text-[10px]">Confirm</button></div></div>)}{rows.length === 0 && <p className="p-8 text-center text-sm text-muted">No risk records in this view.</p>}</div>
        </div>
      )}
    </div>
  );
}
