import {FolderTree, Package, Plus, Trash2, Upload, X} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {MediaImage} from '../../components/common/MediaImage';
import {SearchInput} from '../../components/common/SearchInput';
import {useStore} from '../../context/StoreContext';
import {apiFetch} from '../../lib/api';
import {formatMoney} from '../../lib/format';
import type {Category, Pagination, Product} from '../../types';
import {Select} from '../../components/common/Select';

export function SellerCategoriesTab() {
  const {addToast} = useStore();
  const [categories, setCategories] = useState<Category[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [sortOrder, setSortOrder] = useState('0');
  const [isActive, setIsActive] = useState(true);

  const load = async () => {
    const res = await apiFetch<{items: Category[]}>('/api/seller/categories');
    setCategories(res.items);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const resetForm = () => {
    setEditingId(null);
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
      const res = await apiFetch<{urls: string[]}>('/api/seller/upload', {
        method: 'POST',
        body: fd,
      });
      setImageUrl(res.urls[0]);
      addToast('Category image uploaded.');
    } catch (err: any) {
      addToast(err?.message || 'Upload failed.', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      parent_id: parentId ? Number(parentId) : null,
      name,
      description,
      image_url: imageUrl,
      sort_order: Number(sortOrder) || 0,
      is_active: isActive,
    };
    try {
      if (editingId) {
        await apiFetch(`/api/seller/categories/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Category updated.');
      } else {
        await apiFetch('/api/seller/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Category created.');
      }
      resetForm();
      load();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/seller/categories/${id}`, {method: 'DELETE'});
      addToast('Category deleted.');
      load();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-heading">
          Shop Categories
        </h1>
        <p className="text-sm text-muted">
          Create your own aisles and subcategories to organize products inside your storefront.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
          {categories.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <FolderTree className="w-6 h-6 text-primary mx-auto" />
              <p className="text-sm font-medium text-heading">No categories yet</p>
              <p className="text-xs text-muted">
                Create your first category on the right before adding products.
              </p>
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-surface border-b border-border text-muted">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Category</th>
                  <th className="px-4 py-3 text-right font-medium">Products</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {categories.map((c) => (
                  <tr key={c.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-[var(--ab-radius-input)] overflow-hidden bg-surface shrink-0">
                          <MediaImage src={c.image_url} alt={c.name} />
                        </div>
                        <div>
                          <p className="font-semibold text-heading text-sm">
                            {c.parent_name ? `↳ ${c.name}` : c.name}
                          </p>
                          {c.parent_name && (
                            <p className="text-[11px] text-muted">Parent: {c.parent_name}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {c.product_count ?? 0}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          c.is_active ? 'text-primary font-semibold' : 'text-muted'
                        }
                      >
                        {c.is_active ? 'Active' : 'Hidden'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(c.id);
                          setName(c.name);
                          setParentId(c.parent_id ? String(c.parent_id) : '');
                          setDescription(c.description || '');
                          setImageUrl(c.image_url || '');
                          setSortOrder(String(c.sort_order));
                          setIsActive(c.is_active === 1);
                        }}
                        className="text-primary font-medium hover:underline cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(c.id)}
                        aria-label={`Delete ${c.name}`}
                        className="text-muted hover:text-rose-600 cursor-pointer align-middle"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-bg border border-border rounded-[var(--ab-radius-card)] p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-heading flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-primary" />
              {editingId ? 'Edit Category' : 'Add Shop Category'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-muted hover:underline cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Category Name *
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Organic Honey & Oils"
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-heading mb-1">
              Parent Category (optional)
            </label>
            <Select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Sort Order
              </label>
              <input
                type="number"
                min="0"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Category Image
              </label>
              <label className="h-9 px-3 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface cursor-pointer inline-flex items-center justify-center gap-1.5 w-full">
                <Upload className="w-3.5 h-3.5" />
                {imageUrl ? 'Replace' : 'Upload'}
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
            <span>Visible to customers</span>
          </label>
          <button
            type="submit"
            className="w-full h-9 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
          >
            {editingId ? 'Update Category' : 'Create Category'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function SellerProductsTab() {
  const {settings, addToast} = useStore();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterCatId, setFilterCatId] = useState('');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState('150');
  const [discountPrice, setDiscountPrice] = useState('');
  const [extraFee, setExtraFee] = useState('0');
  const [unit, setUnit] = useState('1 kg');
  const [stockQuantity, setStockQuantity] = useState('25');
  const [lowThreshold, setLowThreshold] = useState('10');
  const [isActive, setIsActive] = useState(true);
  const [description, setDescription] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  const loadData = async (searchOverride?: string, pageOverride?: number) => {
    setLoading(true);
    try {
      const qSearch = searchOverride !== undefined ? searchOverride : search;
      const qPage = pageOverride !== undefined ? pageOverride : page;
      const p = new URLSearchParams({page: String(qPage), limit: '20'});
      if (qSearch.trim()) p.set('search', qSearch.trim());
      if (filterCatId) p.set('categoryId', filterCatId);

      const [prodRes, catRes] = await Promise.all([
        apiFetch<{items: Product[]; pagination: Pagination}>(
          `/api/seller/products?${p.toString()}`
        ),
        apiFetch<{items: Category[]}>('/api/seller/categories'),
      ]);
      setProducts(prodRes.items);
      setPagination(prodRes.pagination);
      setCategories(catRes.items);
    } catch (err: any) {
      addToast(err?.message || 'Could not load products.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [page, filterCatId]);

  const openCreateModal = () => {
    setEditing(null);
    setName('');
    setSku(`SHP-${Math.floor(1000 + Math.random() * 9000)}`);
    setCategoryId(categories[0]?.id ? String(categories[0].id) : '');
    setPrice('150');
    setDiscountPrice('');
    setExtraFee('0');
    setUnit('1 kg');
    setStockQuantity('25');
    setLowThreshold('10');
    setIsActive(true);
    setDescription('');
    setImages([]);
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditing(p);
    setName(p.name);
    setSku(p.sku);
    setCategoryId(p.category_id ? String(p.category_id) : '');
    setPrice(String(p.price));
    setDiscountPrice(p.discount_price !== null ? String(p.discount_price) : '');
    setExtraFee(String(p.extra_fee ?? 0));
    setUnit(p.unit);
    setStockQuantity(String(p.stock_quantity));
    setLowThreshold(String(p.low_stock_threshold));
    setIsActive(p.is_active === 1);
    setDescription(p.description || '');
    setImages(p.images?.map((i) => i.image_url) || []);
    setModalOpen(true);
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('images', f));
      const res = await apiFetch<{urls: string[]}>('/api/seller/upload', {
        method: 'POST',
        body: fd,
      });
      setImages((prev) => [...prev, ...res.urls]);
      addToast(`Uploaded ${res.urls.length} image(s).`);
    } catch (err: any) {
      addToast(err?.message || 'Upload failed.', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      category_id: categoryId ? Number(categoryId) : null,
      name,
      sku,
      description,
      price: Number(price),
      discount_price: discountPrice ? Number(discountPrice) : null,
      extra_fee: Number(extraFee) || 0,
      unit,
      stock_quantity: Number(stockQuantity),
      low_stock_threshold: Number(lowThreshold),
      is_active: isActive,
      images,
    };
    try {
      if (editing) {
        await apiFetch(`/api/seller/products/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Product updated.');
      } else {
        await apiFetch('/api/seller/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Product published to your shop.');
      }
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/seller/products/${id}`, {method: 'DELETE'});
      addToast('Product deleted.');
      loadData();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-heading">
            Shop Products &amp; Pricing
          </h1>
          <p className="text-sm text-muted">
            Add products under your shop categories, set discounts, stock levels, and optional per-item packaging/service fees.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="h-9 inline-flex items-center gap-1.5 px-4 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Add Product
        </button>
      </div>

      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 flex flex-wrap items-center justify-between gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            loadData(search, 1);
          }}
          className="w-full sm:w-80"
        >
          <SearchInput
            size="sm"
            value={search}
            onChange={setSearch}
            onClear={() => {
              setPage(1);
              loadData('', 1);
            }}
            placeholder="Search your products or SKU..."
            ariaLabel="Search shop products"
          />
        </form>
        <Select
          value={filterCatId}
          onChange={(e) => {
            setFilterCatId(e.target.value);
            setPage(1);
          }}
          className="h-9 px-3 text-xs border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
        >
          <option value="">All Shop Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.parent_name ? `${c.parent_name} → ${c.name}` : c.name}
            </option>
          ))}
        </Select>
      </div>

      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-muted">Loading products...</div>
        ) : products.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Package className="w-6 h-6 text-primary mx-auto" />
            <p className="text-sm font-semibold text-heading">No products added yet</p>
            <p className="text-xs text-muted">
              Publish your first product to make it visible inside your storefront.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface border-b border-border text-muted">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Product</th>
                  <th className="px-4 py-3 text-left font-medium">Category</th>
                  <th className="px-4 py-3 text-right font-medium">Price</th>
                  <th className="px-4 py-3 text-right font-medium">Item Fee</th>
                  <th className="px-4 py-3 text-right font-medium">Stock</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-[var(--ab-radius-input)] overflow-hidden bg-surface shrink-0">
                          <MediaImage src={p.images?.[0]?.image_url} alt={p.name} />
                        </div>
                        <div>
                          <p className="font-semibold text-heading text-sm">{p.name}</p>
                          <p className="font-mono text-[11px] text-muted">
                            {p.sku} · {p.unit}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted">{p.category_name || 'Uncategorized'}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span className="font-semibold text-heading">
                        {formatMoney(p.discount_price ?? p.price, settings)}
                      </span>
                      {p.discount_price !== null && p.discount_price < p.price && (
                        <span className="block text-[11px] text-muted line-through">
                          {formatMoney(p.price, settings)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">
                      {(p.extra_fee ?? 0) > 0
                        ? formatMoney(p.extra_fee || 0, settings)
                        : '—'}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono tabular-nums font-semibold ${
                        p.stock_quantity <= p.low_stock_threshold
                          ? 'text-amber-600'
                          : 'text-text'
                      }`}
                    >
                      {p.stock_quantity}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          p.is_active ? 'text-primary font-semibold' : 'text-muted'
                        }
                      >
                        {p.is_active ? 'Active' : 'Hidden'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="px-2.5 py-1 rounded-[var(--ab-radius-btn)] border border-border text-heading font-medium hover:bg-surface cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(p.id)}
                        aria-label={`Delete ${p.name}`}
                        className="p-1 text-muted hover:text-rose-600 cursor-pointer align-middle"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-border flex items-center justify-between text-xs text-muted">
            <span>
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1 rounded border border-border disabled:opacity-50 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded border border-border disabled:opacity-50 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSaveProduct}
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[var(--ab-radius-card)] border border-border p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-display text-lg font-bold text-heading">
                {editing ? 'Edit Product' : 'Add Product to Shop'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Product Name *
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  SKU *
                </label>
                <input
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="w-full h-9 px-3 text-sm font-mono uppercase border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Shop Category
                </label>
                <Select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parent_name ? `${c.parent_name} → ${c.name}` : c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Unit (e.g. 1 kg, 500 ml, 1 box) *
                </label>
                <input
                  required
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Price *
                </label>
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Discount Price (optional)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={discountPrice}
                  onChange={(e) => setDiscountPrice(e.target.value)}
                  className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Per-Item Extra Fee (handling/crate)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={extraFee}
                  onChange={(e) => setExtraFee(e.target.value)}
                  className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Stock Quantity *
                </label>
                <input
                  required
                  type="number"
                  min="0"
                  value={stockQuantity}
                  onChange={(e) => setStockQuantity(e.target.value)}
                  className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Low-Stock Alert Threshold
                </label>
                <input
                  type="number"
                  min="0"
                  value={lowThreshold}
                  onChange={(e) => setLowThreshold(e.target.value)}
                  className="w-full h-9 px-3 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Product Description
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-heading">
                Product Images
              </label>
              <div className="flex flex-wrap gap-2">
                {images.map((url, idx) => (
                  <div
                    key={idx}
                    className="relative w-20 h-20 rounded-[var(--ab-radius-input)] overflow-hidden border border-border"
                  >
                    <img src={url} alt="" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() =>
                        setImages((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Remove image"
                      className="absolute top-1 right-1 bg-white/90 rounded-full p-0.5 text-rose-700 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <label className="w-20 h-20 rounded-[var(--ab-radius-input)] border border-dashed border-border flex flex-col items-center justify-center text-xs text-muted hover:border-primary cursor-pointer">
                  <Upload className="w-4 h-4 mb-1" />
                  <span>{uploading ? '...' : 'Upload'}</span>
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleUploadFiles}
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
              <span>Visible in public marketplace</span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
              >
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
