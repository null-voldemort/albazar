import {Eye, Megaphone, MousePointerClick, Pause, Pencil, Play, Plus, Trash2, Upload} from 'lucide-react';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {BroadcastDialog} from '../../components/common/BroadcastDialog';
import {MediaImage} from '../../components/common/MediaImage';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import type {AdminBroadcast, BroadcastFrequency, BroadcastTargetType, PublicBroadcast} from '../../types';
import {DateField} from '../../components/common/DateField';

interface TargetOption {
  id: number;
  label: string;
  slug: string;
  shop_name?: string | null;
}

const TARGETS: Array<{value: BroadcastTargetType; label: string; hint: string}> = [
  {value: 'shop', label: 'A store', hint: 'Opens the store page'},
  {value: 'product', label: 'A product', hint: 'Opens the product page'},
  {value: 'category', label: 'A category', hint: 'Opens the product list'},
  {value: 'offers', label: "Today's Deals", hint: 'Opens all discounted items'},
  {value: 'custom', label: 'Custom link', hint: 'Any page or https address'},
];

const FREQUENCIES: Array<{value: BroadcastFrequency; label: string; hint: string}> = [
  {value: 'every_load', label: 'Every page refresh', hint: 'Shows each time the homepage loads'},
  {value: 'once_per_session', label: 'Once per visit', hint: 'Until the visitor closes the browser tab'},
  {value: 'once_per_day', label: 'Once per day', hint: 'At most once every 24 hours per visitor'},
];

const STATUS_STYLES: Record<AdminBroadcast['status'], string> = {
  live: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  scheduled: 'bg-sky-50 text-sky-700 border-sky-200',
  expired: 'bg-stone-100 text-stone-600 border-stone-200',
  paused: 'bg-amber-50 text-amber-700 border-amber-200',
};

const STATUS_LABELS: Record<AdminBroadcast['status'], string> = {
  live: 'Live now',
  scheduled: 'Scheduled',
  expired: 'Ended',
  paused: 'Paused',
};

const inputClass =
  'w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading';

