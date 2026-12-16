import {useEffect, useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {EvidenceFiles} from '../../components/common/EvidenceFiles';

export function SellerTrustPage() {
  const {addToast} = useStore();
  const [tab, setTab] = useState<'reviews' | 'questions' | 'disputes'>('reviews');
  const [reviews, setReviews] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [questions, setQuestions] = useState<any[]>([]);
  const [responses, setResponses] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [evidencePolicy, setEvidencePolicy] = useState({enabled: false});

  const load = async () => {
    try {
      const [reviewRows, disputeRows, questionRows, policy] = await Promise.all([
        apiFetch<{items: any[]}>('/api/seller/reviews'),
        apiFetch<{items: any[]}>('/api/seller/disputes'),
        apiFetch<{items: any[]}>('/api/seller/questions'),
        apiFetch<{enabled: boolean}>('/api/seller/trust/evidence-policy'),
      ]);
      setReviews(reviewRows.items || []);
      setDisputes(disputeRows.items || []);
      setQuestions(questionRows.items || []);
      setEvidencePolicy(policy);
    } catch (error: any) { addToast(error?.message || 'Could not load seller feedback and disputes.', 'error'); }
  };

  useEffect(() => { void load(); }, []);

  const submitResponse = async (type: 'review' | 'dispute' | 'question', id: number) => {
    const value = responses[id]?.trim();
    if (!value) return;
    setBusyId(id);
    try {
      const path = type === 'review' ? `/api/seller/reviews/${id}/response` : type === 'dispute' ? `/api/seller/disputes/${id}/reply` : `/api/seller/questions/${id}/answer`;
      const body = type === 'review' ? {seller_response: value} : type === 'dispute' ? {seller_reply: value} : {answer: value};
      await apiFetch(path, {method: 'POST', body: JSON.stringify(body)});
      setResponses((current) => ({...current, [id]: ''}));
      addToast('Response recorded.');
      await load();
    } catch (error: any) { addToast(error?.message || 'Could not record response.', 'error'); }
    finally { setBusyId(null); }
  };

  return (
    <div className="space-y-6">
      <div><h1 className="font-display text-2xl font-bold text-heading">Customer Feedback & Questions</h1><p className="text-sm text-muted mt-1">Respond to published reviews, product questions and order disputes.</p></div>
      <div className="flex flex-wrap gap-1 bg-surface-alt p-1 rounded-btn w-fit"><button type="button" onClick={() => setTab('reviews')} className={`px-4 py-2 rounded-btn text-xs font-semibold ${tab === 'reviews' ? 'bg-bg text-heading shadow-xs' : 'text-muted'}`}>Reviews ({reviews.length})</button><button type="button" onClick={() => setTab('questions')} className={`px-4 py-2 rounded-btn text-xs font-semibold ${tab === 'questions' ? 'bg-bg text-heading shadow-xs' : 'text-muted'}`}>Questions ({questions.length})</button><button type="button" onClick={() => setTab('disputes')} className={`px-4 py-2 rounded-btn text-xs font-semibold ${tab === 'disputes' ? 'bg-bg text-heading shadow-xs' : 'text-muted'}`}>Disputes ({disputes.length})</button></div>

      {tab === 'reviews' ? <div className="space-y-3">{reviews.map((review) => <article key={review.id} className="theme-card p-4 space-y-3"><div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-semibold text-heading text-sm">{review.product_name}</h2><p className="text-[11px] text-muted">Order {review.order_number} · {review.customer_name}</p></div><span className="text-amber-500">{'★'.repeat(review.rating)}{'☆'.repeat(5-review.rating)}</span></div>{review.title && <p className="font-semibold text-sm text-heading">{review.title}</p>}<p className="text-sm text-text whitespace-pre-wrap">{review.review_text}</p>{review.seller_response ? <div className="rounded-btn bg-surface p-3 text-xs"><strong>Published response:</strong> {review.seller_response}</div> : <div className="space-y-2"><textarea value={responses[review.id] || ''} onChange={(e) => setResponses({...responses,[review.id]:e.target.value})} rows={2} maxLength={1500} placeholder="Write a respectful public response (10–1,500 characters)" className="w-full border border-border rounded-btn px-3 py-2 bg-bg text-heading text-sm"/><div className="flex justify-end"><button type="button" disabled={busyId === review.id || (responses[review.id] || '').trim().length < 10} onClick={() => submitResponse('review',review.id)} className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">{busyId === review.id ? 'Saving…' : 'Publish response'}</button></div></div>}</article>)}{reviews.length === 0 && <div className="theme-card p-8 text-center text-sm text-muted">No published customer reviews for your shop yet.</div>}</div> : tab === 'questions' ? <div className="space-y-3">{questions.map((question)=><article key={question.id} className="theme-card p-4 space-y-3"><div><h2 className="font-semibold text-sm text-heading">{question.product_name}</h2><p className="text-[11px] text-muted">Asked by {question.customer_name} · {new Date(question.created_at).toLocaleDateString()}</p></div><p className="text-sm text-text whitespace-pre-wrap">{question.question_text}</p><div className="space-y-2"><textarea value={responses[question.id] || ''} onChange={(e)=>setResponses({...responses,[question.id]:e.target.value})} rows={3} maxLength={2000} minLength={10} placeholder="Write a helpful answer (10–2,000 characters)" className="w-full border border-border rounded-btn px-3 py-2 bg-bg text-heading text-sm"/><div className="flex justify-end"><button type="button" disabled={busyId===question.id || (responses[question.id] || '').trim().length<10} onClick={()=>submitResponse('question',question.id)} className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">{busyId===question.id?'Saving…':'Publish answer'}</button></div></div></article>)}{questions.length===0 && <div className="theme-card p-8 text-center text-sm text-muted">No unanswered product questions for your shop.</div>}</div> : <div className="space-y-3">{disputes.map((dispute) => <article key={dispute.id} className="theme-card p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-mono text-xs text-primary">{dispute.dispute_number}</p><h2 className="font-semibold text-sm text-heading mt-1">Order {dispute.order_number}</h2><p className="text-[11px] text-muted">Customer: {dispute.customer_name}</p></div><span className="text-[11px] bg-surface px-2 py-1 rounded-full capitalize text-muted">{dispute.status.replace(/_/g,' ')}</span></div><p className="text-xs font-semibold text-heading capitalize">{dispute.reason_code.replace(/_/g,' ')}</p><p className="text-sm text-text whitespace-pre-wrap">{dispute.description}</p><EvidenceFiles files={dispute.evidence || []} enabled={evidencePolicy.enabled} uploadUrl={['open','under_review','awaiting_seller'].includes(dispute.status) ? `/api/seller/disputes/${dispute.id}/evidence` : undefined} downloadBase="/api/seller/trust/evidence" onUploaded={load}/><div>{dispute.seller_reply ? <div className="rounded-btn bg-surface p-3 text-xs"><strong>Your recorded response:</strong> {dispute.seller_reply}</div> : ['open','under_review','awaiting_seller'].includes(dispute.status) ? <div className="space-y-2"><textarea value={responses[dispute.id] || ''} onChange={(e) => setResponses({...responses,[dispute.id]:e.target.value})} rows={3} maxLength={2000} placeholder="Provide your response and any relevant details" className="w-full border border-border rounded-btn px-3 py-2 bg-bg text-heading text-sm"/><div className="flex justify-end"><button type="button" disabled={busyId === dispute.id || (responses[dispute.id] || '').trim().length < 10} onClick={() => submitResponse('dispute',dispute.id)} className="px-4 py-2 rounded-btn bg-primary text-primary-contrast text-xs font-semibold disabled:opacity-50">{busyId === dispute.id ? 'Submitting…' : 'Submit response'}</button></div></div> : <p className="text-xs text-muted">This dispute is no longer accepting seller responses.</p>}</div></article>)}{disputes.length === 0 && <div className="theme-card p-8 text-center text-sm text-muted">No disputes are assigned to your shop.</div>}</div>}
    </div>
  );
}
