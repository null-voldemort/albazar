import {BellRing, Heart, MessageCircle, RefreshCw, Save, Settings2, Trash2} from 'lucide-react';
import React, {useEffect, useMemo, useState} from 'react';
import {Link} from 'react-router-dom';
import {useCart} from '../../context/CartContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney} from '../../lib/format';

type WishlistItem = {id:number;product_id:number;name:string;slug:string;price:number;discount_price:number|null;stock_quantity:number;image_url:string|null;shop_name:string|null};
type SavedCart = {id:number;title:string;item_count:number;created_at:string;items:Array<{product_id:number|null;product_name:string;quantity:number;unit_price_minor:number}>};
type ProductAlert = {id:number;product_id:number;alert_type:string;target_price_minor:number|null;status:string;product_name:string|null;product_slug:string|null};
type CustomerQuestion = {id:number;question_text:string;status:string;answer_text:string;created_at:string;answered_at:string|null;product_name:string;product_slug:string};
type Preferences = Record<string, boolean | number>;

const preferenceFields = [
  ['order_updates_email','Order updates by email'],
  ['order_updates_sms','Order updates by SMS'],
  ['product_alerts_email','Price and stock alerts by email'],
  ['product_alerts_sms','Price and stock alerts by SMS'],
  ['support_updates_email','Support updates by email'],
  ['support_updates_sms','Support updates by SMS'],
  ['promotional_email','Promotional emails'],
  ['promotional_sms','Promotional SMS'],
] as const;

