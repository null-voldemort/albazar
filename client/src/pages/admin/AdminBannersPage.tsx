import {Plus, Trash2, Upload} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {MediaImage} from '../../components/common/MediaImage';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import type {Banner} from '../../types';
import {Select} from '../../components/common/Select';

export function AdminBannersPage() {
  const {addToast, refreshBootstrap} = useStore();
  const [banners, setBanners] = useState<Banner[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [ctaText, setCtaText] = useState('Shop Now');
  const [ctaLink, setCtaLink] = useState('/shop');
  const [imageUrl, setImageUrl] = useState('');
  const [section, setSection] = useState<'hero' | 'featured'>('hero');
  const [sortOrder, setSortOrder] = useState('0');
  const [isActive, setIsActive] = useState(true);

  const load = async () => {
    const res = await apiFetch<{items: Banner[]}>('/api/admin/banners');
    setBanners(res.items);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const reset = () => {
    setEditingId(null);
    setTitle('');
    setSubtitle('');
    setCtaText('Shop Now');
    setCtaLink('/shop');
    setImageUrl('');
    setSection('hero');
    setSortOrder('0');
    setIsActive(true);
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('images', f);
    try {
      const res = await apiFetch<{urls: string[]}>('/api/admin/upload', {
        method: 'POST',
        body: fd,
      });
      setImageUrl(res.urls[0]);
      addToast('Banner image uploaded.');
    } catch (err: any) {
      addToast(err?.message || 'Upload failed.', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      title,
      subtitle,
      cta_text: ctaText,
      cta_link: ctaLink,
      image_url: imageUrl,
      section,
      sort_order: Number(sortOrder) || 0,
      is_active: isActive,
    };
    try {
      if (editingId) {
        await apiFetch(`/api/admin/banners/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Banner updated.');
      } else {
        await apiFetch('/api/admin/banners', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Banner created.');
      }
      reset();
      load();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    await apiFetch(`/api/admin/banners/${id}`, {method: 'DELETE'});
    addToast('Banner deleted.');
    load();
    refreshBootstrap();
  };

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-heading">
        Homepage Banners
      </h1>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          {banners.map((b) => (
            <div
              key={b.id}
              className="theme-card p-4 flex flex-col sm:flex-row gap-4"
            >
              <div className="w-full sm:w-36 aspect-[16/9] rounded-[var(--ab-radius-input)] overflow-hidden bg-surface shrink-0">
                <MediaImage src={b.image_url} alt={b.title} />
              </div>
              <div className="flex-1 min-w-0 space-y-1">
                <p className="text-xs text-primary font-medium">
                  {b.section === 'hero' ? 'Hero Slider' : 'Featured Promo'} ·{' '}
                  {b.is_active ? 'Active' : 'Hidden'}
                </p>
                <p className="font-semibold text-heading">{b.title}</p>
                <p className="text-xs text-muted line-clamp-2">{b.subtitle}</p>
                <div className="flex items-center gap-3 pt-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(b.id);
                      setTitle(b.title);
                      setSubtitle(b.subtitle);
                      setCtaText(b.cta_text);
                      setCtaLink(b.cta_link);
                      setImageUrl(b.image_url);
                      setSection(b.section === 'featured' ? 'featured' : 'hero');
                      setSortOrder(String(b.sort_order));
                      setIsActive(b.is_active === 1);
                    }}
                    className="font-medium text-primary hover:underline cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(b.id)}
                    className="text-rose-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 theme-card p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-heading flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-primary" />
              {editingId ? 'Edit Banner' : 'New Banner'}
            </h2>
            {editingId && (
              <button type="button" onClick={reset} className="text-xs text-muted cursor-pointer">
                Cancel
              </button>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Section
            </label>
            <Select
              value={section}
              onChange={(e) => setSection(e.target.value as 'hero' | 'featured')}
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            >
              <option value="hero">Hero Slider</option>
              <option value="featured">Featured Promo Banner</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Headline *
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Subtitle
            </label>
            <textarea
              rows={2}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                CTA Label
              </label>
              <input
                value={ctaText}
                onChange={(e) => setCtaText(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                CTA Link
              </label>
              <input
                value={ctaLink}
                onChange={(e) => setCtaLink(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Image
            </label>
            <div className="flex gap-2">
              <input
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                className="flex-1 px-3 py-2 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
              <label className="px-3 py-2 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface cursor-pointer inline-flex items-center gap-1">
                <Upload className="w-3.5 h-3.5" />
                Upload
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="accent-primary"
            />
            <span>Active on homepage</span>
          </label>
          <button
            type="submit"
            className="w-full py-2.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
          >
            {editingId ? 'Update Banner' : 'Save Banner'}
          </button>
        </form>
      </div>
    </div>
  );
}