/** "YYYY-MM-DD HH:MM:SS" (UTC) from the API -> value for <input type="datetime-local"> in local time. */
function sqlUtcToLocalInput(value: string | null): string {
  if (!value) return '';
  const date = new Date(`${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function formatWhen(value: string | null): string {
  if (!value) return '';
  const date = new Date(`${value.replace(' ', 'T')}Z`);
  return date.toLocaleString(undefined, {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'});
}

function describeDestination(b: AdminBroadcast): string {
  switch (b.target_type) {
    case 'shop':
      return `Store: ${b.shop_name ?? 'removed'}`;
    case 'product':
      return `Product: ${b.product_name ?? 'removed'}`;
    case 'category':
      return `Category: ${b.category_name ?? 'removed'}`;
    case 'offers':
      return "Today's Deals";
    default:
      return `Link: ${b.custom_url}`;
  }
}

function TargetPicker({
  type,
  selected,
  onSelect,
}: {
  type: 'shop' | 'product' | 'category';
  selected: TargetOption | null;
  onSelect: (option: TargetOption) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TargetOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{items: TargetOption[]}>(
          `/api/admin/broadcasts/targets?type=${type}&q=${encodeURIComponent(query)}`
        );
        if (!cancelled) setResults(res.items);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [type, query]);

  const noun = type === 'shop' ? 'store' : type;
  return (
    <div className="space-y-2">
      {selected && (
        <p className="text-xs text-heading bg-primary-soft border border-border rounded-[var(--ab-radius-input)] px-3 py-2">
          Selected: <strong>{selected.label}</strong>
          {selected.shop_name ? <span className="text-muted"> · {selected.shop_name}</span> : null}
        </p>
      )}
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Search ${noun}…`}
        aria-label={`Search ${noun}`}
        className={inputClass}
      />
      <ul className="max-h-44 overflow-y-auto border border-border rounded-[var(--ab-radius-input)] divide-y divide-border bg-bg">
        {loading && <li className="px-3 py-2 text-xs text-muted">Searching…</li>}
        {!loading && results.length === 0 && <li className="px-3 py-2 text-xs text-muted">No matches.</li>}
        {results.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onSelect(r)}
              className={`w-full text-left px-3 py-2 text-sm hover:bg-surface cursor-pointer ${
                selected?.id === r.id ? 'bg-primary-soft font-semibold' : ''
              }`}
            >
              {r.label}
              {r.shop_name ? <span className="text-xs text-muted"> · {r.shop_name}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AdminBroadcastsPage() {
  const {addToast} = useStore();
  const [items, setItems] = useState<AdminBroadcast[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewItems, setPreviewItems] = useState<PublicBroadcast[] | null>(null);

  const [title, setTitle] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [targetType, setTargetType] = useState<BroadcastTargetType>('offers');
  const [target, setTarget] = useState<TargetOption | null>(null);
  const [customUrl, setCustomUrl] = useState('');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [frequency, setFrequency] = useState<BroadcastFrequency>('every_load');
  const [priority, setPriority] = useState('0');
  const [isActive, setIsActive] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{items: AdminBroadcast[]}>('/api/admin/broadcasts');
      setItems(res.items);
    } catch (err: any) {
      addToast(err?.message || 'Could not load broadcasts.', 'error');
    } finally {
      setLoaded(true);
    }
  }, [addToast]);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setImageUrl('');
    setTargetType('offers');
    setTarget(null);
    setCustomUrl('');
    setStartAt('');
    setEndAt('');
    setFrequency('every_load');
    setPriority('0');
    setIsActive(true);
  };

  const openNew = () => {
    resetForm();
    setFormOpen(true);
  };

  const openEdit = (b: AdminBroadcast) => {
    setEditingId(b.id);
    setTitle(b.title);
    setImageUrl(b.image_url);
    setTargetType(b.target_type);
    const picked =
      b.target_type === 'shop' && b.shop_id
        ? {id: b.shop_id, label: b.shop_name ?? `Store #${b.shop_id}`, slug: ''}
        : b.target_type === 'product' && b.product_id
        ? {id: b.product_id, label: b.product_name ?? `Product #${b.product_id}`, slug: ''}
        : b.target_type === 'category' && b.category_id
        ? {id: b.category_id, label: b.category_name ?? `Category #${b.category_id}`, slug: ''}
        : null;
    setTarget(picked);
    setCustomUrl(b.custom_url);
    setStartAt(sqlUtcToLocalInput(b.start_at));
    setEndAt(sqlUtcToLocalInput(b.end_at));
    setFrequency(b.frequency);
    setPriority(String(b.priority));
    setIsActive(b.is_active === 1);
    setFormOpen(true);
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  const closeForm = () => {
    setFormOpen(false);
    resetForm();
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('images', file);
      const res = await apiFetch<{urls: string[]}>('/api/admin/upload', {method: 'POST', body: fd});
      setImageUrl(res.urls[0]);
      addToast('Poster uploaded.');
    } catch (err: any) {
      addToast(err?.message || 'Upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const destinationLink = useMemo(() => {
    if (targetType === 'offers') return '/shop?offers=true';
    if (targetType === 'custom') return customUrl.trim() || '/';
    return '/';
  }, [targetType, customUrl]);

  const showPreview = (url: string, name: string, link: string) =>
    setPreviewItems([
      {id: -1, title: name || 'Preview', image_url: url, frequency: 'every_load', link, external: /^https:/i.test(link)},
    ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageUrl) {
      addToast('Please upload a poster image first.', 'error');
      return;
    }
    if ((targetType === 'shop' || targetType === 'product' || targetType === 'category') && !target) {
      addToast(`Please choose a ${targetType === 'shop' ? 'store' : targetType}.`, 'error');
      return;
    }
    const payload = {
      title,
      image_url: imageUrl,
      target_type: targetType,
      shop_id: targetType === 'shop' ? target?.id ?? null : null,
      product_id: targetType === 'product' ? target?.id ?? null : null,
      category_id: targetType === 'category' ? target?.id ?? null : null,
      custom_url: targetType === 'custom' ? customUrl : '',
      start_at: localInputToIso(startAt),
      end_at: localInputToIso(endAt),
      frequency,
      priority: Math.max(0, Math.min(100, Number(priority) || 0)),
      is_active: isActive,
    };
    setSaving(true);
    try {
      if (editingId) {
        await apiFetch(`/api/admin/broadcasts/${editingId}`, {method: 'PUT', body: JSON.stringify(payload)});
        addToast('Broadcast updated.');
      } else {
        await apiFetch('/api/admin/broadcasts', {method: 'POST', body: JSON.stringify(payload)});
        addToast(isActive ? 'Broadcast published to the homepage.' : 'Broadcast saved as paused.');
      }
      closeForm();
      await load();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (b: AdminBroadcast) => {
    try {
      await apiFetch(`/api/admin/broadcasts/${b.id}/active`, {
        method: 'PATCH',
        body: JSON.stringify({is_active: b.is_active !== 1}),
      });
      addToast(b.is_active === 1 ? 'Broadcast paused.' : 'Broadcast resumed.');
      await load();
    } catch (err: any) {
      addToast(err?.message || 'Update failed.', 'error');
    }
  };

  const remove = async (b: AdminBroadcast) => {
    if (!window.confirm(`Delete "${b.title}"? Its view and click statistics will be lost.`)) return;
    try {
      await apiFetch(`/api/admin/broadcasts/${b.id}`, {method: 'DELETE'});
      addToast('Broadcast deleted.');
      await load();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  const liveCount = items.filter((i) => i.status === 'live').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-heading flex items-center gap-2">
            <Megaphone className="w-6 h-6 text-primary" />
            Offer Broadcasts
          </h1>
          <p className="text-sm text-muted mt-1 max-w-2xl">
            Show a full-screen offer poster to every visitor when the homepage loads. Free for now — pick any store,
            product or link, and set when it runs. {liveCount > 0 ? `${liveCount} live right now.` : 'Nothing is live right now.'}
          </p>
        </div>
        {!formOpen && (
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New broadcast
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className={`${formOpen ? 'xl:col-span-6' : 'xl:col-span-12'} space-y-3`}>
          {!loaded && <p className="text-sm text-muted">Loading…</p>}
          {loaded && items.length === 0 && (
            <div className="theme-card p-8 text-center space-y-2">
              <Megaphone className="w-8 h-8 text-muted mx-auto" />
              <p className="font-semibold text-heading">No broadcasts yet</p>
              <p className="text-sm text-muted">Create your first offer poster. It appears on the homepage straight away.</p>
            </div>
          )}
          {items.map((b) => (
            <div key={b.id} className="theme-card p-4 flex gap-4">
              <button
                type="button"
                onClick={() => b.link && showPreview(b.image_url, b.title, b.link)}
                aria-label={`Preview ${b.title}`}
                className="w-24 sm:w-28 aspect-[4/5] shrink-0 rounded-[var(--ab-radius-input)] overflow-hidden bg-surface border border-border cursor-pointer"
              >
                <MediaImage src={b.image_url} alt={b.title} className="w-full h-full object-cover" />
              </button>
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${STATUS_STYLES[b.status]}`}>
                    {STATUS_LABELS[b.status]}
                  </span>
                  {b.link === null && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border bg-rose-50 text-rose-700 border-rose-200">
                      Destination unavailable — not shown
                    </span>
                  )}
                </div>
                <p className="font-semibold text-heading truncate">{b.title}</p>
                <p className="text-xs text-muted truncate">{describeDestination(b)}</p>
                <p className="text-xs text-muted">
                  {b.start_at || b.end_at
                    ? `${b.start_at ? `From ${formatWhen(b.start_at)}` : 'Starts immediately'} · ${
                        b.end_at ? `until ${formatWhen(b.end_at)}` : 'no end date'
                      }`
                    : 'Runs until you pause it'}
                  {' · '}
                  {FREQUENCIES.find((f) => f.value === b.frequency)?.label}
                </p>
                <div className="flex items-center gap-4 text-xs text-heading pt-0.5 tabular-nums">
                  <span className="inline-flex items-center gap-1" title="Times the poster was shown">
                    <Eye className="w-3.5 h-3.5 text-muted" />
                    {b.impressions.toLocaleString()} views
                  </span>
                  <span className="inline-flex items-center gap-1" title="Times the poster was clicked">
                    <MousePointerClick className="w-3.5 h-3.5 text-muted" />
                    {b.clicks.toLocaleString()} clicks
                  </span>
                  <span className="font-semibold">{b.ctr}% CTR</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleActive(b)}
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer"
                  >
                    {b.is_active === 1 ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {b.is_active === 1 ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(b)}
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(b)}
                    className="inline-flex items-center gap-1 text-rose-600 hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {formOpen && (
          <form onSubmit={handleSubmit} className="xl:col-span-6 theme-card p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-heading">
                {editingId ? 'Edit broadcast' : 'New broadcast'}
              </h2>
              <button type="button" onClick={closeForm} className="text-xs text-muted hover:text-heading cursor-pointer">
                Cancel
              </button>
            </div>

            {/* 1. Poster */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-heading">1. Poster image</h3>
              <div className="flex gap-4 items-start">
                <div className="w-32 aspect-[4/5] rounded-[var(--ab-radius-input)] border border-dashed border-border bg-surface overflow-hidden flex items-center justify-center shrink-0">
                  {imageUrl ? (
                    <MediaImage src={imageUrl} alt="Poster preview" className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-[11px] text-muted px-2 text-center">No poster yet</span>
                  )}
                </div>
                <div className="space-y-2 text-xs text-muted">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--ab-radius-btn)] border border-border text-xs font-semibold text-heading hover:bg-surface cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Uploading…' : imageUrl ? 'Replace image' : 'Upload image'}
                    <input type="file" accept="image/*" onChange={handleUpload} disabled={uploading} className="hidden" />
                  </label>
                  <p>
                    Best size: <strong className="text-heading">1080 × 1350 px</strong> (portrait 4:5). JPG, PNG or WebP, up to 5&nbsp;MB.
                    The whole poster is clickable, so include the offer text and call-to-action inside the image.
                  </p>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => showPreview(imageUrl, title, destinationLink)}
                      className="text-primary font-medium hover:underline cursor-pointer"
                    >
                      Preview as visitors see it
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* 2. Name */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-heading">2. Name</h3>
              <input
                required
                minLength={2}
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Eid Mega Sale — Fresh Mart"
                aria-label="Broadcast name"
                className={inputClass}
              />
              <p className="text-[11px] text-muted">Used for your reference and as the image description for screen readers.</p>
            </section>

            {/* 3. Destination */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-heading">3. Where should a click on the poster go?</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {TARGETS.map((t) => (
                  <label
                    key={t.value}
                    className={`cursor-pointer rounded-[var(--ab-radius-input)] border px-3 py-2 text-xs ${
                      targetType === t.value ? 'border-primary bg-primary-soft' : 'border-border hover:bg-surface'
                    }`}
                  >
                    <input
                      type="radio"
                      name="target_type"
                      value={t.value}
                      checked={targetType === t.value}
                      onChange={() => {
                        setTargetType(t.value);
                        setTarget(null);
                      }}
                      className="sr-only"
                    />
                    <span className="block font-semibold text-heading">{t.label}</span>
                    <span className="block text-muted mt-0.5">{t.hint}</span>
                  </label>
                ))}
              </div>
              {(targetType === 'shop' || targetType === 'product' || targetType === 'category') && (
                <TargetPicker key={targetType} type={targetType} selected={target} onSelect={setTarget} />
              )}
              {targetType === 'custom' && (
                <div className="space-y-1">
                  <input
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="/shop?category=rice-dal  or  https://example.com/offer"
                    aria-label="Custom link"
                    className={inputClass}
                  />
                  <p className="text-[11px] text-muted">
                    A page on this site (starts with /) or a full https:// address. External links open in a new tab.
                  </p>
                </div>
              )}
            </section>

            {/* 4. Schedule */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-heading">4. When should it run? <span className="font-normal text-muted">(optional)</span></h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-xs text-muted space-y-1 block">
                  Start
                  <DateField type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} className={inputClass} />
                </label>
                <label className="text-xs text-muted space-y-1 block">
                  End
                  <DateField type="datetime-local" value={endAt} min={startAt || undefined} onChange={(e) => setEndAt(e.target.value)} className={inputClass} />
                </label>
              </div>
              <p className="text-[11px] text-muted">Leave both empty to run immediately until you pause it. Times use your device's time zone.</p>
            </section>

            {/* 5. Frequency */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-heading">5. How often does a visitor see it?</h3>
              <div className="space-y-1.5">
                {FREQUENCIES.map((f) => (
                  <label key={f.value} className="flex items-start gap-2 text-sm cursor-pointer">
                    <input
                      type="radio"
                      name="frequency"
                      checked={frequency === f.value}
                      onChange={() => setFrequency(f.value)}
                      className="mt-1 accent-primary"
                    />
                    <span>
                      <span className="font-medium text-heading">{f.label}</span>
                      <span className="block text-xs text-muted">{f.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </section>

            {/* 6. Priority & publish */}
            <section className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="broadcast-priority" className="block text-sm font-semibold text-heading">
                  Priority
                </label>
                <input id="broadcast-priority" type="number" min={0} max={100} value={priority} onChange={(e) => setPriority(e.target.value)} className={`${inputClass} max-w-[8rem]`} />
                <p className="text-[11px] text-muted">0–100. Higher shows first when several are live. Visitors see up to 5 at a time.</p>
              </div>
              <label className="flex items-center gap-2 text-sm text-heading cursor-pointer">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="accent-primary" />
                Publish now (untick to save as paused)
              </label>
            </section>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving || uploading}
                className="flex-1 py-2.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Saving…' : editingId ? 'Save changes' : isActive ? 'Publish broadcast' : 'Save as paused'}
              </button>
              <button
                type="button"
                onClick={closeForm}
                className="px-4 py-2.5 rounded-[var(--ab-radius-btn)] border border-border text-sm font-medium text-heading hover:bg-surface cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {previewItems && (
        <BroadcastDialog
          items={previewItems}
          onClose={() => setPreviewItems(null)}
          preview
        />
      )}
    </div>
  );
}
