import React, {useEffect, useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {Select} from '../../components/common/Select';
import {EvidenceFiles, type EvidenceFileItem} from '../../components/common/EvidenceFiles';

interface ReviewCandidate {
  order_id: number;
  order_number: string;
  order_item_id: number;
  product_id: number;
  product_name: string;
  product_slug: string | null;
  shop_name: string | null;
}
interface DeliveredOrder {
  order_number: string;
  status: string;
}
interface Ticket {
  id: number;
  ticket_number: string;
  category: string;
  subject: string;
  priority: string;
  status: string;
  order_number: string | null;
  last_message_at: string;
  message_count: number;
}
interface Dispute {
  id: number;
  dispute_number: string;
  order_number: string;
  reason_code: string;
  description: string;
  status: string;
  shop_name: string | null;
  seller_reply?: string;
  created_at: string;
  evidence?: EvidenceFileItem[];
}
interface Message {
  id: number;
  sender_type: string;
  body: string;
  created_at: string;
}

function ReviewCandidateCard({item, onSubmitted}: {item: ReviewCandidate; onSubmitted: () => void}) {
  const {addToast} = useStore();
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/account/orders/${encodeURIComponent(item.order_number)}/items/${item.order_item_id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({rating, title, review_text: body}),
      });
      addToast('Your review has been submitted for moderation.');
      onSubmitted();
    } catch (error: any) {
      addToast(error?.message || 'Could not submit review.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-card border border-border bg-bg p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-sm text-heading">{item.product_name}</h3>
          <p className="text-[11px] text-muted">Order {item.order_number}{item.shop_name ? ` · ${item.shop_name}` : ''}</p>
        </div>
        <span className="text-[10px] font-semibold text-primary bg-primary-soft px-2 py-1 rounded-full">Verified purchase</span>
      </div>
      <div className="flex items-center gap-2">
        <label className="text-xs text-muted" htmlFor={`rating-${item.order_item_id}`}>Rating</label>
        <Select id={`rating-${item.order_item_id}`} value={rating} onChange={(event) => setRating(Number(event.target.value))} className="border border-border bg-bg text-heading rounded-btn px-2 py-1 text-sm">
          {[5,4,3,2,1].map((value) => <option key={value} value={value}>{value} / 5</option>)}
        </Select>
      </div>
      <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="Review title (optional)" className="w-full border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading" />
      <textarea value={body} onChange={(event) => setBody(event.target.value)} required minLength={10} maxLength={2000} rows={3} placeholder="Share your experience (at least 10 characters)" className="w-full border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading resize-y" />
      <div className="flex justify-end"><button type="submit" disabled={busy} className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">{busy ? 'Submitting…' : 'Submit review'}</button></div>
    </form>
  );
}

