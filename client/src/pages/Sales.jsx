import { useState, useMemo, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  IndianRupee, CreditCard, Banknote, Calendar,
  Download, TrendingUp, ChevronLeft, ChevronRight, Smartphone, RefreshCw,
  RotateCcw, AlertCircle, Check, Search,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import salesData from '../data/sales.json';
import { api } from '../services/api';
import { formatCurrency, formatDate, formatTime } from '../utils/formatters';

const ITEMS_PER_PAGE = 12;

function normalizeSale(s) {
  const rawItems = s.items || s.products || [];
  const rawPayments = Array.isArray(s.payments) ? s.payments : [];
  return {
    id: s.id,
    invoiceNo: s.invoice_no || `INV-${s.id}`,
    customerName: s.customer_name || s.customerName || 'Walk-in Customer',
    paymentMode: s.payment_mode || s.paymentMode || 'Cash',
    totalAmount: Number(s.total_amount ?? s.totalAmount ?? 0),
    subtotalAmount: Number(s.subtotal_amount ?? s.total_amount ?? s.totalAmount ?? 0),
    discountAmount: Number(s.discount_amount ?? 0),
    roundOffAmount: Number(s.round_off_amount ?? 0),
    payments: rawPayments.map((p) => ({
      mode: p.mode || 'Cash',
      amount: Number(p.amount ?? 0),
    })),
    isReturned: Boolean(s.is_returned),
    returnedAt: s.returned_at || null,
    timestamp: s.created_at || s.timestamp,
    notes: s.notes || null,
    products: rawItems.map((it) => ({
      name: it.product_name || it.name,
      qty: Number(it.quantity ?? it.qty ?? 1),
      unit: it.unit || 'pcs',
      price: Number(it.unit_price ?? it.price ?? 0),
    })),
  };
}

function getSaleModeSplit(sale) {
  if (sale.payments && sale.payments.length > 0) {
    const totals = { cash: 0, upi: 0, udhaar: 0 };
    sale.payments.forEach((p) => {
      const k = (p.mode || '').toLowerCase();
      if (k in totals) totals[k] += Number(p.amount || 0);
    });
    return totals;
  }
  const mode = (sale.paymentMode || 'cash').toLowerCase();
  return {
    cash: mode === 'cash' ? sale.totalAmount : 0,
    upi: mode === 'upi' ? sale.totalAmount : 0,
    udhaar: mode === 'udhaar' ? sale.totalAmount : 0,
  };
}

export default function Sales() {
  const { state, dispatch } = useApp();
  const { language } = state;

  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isLive, setIsLive] = useState(true);
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [confirmReturnId, setConfirmReturnId] = useState(null);
  const [returningId, setReturningId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [todayStr] = useState(() => new Date().toISOString().split('T')[0]);

  const showNotice = (type, text) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4000);
  };

  const fetchSales = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getSales({ limit: 200 });
      setSales(Array.isArray(data) ? data.map(normalizeSale) : []);
      setIsLive(true);
    } catch {
      setSales(salesData.map(normalizeSale));
      setIsLive(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.getSales({ limit: 200 })
      .then((data) => {
        if (!active) return;
        setSales(Array.isArray(data) ? data.map(normalizeSale) : []);
        setIsLive(true);
      })
      .catch(() => {
        if (!active) return;
        setSales(salesData.map(normalizeSale));
        setIsLive(false);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const handleReturnSale = async (sale) => {
    if (!isLive) {
      showNotice('error', 'Bill returns require a live connection to the backend server.');
      return;
    }
    setReturningId(sale.id);
    try {
      await api.returnSale(sale.id);
      setConfirmReturnId(null);
      await fetchSales();
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          title: `Invoice Returned (${sale.invoiceNo})`,
          time: 'Just now',
          type: 'sale',
        },
      });
      showNotice(
        'success',
        language === 'hi'
          ? `बिल ${sale.invoiceNo} वापस हो गया। स्टॉक और उधार अपडेट हो गया है।`
          : `Invoice ${sale.invoiceNo} returned. Stock and customer Udhaar reversed.`,
      );
    } catch (err) {
      showNotice('error', `Could not return invoice: ${err.message}`);
    } finally {
      setReturningId(null);
    }
  };

  /* ---- Stats (exclude returned invoices) ---- */
  const stats = useMemo(() => {
    const activeSales = sales.filter((s) => !s.isReturned);
    const todaySales = activeSales.filter((s) => (s.timestamp || '').startsWith(todayStr));
    let totalCash = 0;
    let totalUpi = 0;
    let totalUdhaar = 0;
    activeSales.forEach((s) => {
      const split = getSaleModeSplit(s);
      totalCash += split.cash;
      totalUpi += split.upi;
      totalUdhaar += split.udhaar;
    });
    return {
      todayRevenue: todaySales.reduce((sum, s) => sum + s.totalAmount, 0),
      todayCount: todaySales.length,
      totalRevenue: activeSales.reduce((sum, s) => sum + s.totalAmount, 0),
      totalCash: Number(totalCash.toFixed(2)),
      totalUpi: Number(totalUpi.toFixed(2)),
      totalUdhaar: Number(totalUdhaar.toFixed(2)),
      totalBills: activeSales.length,
      returnedCount: sales.length - activeSales.length,
    };
  }, [sales, todayStr]);

  /* ---- Filtering + Pagination ---- */
  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sales.filter((s) => {
      if (paymentFilter === 'returned') {
        if (!s.isReturned) return false;
      } else if (paymentFilter !== 'all') {
        if (s.isReturned || s.paymentMode.toLowerCase() !== paymentFilter) return false;
      }
      if (q) {
        const hay = `${s.invoiceNo} ${s.customerName} ${s.products.map((p) => p.name).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sales, paymentFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = filtered.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  const handleExportCsv = () => {
    const header = ['Invoice No', 'Customer', 'Payment Mode', 'Total Amount', 'Status', 'Timestamp', 'Items'];
    const rows = filtered.map((s) => [
      s.invoiceNo,
      `"${(s.customerName || 'Walk-in Customer').replace(/"/g, '""')}"`,
      s.paymentMode,
      s.totalAmount,
      s.isReturned ? 'Returned' : 'Completed',
      s.timestamp || '',
      `"${s.products.map((p) => `${p.name} x${p.qty}`).join('; ').replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `smartdukaan_sales_${todayStr}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <PageWrapper title="Sales" titleHi="बिक्री">
      {!isLive && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs flex items-center justify-between">
          <span>Offline demo mode. Showing local sample sales because the backend is unreachable.</span>
          <button onClick={fetchSales} className="font-semibold underline cursor-pointer">Retry</button>
        </div>
      )}

      {notice && (
        <div className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${notice.type === 'error'
            ? 'bg-red-500/10 border-red-500/20 text-red-700'
            : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700'
          }`}>
          {notice.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: language === 'hi' ? 'आज की बिक्री' : "Today's Revenue", value: formatCurrency(stats.todayRevenue), sub: `${stats.todayCount} active bills`, icon: IndianRupee, bg: 'bg-green-50 dark:bg-green-900/30', color: 'text-green-600' },
          { label: language === 'hi' ? 'कुल बिक्री' : 'Total Revenue', value: formatCurrency(stats.totalRevenue), sub: `${stats.totalBills} active · ${stats.returnedCount} returned`, icon: TrendingUp, bg: 'bg-blue-50 dark:bg-blue-900/30', color: 'text-blue-600' },
          { label: language === 'hi' ? 'नकद / UPI' : 'Cash / UPI', value: formatCurrency(stats.totalCash + stats.totalUpi), sub: `Cash ${formatCurrency(stats.totalCash)} • UPI ${formatCurrency(stats.totalUpi)}`, icon: Banknote, bg: 'bg-emerald-50 dark:bg-emerald-900/30', color: 'text-emerald-600' },
          { label: language === 'hi' ? 'उधार' : 'Udhaar', value: formatCurrency(stats.totalUdhaar), icon: CreditCard, bg: 'bg-amber-50 dark:bg-amber-900/30', color: 'text-amber-600' },
        ].map((s, i) => (
          <motion.div key={i} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
            className={`${s.bg} rounded-xl p-4`}>
            <s.icon className={`w-5 h-5 ${s.color} mb-2`} />
            <p className={`text-xl font-bold ${s.color}`}>{s.value}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{s.label}</p>
            {s.sub && <p className="text-[11px] text-gray-400 mt-0.5 truncate">{s.sub}</p>}
          </motion.div>
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-wrap">
        <div className="flex flex-wrap bg-gray-100 dark:bg-gray-800 rounded-xl p-1 gap-1">
          {[
            { key: 'all', label: language === 'hi' ? 'सब' : 'All' },
            { key: 'cash', label: language === 'hi' ? 'नकद' : 'Cash' },
            { key: 'upi', label: 'UPI' },
            { key: 'udhaar', label: language === 'hi' ? 'उधार' : 'Udhaar' },
            { key: 'returned', label: language === 'hi' ? `वापस (${stats.returnedCount})` : `Returned (${stats.returnedCount})` },
          ].map((f) => (
            <button key={f.key} onClick={() => { setPaymentFilter(f.key); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${paymentFilter === f.key ? 'bg-white dark:bg-gray-700 text-gray-800 dark:text-white shadow-sm' : 'text-gray-500'}`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 flex-1 min-w-[200px] sm:max-w-xs bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-1.5">
          <Search className="w-3.5 h-3.5 text-gray-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
            placeholder={language === 'hi' ? 'बिल नंबर या ग्राहक खोजें...' : 'Search invoice, customer, item...'}
            className="w-full bg-transparent text-xs outline-none text-gray-700 dark:text-gray-200"
          />
        </div>
        <div className="sm:ml-auto flex items-center gap-2">
          <button
            onClick={fetchSales}
            className="p-2 rounded-xl text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 cursor-pointer"
            aria-label="Refresh sales"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={handleExportCsv}
            className="px-3 py-2 rounded-xl text-xs font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Sales List */}
      <div className="space-y-3">
        {loading && sales.length === 0 ? (
          <div className="glass-card p-10 text-center text-gray-400">Loading sales history...</div>
        ) : paginated.length === 0 ? (
          <div className="glass-card p-10 text-center text-gray-400">No sales found for this filter.</div>
        ) : (
          paginated.map((sale, idx) => {
            const mode = sale.paymentMode.toLowerCase();
            const isConfirming = confirmReturnId === sale.id;
            return (
              <motion.div
                key={sale.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.03 }}
                className={`glass-card p-4 ${sale.isReturned ? 'opacity-75 border border-red-200/70' : ''}`}
              >
                <div className="flex items-start gap-3">
                  {/* Payment icon */}
                  <div className={`mt-0.5 p-2 rounded-xl shrink-0 ${sale.isReturned
                      ? 'bg-red-50 dark:bg-red-900/20'
                      : mode === 'udhaar'
                        ? 'bg-amber-50 dark:bg-amber-900/20'
                        : mode === 'upi'
                          ? 'bg-blue-50 dark:bg-blue-900/20'
                          : 'bg-green-50 dark:bg-green-900/20'
                    }`}>
                    {sale.isReturned
                      ? <RotateCcw className="w-4 h-4 text-red-600" />
                      : mode === 'udhaar'
                        ? <CreditCard className="w-4 h-4 text-amber-600" />
                        : mode === 'upi'
                          ? <Smartphone className="w-4 h-4 text-blue-600" />
                          : <Banknote className="w-4 h-4 text-green-600" />}
                  </div>

                  {/* Details */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-gray-800 dark:text-white truncate">
                        {sale.invoiceNo} · {sale.customerName}
                      </p>
                      <span className={`text-sm font-bold shrink-0 ${sale.isReturned
                          ? 'text-red-500 line-through'
                          : mode === 'udhaar' ? 'text-amber-600' : mode === 'upi' ? 'text-blue-600' : 'text-green-600'
                        }`}>
                        {formatCurrency(sale.totalAmount)}
                      </span>
                    </div>

                    {/* Products */}
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {sale.products.map((p, pi) => (
                        <span key={pi} className="text-[11px] bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 px-2 py-0.5 rounded-full">
                          {p.name} ×{p.qty}
                        </span>
                      ))}
                    </div>

                    {/* Meta & Actions */}
                    <div className="flex flex-wrap items-center gap-2.5 mt-2.5 text-[11px] text-gray-400">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {formatDate(sale.timestamp)} • {formatTime(sale.timestamp)}
                      </span>
                      <span className={`badge ${mode === 'udhaar' ? 'badge-warning' : mode === 'upi' ? 'badge-info' : 'badge-success'}`}>
                        {mode === 'udhaar'
                          ? (language === 'hi' ? 'उधार' : 'Udhaar')
                          : mode === 'upi'
                            ? 'UPI'
                            : (language === 'hi' ? 'नकद' : 'Cash')}
                      </span>
                      {sale.payments.length > 1 && (
                        <span className="text-[11px] text-gray-500">
                          Split: {sale.payments.map((p) => `${p.mode} ${formatCurrency(p.amount)}`).join(' + ')}
                        </span>
                      )}
                      {sale.discountAmount > 0 && (
                        <span className="text-[11px] text-emerald-700 font-medium">
                          Discount: -{formatCurrency(sale.discountAmount)}
                        </span>
                      )}
                      {sale.isReturned ? (
                        <span className="ml-auto rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                          {language === 'hi' ? 'वापस (Returned)' : 'Returned'}
                        </span>
                      ) : isLive && (
                        <div className="ml-auto flex items-center gap-1.5">
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={returningId === sale.id}
                                onClick={() => handleReturnSale(sale)}
                                className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700 cursor-pointer disabled:opacity-60"
                              >
                                {returningId === sale.id ? 'Returning...' : 'Confirm Return'}
                              </button>
                              <button
                                type="button"
                                disabled={returningId === sale.id}
                                onClick={() => setConfirmReturnId(null)}
                                className="rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmReturnId(sale.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              {language === 'hi' ? 'वापस लें' : 'Return Bill'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={safePage === 1}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 disabled:opacity-30 cursor-pointer">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm text-gray-500">{safePage} / {totalPages}</span>
          <button onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={safePage === totalPages}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 disabled:opacity-30 cursor-pointer">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </PageWrapper>
  );
}
