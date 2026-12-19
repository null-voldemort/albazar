import {useEffect,useState} from 'react';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {Select} from '../../components/common/Select';

type Question={id:number;question_text:string;answer_text:string;status:string;product_name:string;product_slug:string;shop_name:string|null;customer_name:string;created_at:string};
type Report={id:number;target_type:string;target_id:number;reason_code:string;details:string;status:string;admin_note:string;reporter_name:string;reporter_email:string;created_at:string};

export function AdminMarketplaceEngagementPage(){
  const {addToast}=useStore();
  const [tab,setTab]=useState<'questions'|'reports'>('questions');
  const [questions,setQuestions]=useState<Question[]>([]);
  const [reports,setReports]=useState<Report[]>([]);
  const [questionStatus,setQuestionStatus]=useState('pending');
  const [reportStatus,setReportStatus]=useState('open');
  const [busy,setBusy]=useState<number|null>(null);
  const [notes,setNotes]=useState<Record<string,string>>({});

  const load=async()=>{
    try{
      const [q,r]=await Promise.all([
        apiFetch<{items:Question[]}>(`/api/admin/trust/questions?status=${questionStatus}&limit=50`),
        apiFetch<{items:Report[]}>(`/api/admin/trust/reports?status=${reportStatus}&limit=50`),
      ]);
      setQuestions(q.items||[]);setReports(r.items||[]);
    }catch(error:any){addToast(error?.message||'Could not load marketplace moderation queue.','error');}
  };
  useEffect(()=>{void load();},[questionStatus,reportStatus]);
  const moderateQuestion=async(id:number,status:'published'|'rejected'|'hidden')=>{
    setBusy(id);
    try{await apiFetch(`/api/admin/trust/questions/${id}`,{method:'PATCH',body:JSON.stringify({status,admin_note:notes[`q:${id}`]||''})});addToast(`Question ${status}.`,'success');await load();}
    catch(error:any){addToast(error?.message||'Could not update question.','error');}
    finally{setBusy(null);}
  };
  const reviewReport=async(id:number,status:'reviewing'|'resolved'|'rejected'|'open')=>{
    setBusy(id);
    try{await apiFetch(`/api/admin/trust/reports/${id}`,{method:'PATCH',body:JSON.stringify({status,admin_note:notes[`r:${id}`]||''})});addToast('Report status updated.','success');await load();}
    catch(error:any){addToast(error?.message||'Could not update report.','error');}
    finally{setBusy(null);}
  };
  return <div className="space-y-6 max-w-6xl">
    <header><h1 className="font-display text-2xl font-bold text-heading">Marketplace Engagement</h1><p className="text-sm text-muted mt-1">Moderate product questions and review customer reports with an auditable decision.</p></header>
    <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>setTab('questions')} className={`rounded-btn px-4 py-2 text-xs font-semibold ${tab==='questions'?'bg-primary text-primary-contrast':'border border-border text-text'}`}>Product questions</button><button type="button" onClick={()=>setTab('reports')} className={`rounded-btn px-4 py-2 text-xs font-semibold ${tab==='reports'?'bg-primary text-primary-contrast':'border border-border text-text'}`}>Abuse reports</button></div>
    {tab==='questions'?<section className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-heading">Question moderation</h2><Select value={questionStatus} onChange={(e)=>setQuestionStatus(e.target.value)} className="rounded-btn border border-border bg-bg px-3 py-2 text-xs"><option value="pending">Pending</option><option value="published">Published</option><option value="rejected">Rejected</option><option value="hidden">Hidden</option><option value="all">All</option></Select></div>{questions.map(q=><article key={q.id} className="theme-card p-4 space-y-3"><div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-semibold text-heading text-sm">{q.product_name}</h3><p className="text-[11px] text-muted">{q.shop_name||'Shop'} · {q.customer_name} · {new Date(q.created_at).toLocaleString()}</p></div><span className="rounded-full bg-surface px-2 py-1 text-[11px] capitalize">{q.status}</span></div><p className="text-sm whitespace-pre-wrap text-text">{q.question_text}</p>{q.answer_text&&<p className="text-xs text-muted">Seller answer: {q.answer_text}</p>}<textarea value={notes[`q:${q.id}`]||''} onChange={(e)=>setNotes({...notes,[`q:${q.id}`]:e.target.value})} rows={2} maxLength={1000} placeholder="Private moderation note (optional)" className="w-full rounded-btn border border-border bg-bg px-3 py-2 text-xs text-heading"/><div className="flex flex-wrap gap-2">{q.status==='pending'&&<><button type="button" disabled={busy===q.id} onClick={()=>moderateQuestion(q.id,'published')} className="rounded-btn bg-primary px-3 py-2 text-xs font-semibold text-primary-contrast">Publish</button><button type="button" disabled={busy===q.id} onClick={()=>moderateQuestion(q.id,'rejected')} className="rounded-btn border border-border px-3 py-2 text-xs">Reject</button></>}{q.status==='published'&&<button type="button" disabled={busy===q.id} onClick={()=>moderateQuestion(q.id,'hidden')} className="rounded-btn border border-border px-3 py-2 text-xs">Hide</button>}{q.status==='hidden'&&<button type="button" disabled={busy===q.id} onClick={()=>moderateQuestion(q.id,'published')} className="rounded-btn bg-primary px-3 py-2 text-xs font-semibold text-primary-contrast">Restore</button>}</div></article>)}{questions.length===0&&<div className="theme-card p-8 text-center text-sm text-muted">No questions in this filter.</div>}</section>:<section className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-heading">Customer reports</h2><Select value={reportStatus} onChange={(e)=>setReportStatus(e.target.value)} className="rounded-btn border border-border bg-bg px-3 py-2 text-xs"><option value="open">Open</option><option value="reviewing">Reviewing</option><option value="resolved">Resolved</option><option value="rejected">Rejected</option><option value="all">All</option></Select></div>{reports.map(r=><article key={r.id} className="theme-card p-4 space-y-3"><div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-semibold text-heading text-sm capitalize">{r.target_type} #{r.target_id} · {r.reason_code.replace(/_/g,' ')}</h3><p className="text-[11px] text-muted">Reported by {r.reporter_name} ({r.reporter_email}) · {new Date(r.created_at).toLocaleString()}</p></div><span className="rounded-full bg-surface px-2 py-1 text-[11px] capitalize">{r.status}</span></div><p className="text-sm text-text whitespace-pre-wrap">{r.details||'No additional details supplied.'}</p><textarea value={notes[`r:${r.id}`]??r.admin_note??''} onChange={(e)=>setNotes({...notes,[`r:${r.id}`]:e.target.value})} rows={2} maxLength={2000} placeholder="Private review note" className="w-full rounded-btn border border-border bg-bg px-3 py-2 text-xs text-heading"/><div className="flex flex-wrap gap-2">{r.status==='open'&&<button type="button" disabled={busy===r.id} onClick={()=>reviewReport(r.id,'reviewing')} className="rounded-btn border border-border px-3 py-2 text-xs">Mark reviewing</button>}{r.status==='reviewing'&&<button type="button" disabled={busy===r.id} onClick={()=>reviewReport(r.id,'open')} className="rounded-btn border border-border px-3 py-2 text-xs">Reopen</button>}{(r.status==='open'||r.status==='reviewing')&&<><button type="button" disabled={busy===r.id} onClick={()=>reviewReport(r.id,'resolved')} className="rounded-btn bg-primary px-3 py-2 text-xs font-semibold text-primary-contrast">Resolve</button><button type="button" disabled={busy===r.id} onClick={()=>reviewReport(r.id,'rejected')} className="rounded-btn border border-border px-3 py-2 text-xs text-rose-600">Reject</button></>}</div></article>)}{reports.length===0&&<div className="theme-card p-8 text-center text-sm text-muted">No customer reports in this filter.</div>}</section>}
  </div>;
}