export function AccountTrustTab({deliveredOrders}: {deliveredOrders: DeliveredOrder[]}) {
  const {addToast} = useStore();
  const [candidates, setCandidates] = useState<ReviewCandidate[]>([]);
  const [myReviews, setMyReviews] = useState<any[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [ticketEvidence, setTicketEvidence] = useState<EvidenceFileItem[]>([]);
  const [evidencePolicy, setEvidencePolicy] = useState({enabled: false, maxFileBytes: 10 * 1024 * 1024, maxFilesPerCase: 8, retentionDays: 365});
  const [reply, setReply] = useState('');
  const [newTicket, setNewTicket] = useState({category: 'general', subject: '', message: '', order_number: ''});
  const [newDispute, setNewDispute] = useState({order_number: '', reason_code: 'not_received', description: ''});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [eligible, reviews, ticketRows, disputeRows, policy] = await Promise.all([
        apiFetch<{items: ReviewCandidate[]}>('/api/account/reviews/eligible'),
        apiFetch<{items: any[]}>('/api/account/reviews'),
        apiFetch<{items: Ticket[]}>('/api/account/support/tickets'),
        apiFetch<{items: Dispute[]}>('/api/account/disputes'),
        apiFetch<typeof evidencePolicy>('/api/account/trust/evidence-policy'),
      ]);
      setCandidates(eligible.items || []);
      setMyReviews(reviews.items || []);
      setTickets(ticketRows.items || []);
      setDisputes(disputeRows.items || []);
      setEvidencePolicy(policy);
    } catch (error: any) {
      addToast(error?.message || 'Could not load customer support and review data.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadAll(); }, []);

  const loadMessages = async (ticketId: number) => {
    setSelectedTicketId(ticketId);
    setMessages([]);
    setTicketEvidence([]);
    try {
      const [result, evidence] = await Promise.all([
        apiFetch<{messages: Message[]}>(`/api/account/support/tickets/${ticketId}/messages`),
        apiFetch<{items: EvidenceFileItem[]}>(`/api/account/support/tickets/${ticketId}/evidence`),
      ]);
      setMessages(result.messages || []);
      setTicketEvidence(evidence.items || []);
    } catch (error: any) {
      addToast(error?.message || 'Could not load ticket messages.', 'error');
    }
  };

  const createTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/account/support/tickets', {method: 'POST', body: JSON.stringify(newTicket)});
      setNewTicket({category: 'general', subject: '', message: '', order_number: ''});
      addToast('Support ticket created.');
      await loadAll();
    } catch (error: any) {
      addToast(error?.message || 'Could not create support ticket.', 'error');
    } finally { setBusy(false); }
  };

  const sendReply = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedTicketId || !reply.trim()) return;
    setBusy(true);
    try {
      await apiFetch(`/api/account/support/tickets/${selectedTicketId}/messages`, {method: 'POST', body: JSON.stringify({body: reply})});
      setReply('');
      await loadMessages(selectedTicketId);
      await loadAll();
    } catch (error: any) {
      addToast(error?.message || 'Could not send reply.', 'error');
    } finally { setBusy(false); }
  };

  const createDispute = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/account/disputes', {method: 'POST', body: JSON.stringify(newDispute)});
      setNewDispute({order_number: '', reason_code: 'not_received', description: ''});
      addToast('Dispute submitted for review.');
      await loadAll();
    } catch (error: any) {
      addToast(error?.message || 'Could not submit dispute.', 'error');
    } finally { setBusy(false); }
  };

  if (loading) return <div className="theme-card p-8 text-sm text-muted">Loading your reviews and support requests…</div>;

  return (
    <div className="space-y-7">
      <section className="space-y-3">
        <div><h2 className="font-display text-lg font-bold text-heading">Review purchased items</h2><p className="text-xs text-muted">Only delivered purchases can be reviewed. New reviews may require moderation before appearing publicly.</p></div>
        {candidates.length === 0 ? <div className="theme-card p-5 text-sm text-muted">There are no delivered items waiting for a review.</div> : <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">{candidates.map((item) => <ReviewCandidateCard key={item.order_item_id} item={item} onSubmitted={loadAll} />)}</div>}
        {myReviews.length > 0 && <div className="theme-card overflow-hidden"><div className="px-4 py-3 border-b border-border font-semibold text-sm text-heading">Your submitted reviews</div><div className="divide-y divide-border">{myReviews.map((review) => <div key={review.id} className="p-4 flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-semibold text-heading">{review.product_name || 'Product'}</p><p className="text-xs text-muted mt-1">{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)} · {review.title || review.review_text}</p>{review.seller_response && <p className="mt-2 text-xs text-text">Seller reply: {review.seller_response}</p>}</div><span className="text-[11px] px-2 py-1 rounded-full bg-surface text-muted capitalize">{review.status}</span></div>)}</div></div>}
      </section>

      <section className="space-y-3">
        <div><h2 className="font-display text-lg font-bold text-heading">Customer support</h2><p className="text-xs text-muted">Open a private support ticket and continue the conversation from your account.</p></div>
        <form onSubmit={createTicket} className="theme-card p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select value={newTicket.category} onChange={(e) => setNewTicket({...newTicket, category: e.target.value})} className="border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading"><option value="general">General</option><option value="order">Order</option><option value="payment">Payment</option><option value="delivery">Delivery</option><option value="product">Product</option><option value="seller">Seller</option><option value="account">Account</option><option value="other">Other</option></Select>
            <Select value={newTicket.order_number} onChange={(e) => setNewTicket({...newTicket, order_number: e.target.value})} className="border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading"><option value="">No linked order</option>{deliveredOrders.map((order) => <option key={order.order_number} value={order.order_number}>{order.order_number}</option>)}</Select>
          </div>
          <input required minLength={4} maxLength={140} value={newTicket.subject} onChange={(e) => setNewTicket({...newTicket, subject: e.target.value})} placeholder="What do you need help with?" className="w-full border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading" />
          <textarea required minLength={10} maxLength={5000} rows={3} value={newTicket.message} onChange={(e) => setNewTicket({...newTicket, message: e.target.value})} placeholder="Describe your issue clearly" className="w-full border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading resize-y" />
          <div className="flex justify-end"><button type="submit" disabled={busy} className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">Create ticket</button></div>
        </form>
        {tickets.length > 0 && <div className="grid grid-cols-1 lg:grid-cols-2 gap-3"><div className="theme-card divide-y divide-border">{tickets.map((ticket) => <button type="button" key={ticket.id} onClick={() => loadMessages(ticket.id)} className={`w-full text-left p-4 hover:bg-surface ${selectedTicketId === ticket.id ? 'bg-primary-soft' : ''}`}><div className="flex justify-between gap-3"><span className="font-mono text-xs text-primary">{ticket.ticket_number}</span><span className="text-[10px] text-muted capitalize">{ticket.status.replace('_',' ')}</span></div><p className="text-sm font-semibold text-heading mt-1">{ticket.subject}</p><p className="text-[11px] text-muted mt-1">{ticket.category} · {ticket.message_count} message(s)</p></button>)}</div>{selectedTicketId && <div className="theme-card p-4 space-y-3"><h3 className="font-semibold text-sm text-heading">Ticket conversation</h3><div className="max-h-72 overflow-y-auto space-y-2">{messages.map((message) => <div key={message.id} className={`rounded-btn p-3 text-xs ${message.sender_type === 'customer' ? 'bg-primary-soft' : 'bg-surface'}`}><p className="font-semibold text-heading capitalize mb-1">{message.sender_type}</p><p className="whitespace-pre-wrap">{message.body}</p><p className="text-[10px] text-muted mt-1">{new Date(message.created_at).toLocaleString()}</p></div>)}</div><EvidenceFiles files={ticketEvidence} enabled={evidencePolicy.enabled} uploadUrl={`/api/account/support/tickets/${selectedTicketId}/evidence`} downloadBase="/api/account/trust/evidence" onUploaded={() => selectedTicketId ? loadMessages(selectedTicketId) : Promise.resolve()} />{tickets.find((ticket) => ticket.id === selectedTicketId)?.status !== 'closed' && <form onSubmit={sendReply} className="space-y-2"><textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={2} maxLength={5000} placeholder="Write a reply…" required className="w-full border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading"/><button type="submit" disabled={busy} className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold">Send reply</button></form>}</div>}</div>}
      </section>

      <section className="space-y-3">
        <div><h2 className="font-display text-lg font-bold text-heading">Order disputes</h2><p className="text-xs text-muted">Submit an order dispute within the configured dispute period after delivery.</p></div>
        <form onSubmit={createDispute} className="theme-card p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select required value={newDispute.order_number} onChange={(e) => setNewDispute({...newDispute, order_number: e.target.value})} className="border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading"><option value="">Choose a delivered order</option>{deliveredOrders.map((order) => <option key={order.order_number} value={order.order_number}>{order.order_number}</option>)}</Select>
            <Select value={newDispute.reason_code} onChange={(e) => setNewDispute({...newDispute, reason_code: e.target.value})} className="border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading"><option value="not_received">Not received</option><option value="damaged_item">Damaged item</option><option value="missing_item">Missing item</option><option value="wrong_item">Wrong item</option><option value="quality_issue">Quality issue</option><option value="seller_conduct">Seller conduct</option><option value="other">Other</option></Select>
          </div>
          <textarea required minLength={10} maxLength={3000} rows={3} value={newDispute.description} onChange={(e) => setNewDispute({...newDispute, description: e.target.value})} placeholder="Describe what happened and what outcome you are requesting" className="w-full border border-border rounded-btn px-3 py-2 bg-bg text-sm text-heading resize-y" />
          <div className="flex justify-end"><button type="submit" disabled={busy || !newDispute.order_number} className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">Submit dispute</button></div>
        </form>
        {disputes.length > 0 && <div className="theme-card divide-y divide-border">{disputes.map((dispute) => <div key={dispute.id} className="p-4"><div className="flex flex-wrap justify-between gap-2"><span className="font-mono text-xs text-primary">{dispute.dispute_number}</span><span className="text-[11px] text-muted capitalize">{dispute.status.replace(/_/g, ' ')}</span></div><p className="text-sm font-semibold text-heading mt-1">{dispute.order_number} · {dispute.reason_code.replace(/_/g, ' ')}</p><p className="text-xs text-muted mt-1">{dispute.description}</p>{dispute.seller_reply && <div className="mt-2 rounded-btn bg-surface p-3 text-xs"><strong>Seller response:</strong> {dispute.seller_reply}</div>}<div className="mt-3"><EvidenceFiles files={dispute.evidence || []} enabled={evidencePolicy.enabled} uploadUrl={`/api/account/disputes/${dispute.id}/evidence`} downloadBase="/api/account/trust/evidence" onUploaded={loadAll}/></div></div>)}</div>}
      </section>
    </div>
  );
}
