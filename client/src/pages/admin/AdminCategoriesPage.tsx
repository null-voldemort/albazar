import {Plus, Trash2, Upload} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {MediaImage} from '../../components/common/MediaImage';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import type {Category, Shop} from '../../types';
import {Select} from '../../components/common/Select';

export function AdminCategoriesPage() {
  const {addToast, refreshBootstrap} = useStore();
  const [categories, setCategories] = useState<Category[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [shopFilter, setShopFilter] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);

  const [shopId, setShopId] = useState('');
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [sortOrder, setSortOrder] = useState('0');
  const [isActive, setIsActive] = useState(true);

  const load = async () => {
    const q = shopFilter ? `?shopId=${encodeURIComponent(shopFilter)}` : '';
    const [catRes, shopRes] = await Promise.all([
      apiFetch<{items: Category[]}>(`/api/admin/categories${q}`),
      apiFetch<{items: Shop[]}>('/api/admin/shops').catch(() => ({items: []})),
    ]);
    setCategories(catRes.items);
    setShops(shopRes.items);
    if (!shopId && shopRes.items.length > 0) {
      const def = shopRes.items.find((s) => s.is_official === 1) || shopRes.items[0];
      setShopId(String(def.id));
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, [shopFilter]);

  const resetForm = () => {
    setEditingId(null);
    const def = shops.find((s) => s.is_official === 1) || shops[0];
    setShopId(shopFilter || (def ? String(def.id) : ''));
    setName('');
    setParentId('');
    setDescription('');
    setImageUrl('');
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
      addToast('Image uploaded.');
    } catch (err: any) {
      addToast(err?.message || 'Upload failed.', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      shop_id: shopId ? Number(shopId) : undefined,
      parent_id: parentId ? Number(parentId) : null,
      name,
      description,
      image_url: imageUrl,
      sort_order: Number(sortOrder) || 0,
      is_active: isActive,
    };
    try {
      if (editingId) {
        await apiFetch(`/api/admin/categories/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Category updated.');
      } else {
        await apiFetch('/api/admin/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Category created.');
      }
      resetForm();
      load();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/admin/categories/${id}`, {method: 'DELETE'});
      addToast('Category deleted.');
      load();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold text-heading">
          Categories & Subcategories
        </h1>
        {shops.length > 0 && (
          <Select
            value={shopFilter}
            onChange={(e) => setShopFilter(e.target.value)}
            className="h-9 px-3 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
          >
            <option value="">All Marketplace Shops</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.is_official ? `Official: ${s.name}` : s.name}
              </option>
            ))}
          </Select>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 theme-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-surface border-b border-border text-xs text-muted">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Category</th>
                <th className="px-4 py-3 text-right font-medium">Order</th>
                <th className="px-4 py-3 text-right font-medium">Products</th>
                <th className="px-4 py-3 text-left font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {categories.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-[var(--ab-radius-input)] overflow-hidden bg-surface shrink-0">
                        <MediaImage src={c.image_url} alt={c.name} />
                      </div>
                      <div>
                        <p className="font-medium text-heading">
                          {c.parent_name ? `↳ ${c.name}` : c.name}
                        </p>
                        <p className="text-xs text-muted">
                          {c.shop_name || 'Official Store'}
                          {c.parent_name ? ` · Parent: ${c.parent_name}` : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                    {c.sort_order}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                    {c.product_count ?? 0}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {c.is_active ? (
                      <span className="text-primary font-medium">Active</span>
                    ) : (
                      <span className="text-muted">Disabled</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(c.id);
                        setShopId(c.shop_id ? String(c.shop_id) : '');
                        setName(c.name);
                        setParentId(c.parent_id ? String(c.parent_id) : '');
                        setDescription(c.description || '');
                        setImageUrl(c.image_url || '');
                        setSortOrder(String(c.sort_order));
                        setIsActive(c.is_active === 1);
                      }}
                      className="text-xs font-medium text-primary hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(c.id)}
                      className="text-muted hover:text-rose-600 cursor-pointer align-middle"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 theme-card p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-heading flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-primary" />
              {editingId ? 'Edit Category' : 'New Category'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-muted hover:underline cursor-pointer"
              >
                Cancel edit
              </button>
            )}
          </div>
          {shops.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Shop / Storefront
              </label>
              <Select
                value={shopId}
                onChange={(e) => setShopId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              >
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.is_official ? `Official: ${s.name}` : s.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Name *
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Parent Category (optional)
            </label>
            <Select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            >
              <option value="">None (Top-Level Aisle)</option>
              {categories
                .filter((c) => !c.parent_id && c.id !== editingId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Sort Order
            </label>
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Image
            </label>
            <div className="flex items-center gap-2">
              <input
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="/uploads/..."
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
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="accent-primary"
            />
            <span>Active in storefront</span>
          </label>
          <button
            type="submit"
            className="w-full py-2.5 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
          >
            {editingId ? 'Update Category' : 'Create Category'}
          </button>
        </form>
      </div>
    </div>
  );
}
