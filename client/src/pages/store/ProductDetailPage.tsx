import {ArrowLeft, Bell, Heart, MapPin, Minus, Plus, ShieldCheck, ShoppingBag, Store, Truck} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {Link, useNavigate, useParams} from 'react-router-dom';
import {MediaImage} from '../../components/common/MediaImage';
import {ProductCard} from '../../components/common/ProductCard';
import {useCart} from '../../context/CartContext';
import {useAuth} from '../../context/AuthContext';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney, getEffectivePrice} from '../../lib/format';
import type {Product, ShopServiceLocation} from '../../types';

export function ProductDetailPage() {
  const {slug} = useParams<{slug: string}>();
  const {settings, lang, t, addToast} = useStore();
  const {addItem} = useCart();
  const {user} = useAuth();
  const navigate = useNavigate();

  const [product, setProduct] = useState<Product | null>(null);
  const [shopLocations, setShopLocations] = useState<ShopServiceLocation[]>([]);
  const [related, setRelated] = useState<Product[]>([]);
  const [reviewSummary, setReviewSummary] = useState<{count: number; average_rating: number | null}>({count: 0, average_rating: null});
  const [reviews, setReviews] = useState<Array<{id: number; rating: number; title: string; review_text: string; created_at: string; customer_name: string; seller_response: string; seller_responded_at: string | null}>>([]);
  const [questions, setQuestions] = useState<Array<{id:number;question_text:string;answer_text:string;created_at:string;customer_name:string}>>([]);
  const [questionText, setQuestionText] = useState('');
  const [questionBusy, setQuestionBusy] = useState(false);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [priceTarget, setPriceTarget] = useState('');
  const [alertBusy, setAlertBusy] = useState(false);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setActiveImageIdx(0);
    setQuantity(1);

    apiFetch<{product: Product; shopLocations?: ShopServiceLocation[]; related: Product[]; reviewSummary?: {count: number; average_rating: number | null}; reviews?: typeof reviews; questions?: typeof questions}>(
      `/api/store/products/${encodeURIComponent(slug || '')}`
    )
      .then((res) => {
        if (!cancelled) {
          setProduct(res.product);
          setShopLocations(res.shopLocations || []);
          setRelated(res.related);
          setReviewSummary(res.reviewSummary || {count: 0, average_rating: null});
          setReviews(res.reviews || []);
          setQuestions(res.questions || []);
        }
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Product not found.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!user || !product) { setIsWishlisted(false); return; }
    let active = true;
    apiFetch<{items:Array<{product_id:number}>}>('/api/account/wishlist')
      .then((res) => { if (active) setIsWishlisted((res.items || []).some((item) => item.product_id === product.id)); })
      .catch(() => { if (active) setIsWishlisted(false); });
    return () => { active = false; };
  }, [user, product?.id]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-10 animate-pulse">
        <div className="lg:col-span-6 aspect-[4/3] bg-surface-alt rounded-card" />
        <div className="lg:col-span-6 space-y-4">
          <div className="h-4 w-32 bg-surface-alt rounded" />
          <div className="h-8 w-3/4 bg-surface-alt rounded" />
          <div className="h-6 w-24 bg-surface-alt rounded" />
          <div className="h-24 w-full bg-surface-alt rounded" />
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-heading">
          {error || 'Product not found'}
        </h1>
        <Link
          to="/shop"
          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to shop
        </Link>
      </div>
    );
  }

  const images = product.images?.length
    ? product.images.map((i) => i.image_url)
    : product.primary_image
    ? [product.primary_image]
    : [''];
  const effective = getEffectivePrice(product.price, product.discount_price);
  const hasDiscount =
    product.discount_price !== null && product.discount_price < product.price;
  const outOfStock = settings.stock_tracking_enabled !== 'false' && product.stock_quantity <= 0;
  const maxOrderQuantity = Math.max(1, Math.min(999, Number(settings.max_quantity_per_item) || 99));
  const availableQuantity = settings.stock_tracking_enabled === 'false' ? maxOrderQuantity : Math.min(product.stock_quantity, maxOrderQuantity);

  const toggleWishlist = async () => {
    if (!user) { navigate('/login?redirect=' + encodeURIComponent(`/product/${slug}`)); return; }
    try {
      if (isWishlisted) await apiFetch(`/api/account/wishlist/${product.id}`, {method:'DELETE'});
      else await apiFetch(`/api/account/wishlist/${product.id}`, {method:'POST'});
      setIsWishlisted(!isWishlisted);
    } catch (error:any) { addToast(error?.message || 'Could not update wishlist.','error'); }
  };
  const submitProductAlert = async () => {
    if (!user) { navigate('/login?redirect=' + encodeURIComponent(`/product/${slug}`)); return; }
    setAlertBusy(true);
    try {
      const payload = outOfStock ? {alert_type:'back_in_stock'} : {alert_type:'price_below',target_price:Number(priceTarget)};
      await apiFetch(`/api/account/products/${product.id}/alerts`, {method:'POST',body:JSON.stringify(payload)});
      addToast(outOfStock ? 'You will be notified when this product is back in stock.' : 'Price alert created.','success');
      setPriceTarget('');
    } catch (error:any) { addToast(error?.message || 'Could not create product alert.','error'); }
    finally { setAlertBusy(false); }
  };
  const submitQuestion = async (event:React.FormEvent) => {
    event.preventDefault();
    if (!user) { navigate('/login?redirect=' + encodeURIComponent(`/product/${slug}`)); return; }
    setQuestionBusy(true);
    try {
      await apiFetch(`/api/account/products/${product.id}/questions`, {method:'POST',body:JSON.stringify({question:questionText})});
      setQuestionText(''); addToast('Your question was submitted for review.','success');
    } catch (error:any) { addToast(error?.message || 'Could not submit question.','error'); }
    finally { setQuestionBusy(false); }
  };
  const reportProduct = async () => {
    if (!user) { navigate('/login?redirect=' + encodeURIComponent(`/product/${slug}`)); return; }
    const response = window.prompt('Please describe the issue (optional):');
    if (response === null) return;
    const details = response;
    try { await apiFetch('/api/account/reports',{method:'POST',body:JSON.stringify({target_type:'product',target_id:product.id,reason_code:'other',details})}); addToast('Report submitted for review.','success'); }
    catch (error:any) { addToast(error?.message || 'Could not submit report.','error'); }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 sm:py-9 space-y-14">
      <div className="space-y-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-muted">
          <Link to="/" className="hover:text-heading">
            {t('home')}
          </Link>
          <span>/</span>
          <Link to="/shop" className="hover:text-heading">
            {t('shop')}
          </Link>
          {product.category_slug && (
            <>
              <span>/</span>
              <Link
                to={`/shop?category=${product.category_slug}`}
                className="hover:text-heading"
              >
                {product.category_name}
              </Link>
            </>
          )}
          <span>/</span>
          <span className="text-heading truncate">{product.name}</span>
        </nav>

        <div className="ab-product-detail grid grid-cols-1 lg:grid-cols-12 gap-8 xl:gap-11 items-start">
          <div className="ab-product-gallery lg:col-span-6 space-y-3">
            <div className="ab-product-gallery-frame aspect-square rounded-[22px] overflow-hidden bg-surface-alt border border-border">
              <MediaImage
                src={images[activeImageIdx]}
                alt={product.name}
                fallbackLabel={product.name}
                eager
                className="w-full h-full object-cover"
              />
            </div>
            {images.length > 1 && (
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                {images.map((url, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveImageIdx(idx)}
                    className={`w-20 aspect-[4/3] rounded-btn overflow-hidden border-2 shrink-0 cursor-pointer ${
                      activeImageIdx === idx
                        ? 'border-primary'
                        : 'border-border opacity-75 hover:opacity-100'
                    }`}
                  >
                    <MediaImage
                      src={url}
                      alt={`${product.name} view ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="ab-product-summary lg:col-span-6 lg:sticky lg:top-24 theme-card p-6 sm:p-8 space-y-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-muted">
                <span>{product.category_name || 'Al Bazar'}</span>
                <span>·</span>
                <span className="font-mono">SKU {product.sku}</span>
                <span>·</span>
                <span>{product.unit}</span>
              </div>

              <div className="flex items-start justify-between gap-3">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-heading">{product.name}</h1>
                {settings.wishlists_enabled !== 'false' && <button type="button" onClick={toggleWishlist} aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'} className={`shrink-0 inline-flex items-center gap-1.5 rounded-btn border px-3 py-2 text-xs font-semibold ${isWishlisted ? 'border-rose-300 text-rose-600 bg-rose-50' : 'border-border text-text hover:border-primary'}`}>
                  <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} /> {isWishlisted ? 'Saved' : 'Save'}
                </button>}
              </div>

              <div className="flex items-baseline gap-3 pt-1 font-mono tabular-nums">
                <span className="text-2xl font-bold text-heading">
                  {formatMoney(effective, settings, lang)}
                </span>
                {hasDiscount && (
                  <>
                    <span className="text-base text-muted line-through">
                      {formatMoney(product.price, settings, lang)}
                    </span>
                    <span className="text-xs font-sans font-semibold text-primary">
                      Save {formatMoney(product.price - effective, settings, lang)}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="text-sm">
              {outOfStock ? (
                <p className="font-medium text-rose-600">{t('outOfStock')}</p>
              ) : settings.stock_tracking_enabled === 'false' ? (
                <p className="font-medium text-primary">Available to order</p>
              ) : product.stock_quantity <= product.low_stock_threshold ? (
                <p className="font-medium text-amber-600 tabular-nums">
                  {t('onlyLeft', {count: product.stock_quantity})}
                </p>
              ) : (
                <p className="font-medium text-primary tabular-nums">
                  {t('inStock')} ({product.stock_quantity})
                </p>
              )}
            </div>

            <p className="text-sm text-text leading-relaxed">
              {product.description || 'Freshly stocked quality product from Al Bazar.'}
            </p>

            <div className="pt-2 space-y-4 border-t border-border">
              <div className="flex flex-wrap items-center gap-4">
                <div className="inline-flex items-center border border-border rounded-btn">
                  <button
                    type="button"
                    disabled={outOfStock || quantity <= 1}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label="Decrease quantity"
                    className="p-3 text-text hover:bg-surface disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="px-4 text-sm font-mono font-semibold tabular-nums text-heading">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    disabled={outOfStock || quantity >= availableQuantity}
                    onClick={() =>
                      setQuantity((q) => Math.min(availableQuantity, q + 1))
                    }
                    aria-label="Increase quantity"
                    className="p-3 text-text hover:bg-surface disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={() => addItem(product, quantity)}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-btn bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover disabled:bg-surface-alt disabled:text-muted transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>{outOfStock ? t('outOfStock') : t('addToCart')}</span>
                </button>
              </div>

              {settings.product_alerts_enabled !== 'false' && <div className="rounded-btn border border-border p-3 space-y-2">
                {outOfStock ? <p className="text-xs text-muted">Want this item later? Get a notification when it returns.</p> : <label className="block text-xs text-muted">Notify me when the price reaches<input value={priceTarget} onChange={(e)=>setPriceTarget(e.target.value)} type="number" min="0.01" step="0.01" placeholder="Target price" className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-2 text-sm text-heading"/></label>}
                <button type="button" disabled={alertBusy || (!outOfStock && (!priceTarget || !Number.isFinite(Number(priceTarget)) || Number(priceTarget)<=0))} onClick={submitProductAlert} className="inline-flex items-center gap-2 text-xs font-semibold text-primary disabled:opacity-50"><Bell className="w-3.5 h-3.5"/>{alertBusy ? 'Saving alert…' : outOfStock ? 'Notify me when available' : 'Create price alert'}</button>
              </div>}

              <div className="flex items-center gap-2 text-xs text-muted pt-1">
                <Truck className="w-4 h-4 text-primary shrink-0" />
                <span>
                  {t('cashOnDelivery')} ·{' '}
                  {shopLocations.length > 0
                    ? `Ships to ${shopLocations.length} configured area(s)`
                    : 'Zone-based doorstep shipping'}
                </span>
              </div>

              {(product.extra_fee || 0) > 0 && (
                <p className="text-xs text-muted">
                  Item handling fee:{' '}
                  <span className="font-mono tabular-nums text-heading">
                    +{formatMoney(product.extra_fee || 0, settings, lang)}
                  </span>{' '}
                  per unit at checkout
                </p>
              )}

              {product.shop_name && (
                <div className="mt-2 pt-4 border-t border-border flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-muted flex items-center gap-1.5">
                      <Store className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span>Sold by</span>
                    </p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-sm font-semibold text-heading truncate">
                        {product.shop_name}
                      </span>
                      {(product.shop_is_official === 1 || product.shop_is_verified === 1) && (
                        <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                      )}
                    </div>
                    {(product as any).shop_review_count > 0 && <p className="text-[11px] text-amber-600 mt-1">★ {Number((product as any).shop_average_rating || 0).toFixed(1)} · {(product as any).shop_review_count} verified review(s)</p>}
                    {product.shop_country && (
                      <p className="text-[11px] text-muted flex items-center gap-1">
                        <MapPin className="w-3 h-3" />
                        <span>
                          {product.shop_city ? `${product.shop_city}, ` : ''}
                          {product.shop_country}
                        </span>
                      </p>
                    )}
                  </div>

                  {product.shop_slug && (
                    <Link
                      to={`/shop/${product.shop_slug}`}
                      className="px-3.5 py-2 rounded-btn border border-border bg-surface text-xs font-semibold text-heading hover:border-primary hover:text-primary transition-colors whitespace-nowrap shrink-0"
                    >
                      {t('visitShop')} →
                    </Link>
                  )}
                </div>
              )}

              {shopLocations.length > 0 && (
                <div className="pt-3 border-t border-border space-y-1.5">
                  <p className="text-xs font-medium text-heading">
                    Available Delivery Locations from {product.shop_name || 'this shop'}
                  </p>
                  <div className="space-y-1">
                    {shopLocations.slice(0, 4).map((loc) => (
                      <div
                        key={loc.id}
                        className="flex items-center justify-between text-xs text-muted"
                      >
                        <span>
                          {loc.country} · {loc.region_city}
                        </span>
                        <span className="font-mono tabular-nums text-heading">
                          {formatMoney(loc.shipping_fee, settings, lang)} ({loc.estimated_delivery})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <section className="space-y-5 pt-6 border-t border-border">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-heading">Customer Reviews</h2>
            <p className="text-xs text-muted mt-1">Reviews are accepted only from customers with a delivered purchase.</p>
          </div>
          <div className="text-right">
            <p className="text-xl font-bold text-heading">{reviewSummary.average_rating === null ? '—' : reviewSummary.average_rating.toFixed(1)} <span className="text-amber-500">★</span></p>
            <p className="text-xs text-muted">{reviewSummary.count} published review(s)</p>
          </div>
        </div>
        {reviews.length === 0 ? (
          <div className="rounded-card border border-border bg-surface p-6 text-sm text-muted">No published reviews yet.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {reviews.map((review) => (
              <article key={review.id} className="rounded-card border border-border bg-bg p-4 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-amber-500 tracking-wide">{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>
                  <span className="text-[11px] text-muted">Verified purchase</span>
                </div>
                {review.title && <h3 className="text-sm font-semibold text-heading">{review.title}</h3>}
                <p className="text-sm text-text whitespace-pre-wrap">{review.review_text}</p>
                <p className="text-[11px] text-muted">{review.customer_name} · {new Date(review.created_at).toLocaleDateString()}</p>
                {review.seller_response && <div className="rounded-btn bg-surface p-3 text-xs text-text"><p className="font-semibold text-heading mb-1">Seller response</p>{review.seller_response}</div>}
              </article>
            ))}
          </div>
        )}
      </section>

      {(settings.questions_enabled !== 'false' || settings.abuse_reports_enabled !== 'false') && <section className="space-y-5 pt-6 border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-display text-xl font-bold text-heading">Questions & Answers</h2><p className="text-xs text-muted mt-1">Questions are reviewed before publication; only this product's seller can answer.</p></div>
          {settings.abuse_reports_enabled !== 'false' && <button type="button" onClick={reportProduct} className="text-xs text-muted hover:text-rose-600">Report this product</button>}
        </div>
        {settings.questions_enabled === 'false' ? null : user ? <form onSubmit={submitQuestion} className="rounded-card border border-border bg-bg p-4 space-y-2"><label className="block text-xs font-semibold text-heading">Ask a question about this product</label><textarea value={questionText} onChange={(e)=>setQuestionText(e.target.value)} minLength={10} maxLength={1500} rows={3} placeholder="Write your question (10–1,500 characters)" className="w-full rounded-btn border border-border bg-surface px-3 py-2 text-sm text-heading"/><div className="flex justify-end"><button type="submit" disabled={questionBusy || questionText.trim().length<10} className="rounded-btn bg-primary text-primary-contrast px-4 py-2 text-xs font-semibold disabled:opacity-50">{questionBusy?'Submitting…':'Submit question'}</button></div></form> : <p className="text-xs text-muted"><Link className="text-primary font-semibold" to={`/login?redirect=${encodeURIComponent(`/product/${slug}`)}`}>Sign in</Link> to ask a product question.</p>}
        {settings.questions_enabled === 'false' ? null : questions.length===0 ? <div className="rounded-card border border-border bg-surface p-6 text-sm text-muted">No published questions yet.</div> : <div className="space-y-3">{questions.map((item)=><article key={item.id} className="rounded-card border border-border bg-bg p-4 space-y-2"><p className="text-sm font-semibold text-heading">Q: {item.question_text}</p><p className="text-[11px] text-muted">Asked by {item.customer_name}</p>{item.answer_text ? <div className="rounded-btn bg-surface p-3"><p className="text-sm text-text whitespace-pre-wrap">A: {item.answer_text}</p></div> : <p className="text-xs text-muted">Waiting for the seller's response.</p>}{settings.abuse_reports_enabled !== 'false' && <button type="button" onClick={async()=>{if(!user){navigate('/login?redirect='+encodeURIComponent(`/product/${slug}`));return;}try{await apiFetch('/api/account/reports',{method:'POST',body:JSON.stringify({target_type:'question',target_id:item.id,reason_code:'other',details:''})});addToast('Report submitted for review.','success');}catch(error:any){addToast(error?.message || 'Could not submit report.','error');}}} className="text-[11px] text-muted hover:text-rose-600">Report question</button>}</article>)}</div>}
      </section>}

      {related.length > 0 && (
        <section className="space-y-6 pt-6 border-t border-border">
          <h2 className="font-display text-xl font-bold text-heading">
            More in {product.category_name || 'this aisle'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