export function AccountEngagementTab() {
  const {settings, lang, addToast} = useStore();
  const {reloadCart} = useCart();
  const [section,setSection] = useState<'wishlist'|'saved'|'alerts'|'questions'|'preferences'>('wishlist');
  const [wishlist,setWishlist] = useState<WishlistItem[]>([]);
  const [savedCarts,setSavedCarts] = useState<SavedCart[]>([]);
  const [alerts,setAlerts] = useState<ProductAlert[]>([]);
  const [questions,setQuestions] = useState<CustomerQuestion[]>([]);
  const [preferences,setPreferences] = useState<Preferences>({});
  const [cartTitle,setCartTitle] = useState('');
  const [busy,setBusy] = useState(false);

  const load = async () => {
    try {
      const [w,s,a,p,q] = await Promise.all([
        apiFetch<{items:WishlistItem[]}>('/api/account/wishlist'),
        apiFetch<{items:SavedCart[]}>('/api/account/saved-carts'),
        apiFetch<{items:ProductAlert[]}>('/api/account/product-alerts'),
        apiFetch<{preferences:Preferences}>('/api/account/notification-preferences'),
        apiFetch<{items:CustomerQuestion[]}>('/api/account/questions'),
      ]);
      setWishlist(w.items || []); setSavedCarts(s.items || []); setAlerts(a.items || []); setPreferences(p.preferences || {}); setQuestions(q.items || []);
    } catch (error:any) { addToast(error?.message || 'Could not load your saved items.', 'error'); }
  };
  useEffect(()=>{void load();},[]);

  const saveCurrentCart = async (event:React.FormEvent) => {
    event.preventDefault(); setBusy(true);
    try {
      await apiFetch('/api/account/saved-carts',{method:'POST',body:JSON.stringify({title:cartTitle.trim() || undefined})});
      setCartTitle(''); addToast('Cart saved.'); await load();
    } catch(error:any) { addToast(error?.message || 'Could not save cart.','error'); }
    finally { setBusy(false); }
  };
  const restoreCart = async (id:number) => {
    setBusy(true);
    try {
      const result = await apiFetch<{addedCount:number;skipped:string[]}>(`/api/account/saved-carts/${id}/restore`,{method:'POST'});
      await reloadCart(); addToast(`${result.addedCount} item(s) restored${result.skipped.length ? `; ${result.skipped.length} unavailable item(s) skipped` : ''}.`,'success');
    } catch(error:any) { addToast(error?.message || 'Could not restore saved cart.','error'); }
    finally { setBusy(false); }
  };
  const removeSavedCart = async(id:number) => {
    try { await apiFetch(`/api/account/saved-carts/${id}`,{method:'DELETE'}); addToast('Saved cart removed.'); await load(); }
    catch(error:any) { addToast(error?.message || 'Could not remove saved cart.','error'); }
  };
  const updatePreference = async (key:string,value:boolean) => {
    const next = {...preferences,[key]:value}; setPreferences(next);
    try { const res = await apiFetch<{preferences:Preferences}>('/api/account/notification-preferences',{method:'PUT',body:JSON.stringify({[key]:value})}); setPreferences(res.preferences); }
    catch(error:any) { setPreferences(preferences); addToast(error?.message || 'Could not save notification preference.','error'); }
  };
  const removeAlert = async(id:number) => {
    try { await apiFetch(`/api/account/product-alerts/${id}`,{method:'DELETE'}); addToast('Alert cancelled.'); await load(); }
    catch(error:any) { addToast(error?.message || 'Could not cancel alert.','error'); }
  };
  const removeWishlist = async(id:number) => {
    try { await apiFetch(`/api/account/wishlist/${id}`,{method:'DELETE'}); setWishlist((items)=>items.filter((x)=>x.product_id!==id)); }
    catch(error:any) { addToast(error?.message || 'Could not remove item.','error'); }
  };

  const tabs = useMemo(()=>[
    ...(settings.wishlists_enabled !== 'false' ? [{id:'wishlist' as const,label:'Wishlist',icon:Heart,count:wishlist.length}] : []),
    ...(settings.saved_carts_enabled !== 'false' ? [{id:'saved' as const,label:'Saved carts',icon:Save,count:savedCarts.length}] : []),
    ...(settings.product_alerts_enabled !== 'false' ? [{id:'alerts' as const,label:'Product alerts',icon:BellRing,count:alerts.filter(x=>x.status==='active').length}] : []),
    ...(settings.questions_enabled !== 'false' ? [{id:'questions' as const,label:'My questions',icon:MessageCircle,count:questions.length}] : []),
    {id:'preferences' as const,label:'Notifications',icon:Settings2},
  ],[settings.wishlists_enabled,settings.saved_carts_enabled,settings.product_alerts_enabled,settings.questions_enabled,wishlist.length,savedCarts.length,alerts,questions.length]);
  useEffect(()=>{if (!tabs.some((tab)=>tab.id===section)) setSection(tabs[0]?.id || 'preferences');},[tabs,section]);

  return <div className="space-y-5">
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Saved shopping tools">
      {tabs.map(({id,label,icon:Icon,count})=><button key={id} type="button" role="tab" aria-selected={section===id} onClick={()=>setSection(id)} className={`inline-flex items-center gap-2 px-3 py-2 rounded-btn text-xs font-semibold border ${section===id?'bg-primary-soft border-primary text-primary':'bg-bg border-border text-text'}`}><Icon className="w-3.5 h-3.5"/>{label}{count!==undefined?` (${count})`:''}</button>)}
    </div>

    {section==='wishlist' && <div className="space-y-3">{wishlist.length===0?<div className="theme-card p-8 text-center text-sm text-muted">Your wishlist is empty. Save products you may want later.</div>:<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{wishlist.map(item=><article key={item.id} className="theme-card p-3 flex gap-3"><img src={item.image_url || '/logo.png'} alt="" loading="lazy" decoding="async" className="w-20 h-20 rounded-btn object-cover bg-surface"/><div className="min-w-0 flex-1"><Link to={`/product/${item.slug}`} className="font-semibold text-sm text-heading hover:text-primary">{item.name}</Link><p className="text-xs text-muted">{item.shop_name || 'Marketplace shop'}</p><p className="text-sm font-semibold text-heading mt-1">{formatMoney(item.discount_price ?? item.price,settings,lang)}</p><div className="flex items-center justify-between mt-2"><Link to={`/product/${item.slug}`} className="text-xs text-primary font-semibold">View product</Link><button type="button" onClick={()=>removeWishlist(item.product_id)} className="text-xs text-rose-600 inline-flex items-center gap-1"><Trash2 className="w-3 h-3"/> Remove</button></div></div></article>)}</div>}</div>}

    {section==='saved' && <div className="space-y-4"><form onSubmit={saveCurrentCart} className="theme-card p-4 flex flex-wrap gap-2"><input value={cartTitle} onChange={(e)=>setCartTitle(e.target.value)} maxLength={100} placeholder="Name this cart (optional)" className="flex-1 min-w-48 rounded-btn border border-border bg-bg px-3 py-2 text-sm text-heading"/><button type="submit" disabled={busy} className="rounded-btn bg-primary text-primary-contrast px-4 py-2 text-xs font-semibold disabled:opacity-50"><Save className="inline w-3.5 h-3.5 mr-1"/>Save current cart</button></form>{savedCarts.length===0?<div className="theme-card p-8 text-center text-sm text-muted">No saved carts yet.</div>:savedCarts.map(cart=><article key={cart.id} className="theme-card p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold text-heading">{cart.title}</h3><p className="text-xs text-muted">{cart.item_count} item(s) · {new Date(cart.created_at).toLocaleDateString()}</p></div><div className="flex gap-2"><button type="button" disabled={busy} onClick={()=>restoreCart(cart.id)} className="rounded-btn bg-primary text-primary-contrast px-3 py-2 text-xs font-semibold"><RefreshCw className="inline w-3 h-3 mr-1"/>Restore</button><button type="button" onClick={()=>removeSavedCart(cart.id)} className="rounded-btn border border-border px-3 py-2 text-xs text-rose-600">Delete</button></div></div><div className="text-xs text-muted space-y-1">{cart.items.map((item,i)=><p key={`${cart.id}-${i}`}>{item.product_name} × {item.quantity}</p>)}</div></article>)}</div>}

    {section==='alerts' && <div className="space-y-3">{alerts.length===0?<div className="theme-card p-8 text-center text-sm text-muted">You have no product alerts. Set a price or stock alert from a product page.</div>:alerts.map(alert=><article key={alert.id} className="theme-card p-4 flex flex-wrap items-center justify-between gap-3"><div><Link to={alert.product_slug?`/product/${alert.product_slug}`:'/shop'} className="font-semibold text-sm text-heading hover:text-primary">{alert.product_name || 'Unavailable product'}</Link><p className="text-xs text-muted">{alert.alert_type==='back_in_stock'?'Back-in-stock alert':`Price target ${formatMoney(Number(alert.target_price_minor || 0)/100,settings,lang)}`} · <span className="capitalize">{alert.status}</span></p></div>{alert.status==='active'&&<button type="button" onClick={()=>removeAlert(alert.id)} className="text-xs text-rose-600">Cancel alert</button>}</article>)}</div>}

    {section==='questions' && <div className="space-y-3">{questions.length===0?<div className="theme-card p-8 text-center text-sm text-muted">You have not submitted any product questions.</div>:questions.map(question=><article key={question.id} className="theme-card p-4 space-y-2"><div className="flex flex-wrap items-start justify-between gap-2"><Link to={`/product/${question.product_slug}`} className="font-semibold text-sm text-heading hover:text-primary">{question.product_name}</Link><span className="rounded-full bg-surface px-2 py-1 text-[11px] capitalize text-muted">{question.status}</span></div><p className="text-sm text-text whitespace-pre-wrap">{question.question_text}</p>{question.answer_text&&<div className="rounded-btn bg-surface p-3"><p className="text-xs font-semibold text-heading mb-1">Seller answer</p><p className="text-sm text-text whitespace-pre-wrap">{question.answer_text}</p></div>}<p className="text-[11px] text-muted">Submitted {new Date(question.created_at).toLocaleString()}</p></article>)}</div>}

    {section==='preferences' && <div className="theme-card p-5 space-y-4"><div><h3 className="font-semibold text-heading">Choose how we contact you</h3><p className="text-xs text-muted mt-1">Essential account and legal notices may still be sent when required to complete a service or protect your account.</p></div>{preferenceFields.map(([key,label])=><label key={key} className="flex items-center justify-between gap-3 border-b border-border last:border-0 py-2 text-sm text-text"><span>{label}</span><input type="checkbox" checked={Boolean(preferences[key])} onChange={(e)=>void updatePreference(key,e.target.checked)} className="accent-primary w-4 h-4"/></label>)}</div>}
  </div>;
}
