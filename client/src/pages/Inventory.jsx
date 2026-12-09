import { useState, useMemo, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus, Search, Package, Edit2, Trash2, X, AlertTriangle,
  ChevronLeft, ChevronRight, RefreshCw,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import inventoryData from '../data/inventory.json';
import { CATEGORIES, STOCK_STATUS } from '../utils/constants';
import { api } from '../services/api';
import {
  formatCurrency, getStockStatus, getExpiryStatus, getDaysUntilExpiry,
} from '../utils/formatters';

const ITEMS_PER_PAGE = 10;

function normalizeProduct(p) {
  return {
    id: p.id,
    name: p.name,
    nameHindi: p.name_hindi ?? p.nameHindi ?? null,
    category: p.category,
    stock: Number(p.stock ?? 0),
    unit: p.unit || 'pkt',
    costPrice: Number(p.cost_price ?? p.costPrice ?? 0),
    sellPrice: Number(p.sell_price ?? p.sellPrice ?? 0),
    minStock: Number(p.min_stock ?? p.minStock ?? 5),
    expiryDate: p.expiry_date ?? p.expiryDate ?? null,
    barcode: p.barcode ?? null,
    lastSoldDate: p.last_sold_date ?? p.lastSoldDate ?? null,
  };
}

export default function Inventory() {
  const { state, dispatch } = useApp();
  const { language } = state;
  const [searchParams, setSearchParams] = useSearchParams();

  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isLive, setIsLive] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);

  const searchQuery = searchParams.get('search') || '';
  const setSearchQuery = (val) => {
    const next = new URLSearchParams(searchParams);
    if (val) next.set('search', val);
    else next.delete('search');
    setSearchParams(next, { replace: true });
  };

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [stockFilter, setStockFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name');
  const [sortDir, setSortDir] = useState('asc');
  const [currentPage, setCurrentPage] = useState(1);
  const [showModal, setShowModal] = useState(false);
  const [editProduct, setEditProduct] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(null);
  const [nowMs] = useState(() => Date.now());

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.getProducts({ limit: 200 });
      setProducts(Array.isArray(data) ? data.map(normalizeProduct) : []);
      setIsLive(true);
    } catch {
      setProducts(inventoryData.map(normalizeProduct));
      setIsLive(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.getProducts({ limit: 200 })
      .then((data) => {
        if (!active) return;
        setProducts(Array.isArray(data) ? data.map(normalizeProduct) : []);
        setIsLive(true);
      })
      .catch(() => {
        if (!active) return;
        setProducts(inventoryData.map(normalizeProduct));
        setIsLive(false);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  /* ---- Filtering + Sorting + Pagination ---- */
  const filtered = useMemo(() => {
    let result = [...products];

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (p) => p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q),
      );
    }
    if (selectedCategory !== 'All') {
      result = result.filter((p) => p.category === selectedCategory);
    }
    if (stockFilter !== 'all') {
      result = result.filter((p) => {
        const status = getStockStatus(p.stock, p.minStock);
        if (stockFilter === 'low') return status === 'LOW' || status === 'OUT';
        if (stockFilter === 'expiring') {
          return p.expiryDate && getDaysUntilExpiry(p.expiryDate, nowMs) <= 15;
        }
        return true;
      });
    }

    result.sort((a, b) => {
      let valA;
      let valB;
      switch (sortBy) {
        case 'name': valA = a.name.toLowerCase(); valB = b.name.toLowerCase(); break;
        case 'stock': valA = a.stock; valB = b.stock; break;
        case 'price': valA = a.sellPrice; valB = b.sellPrice; break;
        case 'expiry':
          valA = a.expiryDate ? new Date(a.expiryDate).getTime() : Infinity;
          valB = b.expiryDate ? new Date(b.expiryDate).getTime() : Infinity;
          break;
        default: valA = a.name; valB = b.name;
      }
      if (valA < valB) return sortDir === 'asc' ? -1 : 1;
      if (valA > valB) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });

    return result;
  }, [products, searchQuery, selectedCategory, stockFilter, sortBy, sortDir, nowMs]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = filtered.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  /* ---- Stats ---- */
  const totalProducts = products.length;
  const lowStockCount = products.filter((p) => {
    const st = getStockStatus(p.stock, p.minStock);
    return st === 'LOW' || st === 'OUT';
  }).length;
  const expiringCount = products.filter((p) => {
    if (!p.expiryDate || p.stock <= 0) return false;
    return getDaysUntilExpiry(p.expiryDate, nowMs) <= 15;
  }).length;
  const totalValue = products.reduce((sum, p) => sum + p.stock * p.costPrice, 0);

  /* ---- Handlers ---- */
  const handleSort = (col) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortBy(col); setSortDir('asc'); }
  };

  const handleDelete = async (id) => {
    setErrorMsg(null);
    if (isLive) {
      try {
        await api.deleteProduct(id);
        setProducts((prev) => prev.filter((p) => p.id !== id));
      } catch (err) {
        setErrorMsg(`Failed to delete product: ${err.message}`);
      }
    } else {
      setProducts((prev) => prev.filter((p) => p.id !== id));
    }
    setShowDeleteConfirm(null);
  };

  const handleSave = async (formData) => {
    setSaving(true);
    setErrorMsg(null);
    const payload = {
      name: formData.name,
      category: formData.category,
      stock: formData.stock,
      min_stock: formData.minStock,
      cost_price: formData.costPrice,
      sell_price: formData.sellPrice,
      unit: formData.unit,
      expiry_date: formData.expiryDate || null,
    };

    try {
      if (isLive) {
        if (editProduct) {
          const updated = await api.updateProduct(editProduct.id, payload);
          setProducts((prev) => prev.map((p) => (p.id === editProduct.id ? normalizeProduct(updated) : p)));
        } else {
          const created = await api.createProduct(payload);
          setProducts((prev) => [...prev, normalizeProduct(created)]);
          dispatch({
            type: 'ADD_NOTIFICATION',
            payload: { title: `Product added: ${created.name}`, time: 'Just now', type: 'inventory' },
          });
        }
      } else if (editProduct) {
        setProducts((prev) => prev.map((p) => (p.id === editProduct.id ? { ...p, ...formData } : p)));
      } else {
        const maxId = products.length > 0 ? Math.max(...products.map((p) => p.id)) : 0;
        setProducts((prev) => [...prev, { id: maxId + 1, ...formData }]);
      }
      setShowModal(false);
      setEditProduct(null);
    } catch (err) {
      setErrorMsg(`Failed to save product: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageWrapper title="Inventory" titleHi="इन्वेंटरी">
      {!isLive && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs flex items-center justify-between">
          <span>Offline demo mode. Showing local sample inventory because the backend is unreachable.</span>
          <button onClick={fetchProducts} className="font-semibold underline cursor-pointer">Retry</button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-sm flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: language === 'hi' ? 'कुल प्रोडक्ट' : 'Total Products', value: totalProducts, color: 'text-primary-600', bg: 'bg-primary-50 dark:bg-primary-900/30' },
          { label: language === 'hi' ? 'कम स्टॉक' : 'Low Stock', value: lowStockCount, color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-900/30' },
          { label: language === 'hi' ? 'एक्सपायरिंग' : 'Expiring ≤15d', value: expiringCount, color: 'text-red-600', bg: 'bg-red-50 dark:bg-red-900/30' },
          { label: language === 'hi' ? 'स्टॉक मूल्य' : 'Stock Value', value: formatCurrency(totalValue), color: 'text-blue-600', bg: 'bg-blue-50 dark:bg-blue-900/30' },
        ].map((stat, i) => (
          <motion.div key={i} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
            className={`${stat.bg} rounded-xl p-3 lg:p-4`}>
            <p className={`text-xl lg:text-2xl font-bold ${stat.color}`}>{stat.value}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{stat.label}</p>
          </motion.div>
        ))}
      </div>

      {/* Toolbar */}
      <div className="glass-card p-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="flex items-center gap-2 bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 flex-1 border border-transparent focus-within:border-primary-300">
            <Search className="w-4 h-4 text-gray-400 shrink-0" />
            <input
              type="text"
              placeholder={language === 'hi' ? 'प्रोडक्ट खोजें...' : 'Search products...'}
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
              className="bg-transparent text-sm outline-none w-full text-gray-700 dark:text-gray-200"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="text-gray-400 hover:text-gray-600 cursor-pointer"><X className="w-4 h-4" /></button>
            )}
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => { setSelectedCategory(e.target.value); setCurrentPage(1); }}
            className="bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 text-sm text-gray-700 dark:text-gray-200 border border-transparent focus:border-primary-300 outline-none"
          >
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>

          <select
            value={stockFilter}
            onChange={(e) => { setStockFilter(e.target.value); setCurrentPage(1); }}
            className="bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 text-sm text-gray-700 dark:text-gray-200 border border-transparent focus:border-primary-300 outline-none"
          >
            <option value="all">{language === 'hi' ? 'सब स्टॉक' : 'All Stock'}</option>
            <option value="low">{language === 'hi' ? 'कम / खत्म' : 'Low / Out'}</option>
            <option value="expiring">{language === 'hi' ? 'एक्सपायरिंग' : 'Expiring ≤15d'}</option>
          </select>

          <button
            onClick={fetchProducts}
            className="px-3 py-2 rounded-xl text-sm text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 flex items-center justify-center cursor-pointer"
            aria-label="Refresh inventory"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={() => { setEditProduct(null); setShowModal(true); }}
            className="gradient-primary text-white px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 hover:shadow-lg transition-shadow shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {language === 'hi' ? 'नया प्रोडक्ट' : 'Add Product'}
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="glass-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 dark:border-gray-800">
                {[
                  { key: 'name', label: language === 'hi' ? 'प्रोडक्ट' : 'Product' },
                  { key: 'stock', label: language === 'hi' ? 'स्टॉक' : 'Stock' },
                  { key: 'price', label: language === 'hi' ? 'कीमत' : 'Price' },
                  { key: 'expiry', label: language === 'hi' ? 'एक्सपायरी' : 'Expiry' },
                  { key: 'status', label: language === 'hi' ? 'स्थिति' : 'Status', noSort: true },
                  { key: 'actions', label: '', noSort: true },
                ].map((col) => (
                  <th
                    key={col.key}
                    className={`px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400
                      ${!col.noSort ? 'cursor-pointer hover:text-gray-700 dark:hover:text-gray-200 select-none' : ''}`}
                    onClick={() => !col.noSort && handleSort(col.key)}
                  >
                    <span className="flex items-center gap-1">
                      {col.label}
                      {sortBy === col.key && <span className="text-primary-500">{sortDir === 'asc' ? '↑' : '↓'}</span>}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && products.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-gray-400">Loading inventory...</td>
                </tr>
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-gray-400">
                    <Package className="w-10 h-10 mx-auto mb-2 text-gray-300" />
                    <p>{language === 'hi' ? 'कोई प्रोडक्ट नहीं मिला' : 'No products found'}</p>
                  </td>
                </tr>
              ) : (
                paginated.map((product, idx) => {
                  const stockStatus = getStockStatus(product.stock, product.minStock);
                  const statusConfig = STOCK_STATUS[stockStatus] || STOCK_STATUS.OK;
                  const expiry = getExpiryStatus(product.expiryDate, nowMs);
                  const margin = product.sellPrice - product.costPrice;

                  return (
                    <motion.tr
                      key={product.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: idx * 0.02 }}
                      className="border-b border-gray-50 dark:border-gray-800/50 hover:bg-gray-50/50 dark:hover:bg-gray-800/30 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div>
                          <p className="font-medium text-gray-800 dark:text-gray-200">{product.name}</p>
                          <p className="text-[11px] text-gray-400">{product.category} • {product.unit}</p>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-gray-800 dark:text-gray-200">{product.stock}</span>
                        <span className="text-gray-400 text-xs ml-1">/ min {product.minStock}</span>
                      </td>
                      <td className="px-4 py-3">
                        <div>
                          <p className="font-semibold text-gray-800 dark:text-gray-200">{formatCurrency(product.sellPrice)}</p>
                          <p className="text-[11px] text-gray-400">Cost: {formatCurrency(product.costPrice)} • +{formatCurrency(margin)}</p>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {product.expiryDate ? (
                          <span className={`badge badge-${expiry.color}`}>
                            {expiry.label}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">N/A</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`badge badge-${statusConfig.color}`}>
                          {language === 'hi' ? statusConfig.labelHi : statusConfig.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => { setEditProduct(product); setShowModal(true); }}
                            className="p-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/30 text-gray-400 hover:text-blue-600 transition-colors cursor-pointer"
                            aria-label="Edit product"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setShowDeleteConfirm(product)}
                            className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 text-gray-400 hover:text-red-600 transition-colors cursor-pointer"
                            aria-label="Delete product"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {filtered.length > ITEMS_PER_PAGE && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 dark:border-gray-800">
            <p className="text-xs text-gray-500">
              {language === 'hi'
                ? `${filtered.length} में से ${(safePage - 1) * ITEMS_PER_PAGE + 1}-${Math.min(safePage * ITEMS_PER_PAGE, filtered.length)} दिखा रहे हैं`
                : `Showing ${(safePage - 1) * ITEMS_PER_PAGE + 1}-${Math.min(safePage * ITEMS_PER_PAGE, filtered.length)} of ${filtered.length}`}
            </p>
            <div className="flex items-center gap-1">
              <button onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={safePage === 1}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer">
                <ChevronLeft className="w-4 h-4" />
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                <button key={page} onClick={() => setCurrentPage(page)}
                  className={`w-8 h-8 rounded-lg text-xs font-medium transition-colors cursor-pointer ${page === safePage ? 'bg-primary-500 text-white' : 'hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-400'}`}>
                  {page}
                </button>
              ))}
              <button onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={safePage === totalPages}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ===== Add/Edit Modal ===== */}
      <AnimatePresence>
        {showModal && (
          <ProductModal
            product={editProduct}
            saving={saving}
            onSave={handleSave}
            onClose={() => { setShowModal(false); setEditProduct(null); }}
            language={language}
          />
        )}
      </AnimatePresence>

      {/* ===== Delete Confirm ===== */}
      <AnimatePresence>
        {showDeleteConfirm && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setShowDeleteConfirm(null)}>
            <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}
              className="bg-white dark:bg-surface-dark rounded-2xl p-6 max-w-sm w-full shadow-xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 rounded-xl bg-red-50 dark:bg-red-900/30"><AlertTriangle className="w-5 h-5 text-red-600" /></div>
                <h3 className="font-semibold text-gray-800 dark:text-white">Delete Product?</h3>
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-400 mb-5">
                Are you sure you want to delete <strong>{showDeleteConfirm.name}</strong>? This action cannot be undone.
              </p>
              <div className="flex gap-3 justify-end">
                <button onClick={() => setShowDeleteConfirm(null)}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer">Cancel</button>
                <button onClick={() => handleDelete(showDeleteConfirm.id)}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-white bg-red-600 hover:bg-red-700 transition-colors cursor-pointer">Delete</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </PageWrapper>
  );
}

/* ===== Product Add/Edit Modal ===== */
function ProductModal({ product, saving, onSave, onClose, language }) {
  const [form, setForm] = useState({
    name: product?.name ?? '',
    category: product?.category ?? 'Grocery',
    stock: product?.stock ?? 0,
    costPrice: product?.costPrice ?? 0,
    sellPrice: product?.sellPrice ?? 0,
    unit: product?.unit ?? 'pkt',
    expiryDate: product?.expiryDate ?? '',
    minStock: product?.minStock ?? 5,
  });

  const categoryOptions = useMemo(() => {
    const base = CATEGORIES.filter((c) => c !== 'All');
    if (form.category && !base.includes(form.category)) {
      return [form.category, ...base];
    }
    return base;
  }, [form.category]);

  const unitOptions = useMemo(() => {
    const base = ['pkt', 'pcs', 'pc', 'bottle', 'bag', 'jar', 'sachet', 'kg', 'L'];
    if (form.unit && !base.includes(form.unit)) {
      return [form.unit, ...base];
    }
    return base;
  }, [form.unit]);

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({
      ...form,
      stock: Math.max(0, Number(form.stock)),
      costPrice: Math.max(0, Number(form.costPrice)),
      sellPrice: Math.max(0, Number(form.sellPrice)),
      minStock: Math.max(0, Number(form.minStock)),
      expiryDate: form.expiryDate || null,
      lastSoldDate: product?.lastSoldDate || new Date().toISOString().split('T')[0],
    });
  };

  const fields = [
    { key: 'name', label: 'Product Name', labelHi: 'प्रोडक्ट का नाम', type: 'text', required: true },
    { key: 'category', label: 'Category', labelHi: 'श्रेणी', type: 'select', options: categoryOptions },
    { key: 'stock', label: 'Current Stock', labelHi: 'मौजूदा स्टॉक', type: 'number', min: 0 },
    { key: 'minStock', label: 'Minimum Stock Level', labelHi: 'न्यूनतम स्टॉक', type: 'number', min: 0 },
    { key: 'costPrice', label: 'Cost Price (₹)', labelHi: 'लागत मूल्य (₹)', type: 'number', min: 0 },
    { key: 'sellPrice', label: 'Selling Price (₹)', labelHi: 'बिक्री मूल्य (₹)', type: 'number', min: 0 },
    { key: 'unit', label: 'Unit', labelHi: 'इकाई', type: 'select', options: unitOptions },
    { key: 'expiryDate', label: 'Expiry Date', labelHi: 'एक्सपायरी तारीख', type: 'date' },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }}
        className="bg-white dark:bg-surface-dark rounded-2xl p-6 max-w-lg w-full shadow-xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-lg font-bold text-gray-800 dark:text-white">
            {product
              ? (language === 'hi' ? 'प्रोडक्ट बदलो' : 'Edit Product')
              : (language === 'hi' ? 'नया प्रोडक्ट जोड़ो' : 'Add New Product')}
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {fields.map((field) => (
            <div key={field.key}>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                {language === 'hi' ? field.labelHi : field.label}
              </label>
              {field.type === 'select' ? (
                <select value={form[field.key]} onChange={(e) => handleChange(field.key, e.target.value)}
                  className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2.5 text-sm text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 outline-none focus:border-primary-400">
                  {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input
                  type={field.type}
                  min={field.min}
                  step={field.type === 'number' ? 'any' : undefined}
                  value={form[field.key]}
                  onChange={(e) => handleChange(field.key, e.target.value)}
                  required={field.required}
                  className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2.5 text-sm text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 outline-none focus:border-primary-400"
                />
              )}
            </div>
          ))}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose}
              className="flex-1 px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer">
              {language === 'hi' ? 'रद्द करें' : 'Cancel'}
            </button>
            <button type="submit" disabled={saving}
              className="flex-1 gradient-primary text-white px-4 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg transition-shadow cursor-pointer disabled:opacity-60">
              {saving ? 'Saving...' : product ? (language === 'hi' ? 'सेव करो' : 'Save Changes') : (language === 'hi' ? 'जोड़ो' : 'Add Product')}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}
