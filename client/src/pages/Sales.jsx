import { useState, useMemo, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  IndianRupee, CreditCard, Banknote, Calendar,
  Download, TrendingUp, ChevronLeft, ChevronRight, Smartphone, RefreshCw,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import salesData from '../data/sales.json';
import { api } from '../services/api';
import { formatCurrency, formatDate, formatTime } from '../utils/formatters';

const ITEMS_PER_PAGE = 12;

function normalizeSale(s) {
  const rawItems = s.items || s.products || [];
  return {
    id: s.id,
    invoiceNo: s.invoice_no || `INV-${s.id}`,
    customerName: s.customer_name || s.customerName || 'Walk-in Customer',
    paymentMode: s.payment_mode || s.paymentMode || 'Cash',
    totalAmount: Number(s.total_amount ?? s.totalAmount ?? 0),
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

export default function Sales() {
  const { state } = useApp();
  const { language } = state;

  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isLive, setIsLive] = useState(true);
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [todayStr] = useState(() => new Date().toISOString().split('T')[0]);

  const fetchSales = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getSales();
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
    api.getSales()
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

  /* ---- Stats ---- */
  const stats = useMemo(() => {
    const todaySales = sales.filter((s) => (s.timestamp || '').startsWith(todayStr));
    const totalRevenue = sales.reduce((sum, s) => sum + s.totalAmount, 0);
    const totalCash = sales.filter((s) => s.paymentMode.toLowerCase() === 'cash').reduce((sum, s) => sum + s.totalAmount, 0);
    const totalUpi = sales.filter((s) => s.paymentMode.toLowerCase() === 'upi').reduce((sum, s) => sum + s.totalAmount, 0);
    const totalUdhaar = sales.filter((s) => s.paymentMode.toLowerCase() === 'udhaar').reduce((sum, s) => sum + s.totalAmount, 0);
    return {
      todayRevenue: todaySales.reduce((sum, s) => sum + s.totalAmount, 0),
      todayCount: todaySales.length,
      totalRevenue,
      totalCash,
      totalUpi,
      totalUdhaar,
      totalBills: sales.length,
    };
  }, [sales, todayStr]);

  /* ---- Filtering + Pagination ---- */
  const filtered = useMemo(() => {
    if (paymentFilter === 'all') return sales;
    return sales.filter((s) => s.paymentMode.toLowerCase() === paymentFilter);
  }, [sales, paymentFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = filtered.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  const handleExportCsv = () => {
    const header = ['Invoice No', 'Customer', 'Payment Mode', 'Total Amount', 'Timestamp', 'Items'];
    const rows = filtered.map((s) => [
      s.invoiceNo,
      `"${(s.customerName || 'Walk-in Customer').replace(/"/g, '""')}"`,
      s.paymentMode,
      s.totalAmount,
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

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: language === 'hi' ? 'आज की बिक्री' : "Today's Revenue", value: formatCurrency(stats.todayRevenue), sub: `${stats.todayCount} bills`, icon: IndianRupee, bg: 'bg-green-50 dark:bg-green-900/30', color: 'text-green-600' },
          { label: language === 'hi' ? 'कुल बिक्री' : 'Total Revenue', value: formatCurrency(stats.totalRevenue), sub: `${stats.totalBills} bills`, icon: TrendingUp, bg: 'bg-blue-50 dark:bg-blue-900/30', color: 'text-blue-600' },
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
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex bg-gray-100 dark:bg-gray-800 rounded-xl p-1 gap-1">
          {[
            { key: 'all', label: language === 'hi' ? 'सब' : 'All' },
            { key: 'cash', label: language === 'hi' ? 'नकद' : 'Cash' },
            { key: 'upi', label: 'UPI' },
            { key: 'udhaar', label: language === 'hi' ? 'उधार' : 'Udhaar' },
          ].map((f) => (
            <button key={f.key} onClick={() => { setPaymentFilter(f.key); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${paymentFilter === f.key ? 'bg-white dark:bg-gray-700 text-gray-800 dark:text-white shadow-sm' : 'text-gray-500'}`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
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
            return (
              <motion.div
                key={sale.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.03 }}
                className="glass-card p-4"
              >
                <div className="flex items-start gap-3">
                  {/* Payment icon */}
                  <div className={`mt-0.5 p-2 rounded-xl shrink-0 ${
                    mode === 'udhaar'
                      ? 'bg-amber-50 dark:bg-amber-900/20'
                      : mode === 'upi'
                        ? 'bg-blue-50 dark:bg-blue-900/20'
                        : 'bg-green-50 dark:bg-green-900/20'
                  }`}>
                    {mode === 'udhaar'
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
                      <span className={`text-sm font-bold shrink-0 ${
                        mode === 'udhaar' ? 'text-amber-600' : mode === 'upi' ? 'text-blue-600' : 'text-green-600'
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

                    {/* Meta */}
                    <div className="flex items-center gap-3 mt-2 text-[11px] text-gray-400">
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
