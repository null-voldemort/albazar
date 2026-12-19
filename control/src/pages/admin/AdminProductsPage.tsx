import {Download, Plus, Trash2, Upload, X} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {MediaImage} from '../../components/common/MediaImage';
import {Pagination} from '../../components/common/Pagination';
import {SearchInput} from '../../components/common/SearchInput';
import {TableRowsSkeleton} from '../../components/common/Skeleton';
import {useStore} from '../../context/StoreContext';
import {apiFetch, resolveApiUrl} from '../../lib/api';
import {formatMoney} from '../../lib/format';
import type {Category, Pagination as PaginationType, Product, Shop} from '../../types';
import {Select} from '../../components/common/Select';

export function AdminProductsPage() {
  const {settings, addToast, refreshBootstrap} = useStore();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [shopFilter, setShopFilter] = useState('');
  const [pagination, setPagination] = useState<PaginationType>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [editing, setEditing] = useState<Product | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [shopId, setShopId] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [price, setPrice] = useState('120');
  const [discountPrice, setDiscountPrice] = useState('');
  const [extraFee, setExtraFee] = useState('0');
  const [unit, setUnit] = useState('1 kg');
  const [stockQuantity, setStockQuantity] = useState('25');
  const [lowThreshold, setLowThreshold] = useState('10');
  const [isFeatured, setIsFeatured] = useState(false);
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
      if (shopFilter) p.set('shopId', shopFilter);
      const [prodRes, catRes, shopRes] = await Promise.all([
        apiFetch<{items: Product[]; pagination: PaginationType}>(
          `/api/admin/products?${p.toString()}`
        ),
        apiFetch<{items: Category[]}>('/api/admin/categories'),
        apiFetch<{items: Shop[]}>('/api/admin/shops').catch(() => ({items: []})),
      ]);
      setProducts(prodRes.items);
      setPagination(prodRes.pagination);
      setCategories(catRes.items);
      setShops(shopRes.items);
    } catch (err: any) {
      addToast(err?.message || 'Could not load products.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [page, shopFilter]);

  const openCreateModal = () => {
    setEditing(null);
    setName('');
    setSku(`ALB-${Math.floor(1000 + Math.random() * 9000)}`);
    const defaultShop =
      shopFilter ||
      String(shops.find((s) => s.is_official === 1)?.id || shops[0]?.id || '');
    setShopId(defaultShop);
    setCategoryId(categories[0]?.id ? String(categories[0].id) : '');
    setPrice('120');
    setDiscountPrice('');
    setExtraFee('0');
    setUnit('1 kg');
    setStockQuantity('30');
    setLowThreshold('10');
    setIsFeatured(false);
    setIsActive(true);
    setDescription('');
    setImages([]);
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditing(p);
    setName(p.name);
    setSku(p.sku);
    setShopId(p.shop_id ? String(p.shop_id) : '');
    setCategoryId(p.category_id ? String(p.category_id) : '');
    setPrice(String(p.price));
    setDiscountPrice(p.discount_price !== null ? String(p.discount_price) : '');
    setExtraFee(String(p.extra_fee ?? 0));
    setUnit(p.unit);
    setStockQuantity(String(p.stock_quantity));
    setLowThreshold(String(p.low_stock_threshold));
    setIsFeatured(p.is_featured === 1);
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
      const res = await apiFetch<{urls: string[]}>('/api/admin/upload', {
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
      shop_id: shopId ? Number(shopId) : undefined,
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
      is_featured: isFeatured,
      is_active: isActive,
      images,
    };

    try {
      if (editing) {
        await apiFetch(`/api/admin/products/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        addToast('Product updated.');
      } else {
        await apiFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast('Product created.');
      }
      setModalOpen(false);
      loadData();
      refreshBootstrap();
    } catch (err: any) {
      addToast(err?.message || 'Save failed.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/admin/products/${id}`, {method: 'DELETE'});
      addToast('Product deleted.');
      loadData();
    } catch (err: any) {
      addToast(err?.message || 'Delete failed.', 'error');
    }
  };

  const handleBulkAction = async (
    action: 'activate' | 'deactivate' | 'feature' | 'unfeature' | 'delete'
  ) => {
    if (selectedIds.length === 0) return;
    try {
      await apiFetch('/api/admin/products/bulk', {
        method: 'POST',
        body: JSON.stringify({ids: selectedIds, action}),
      });
      setSelectedIds([]);
      addToast(`Bulk action "${action}" applied.`);
      loadData();
    } catch (err: any) {
      addToast(err?.message || 'Bulk action failed.', 'error');
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{imported: number; updated: number}>(
        '/api/admin/products/import/csv',
        {
          method: 'POST',
          body: JSON.stringify({csvText}),
        }
      );
      addToast(`CSV complete: ${res.imported} created, ${res.updated} updated.`);
      setCsvModalOpen(false);
      setCsvText('');
      loadData();
    } catch (err: any) {
      addToast(err?.message || 'CSV import failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold text-heading">Products</h1>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={resolveApiUrl("/api/admin/products/export/csv")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-medium text-heading hover:bg-surface"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </a>
          <button
            type="button"
            onClick={() => setCsvModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--ab-radius-btn)] border border-border bg-bg text-xs font-medium text-heading hover:bg-surface cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold hover:bg-primary-hover cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </button>
        </div>
      </div>

      {/* Search & Bulk Actions */}
      <div className="bg-bg border border-border rounded-[var(--ab-radius-card)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              loadData(search, 1);
            }}
            className="w-full sm:w-72"
          >
            <SearchInput
              size="sm"
              value={search}
              onChange={setSearch}
              onClear={() => {
                setPage(1);
                loadData('', 1);
              }}
              placeholder="Search product name, SKU, or shop..."
              ariaLabel="Search products"
            />
          </form>
          {shops.length > 0 && (
            <Select
              value={shopFilter}
              onChange={(e) => {
                setShopFilter(e.target.value);
                setPage(1);
              }}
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

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted font-medium">
              {selectedIds.length} selected:
            </span>
            <button
              type="button"
              onClick={() => handleBulkAction('activate')}
              className="px-2.5 py-1.5 rounded-[var(--ab-radius-btn)] border border-border hover:bg-surface cursor-pointer"
            >
              Enable
            </button>
            <button
              type="button"
              onClick={() => handleBulkAction('deactivate')}
              className="px-2.5 py-1.5 rounded-[var(--ab-radius-btn)] border border-border hover:bg-surface cursor-pointer"
            >
              Disable
            </button>
            <button
              type="button"
              onClick={() => handleBulkAction('feature')}
              className="px-2.5 py-1.5 rounded-[var(--ab-radius-btn)] border border-border hover:bg-surface cursor-pointer"
            >
              Feature
            </button>
            <button
              type="button"
              onClick={() => handleBulkAction('delete')}
              className="px-2.5 py-1.5 rounded-[var(--ab-radius-btn)] border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              Delete
            </button>
          </div>
        )}
      </div>

      <div className="theme-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface border-b border-border text-xs text-muted">
              <tr>
                <th className="px-4 py-3 text-left w-8">
                  <input
                    type="checkbox"
                    checked={
                      products.length > 0 &&
                      selectedIds.length === products.length
                    }
                    onChange={(e) =>
                      setSelectedIds(
                        e.target.checked ? products.map((p) => p.id) : []
                      )
                    }
                    className="accent-primary"
                  />
                </th>
                <th className="px-4 py-3 text-left font-medium">Product</th>
                <th className="px-4 py-3 text-left font-medium">Shop &amp; Category</th>
                <th className="px-4 py-3 text-right font-medium">Price</th>
                <th className="px-4 py-3 text-right font-medium">Stock</th>
                <th className="px-4 py-3 text-left font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <TableRowsSkeleton rows={6} cols={7} />
              ) : (
                products.map((p) => (
                  <tr key={p.id} className="hover:bg-surface/60">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(p.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked
                              ? [...prev, p.id]
                              : prev.filter((id) => id !== p.id)
                          )
                        }
                        className="accent-primary"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-[var(--ab-radius-input)] overflow-hidden bg-surface shrink-0">
                          <MediaImage
                            src={p.images?.[0]?.image_url}
                            alt={p.name}
                          />
                        </div>
                        <div>
                          <p className="font-medium text-heading">
                            {p.name}
                            {p.is_featured === 1 && (
                              <span className="ml-1.5 text-xs text-primary">
                                · Featured
                              </span>
                            )}
                          </p>
                          <p className="text-xs font-mono text-muted">
                            {p.sku} · {p.unit}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <p className="font-medium text-heading">
                        {p.shop_name || 'Official Store'}
                      </p>
                      <p>{p.category_name || '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span className="font-semibold text-heading">
                        {formatMoney(p.discount_price ?? p.price, settings)}
                      </span>
                      {p.discount_price !== null &&
                        p.discount_price < p.price && (
                          <span className="block text-[11px] text-muted line-through">
                            {formatMoney(p.price, settings)}
                          </span>
                        )}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono tabular-nums text-xs font-semibold ${
                        p.stock_quantity <= p.low_stock_threshold
                          ? 'text-amber-600'
                          : 'text-text'
                      }`}
                    >
                      {p.stock_quantity}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span
                        className={
                          p.is_active ? 'text-primary font-medium' : 'text-muted'
                        }
                      >
                        {p.is_active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="px-2.5 py-1 rounded-[var(--ab-radius-btn)] border border-border text-xs font-medium text-heading hover:bg-surface cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(p.id)}
                        aria-label={`Delete ${p.name}`}
                        className="p-1.5 text-muted hover:text-rose-600 cursor-pointer align-middle"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-4">
          <Pagination pagination={pagination} onPageChange={setPage} />
        </div>
      </div>

      {/* Product Modal */}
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
                {editing ? 'Edit Product' : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-muted hover:text-heading cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Product Name *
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
                  SKU *
                </label>
                <input
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono uppercase border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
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
                  Category
                </label>
                <Select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                >
                  <option value="">Uncategorized</option>
                  {categories
                    .filter((c) => !shopId || !c.shop_id || String(c.shop_id) === shopId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.parent_name ? `${c.parent_name} → ${c.name}` : c.name}
                      </option>
                    ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Unit (e.g. 1 kg, 1 litre, 1 dozen) *
                </label>
                <input
                  required
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Regular Price *
                </label>
                <input
                  required
                  type="number"
                  step="1"
                  min="0"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Discount Price (optional)
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={discountPrice}
                  onChange={(e) => setDiscountPrice(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-heading mb-1">
                  Per-Item Extra Fee
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={extraFee}
                  onChange={(e) => setExtraFee(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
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
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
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
                  className="w-full px-3 py-2 text-sm font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-heading mb-1">
                Description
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
                Product Images (first image is primary)
              </label>
              <div className="flex flex-wrap gap-2">
                {images.map((url, idx) => (
                  <div
                    key={idx}
                    className="relative w-20 h-20 rounded-[var(--ab-radius-input)] overflow-hidden border border-border"
                  >
                    <img
                      src={url}
                      alt=""
                      className="w-full h-full object-cover"
                    />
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

            <div className="flex items-center gap-6 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="accent-primary"
                />
                <span>Featured on homepage</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="accent-primary"
                />
                <span>Visible in store</span>
              </label>
            </div>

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

      {/* CSV Import Modal */}
      {csvModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setCsvModalOpen(false)}
        >
          <form
            onSubmit={handleCsvImport}
            onClick={(e) => e.stopPropagation()}
            className="bg-bg w-full max-w-xl rounded-[var(--ab-radius-card)] border border-border p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold text-heading">
              Import Products CSV
            </h2>
            <p className="text-xs text-muted">
              Headers: <code>sku,name,category_slug,price,discount_price,unit,stock_quantity,low_stock_threshold,is_featured,is_active,description</code>
            </p>
            <textarea
              required
              rows={8}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="sku,name,category_slug,price,discount_price,unit,stock_quantity&#10;ALB-NEW-01,Miniket Rice,rice-grains,75,,1 kg,40"
              className="w-full px-3 py-2 text-xs font-mono border border-border rounded-[var(--ab-radius-input)] bg-bg text-heading"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                className="px-4 py-2 rounded-[var(--ab-radius-btn)] border border-border text-xs text-heading cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-[var(--ab-radius-btn)] bg-primary text-primary-contrast text-xs font-semibold cursor-pointer"
              >
                Import CSV
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
