import { useMemo, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  TrendingUp, TrendingDown, IndianRupee, Package,
  Mic, ScanLine, Receipt, Brain, ArrowRight,
  Banknote, CreditCard, Smartphone, ArrowUpRight,
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, AreaChart, Area,
} from 'recharts';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import salesData from '../data/sales.json';
import inventoryData from '../data/inventory.json';
import customersData from '../data/customers.json';
import insightsData from '../data/insights.json';
import { api } from '../services/api';
import {
  formatCurrency, getRelativeTime, getDaysUntilExpiry, getDaysSinceLastSold,
} from '../utils/formatters';
import { localize } from '../utils/i18n';

const fadeUp = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.4 },
};

const PIE_COLORS = ['#0f766e', '#e86f24', '#3b82f6', '#8b5cf6', '#ec4899'];

export default function Dashboard() {
  const { state } = useApp();
  const { language } = state;
  const tr = (english, hindi, marathi) => localize(language, english, hindi, marathi);
  const [liveStats, setLiveStats] = useState(null);
  const [salesForecast, setSalesForecast] = useState(null);
  const [nowMs] = useState(() => Date.now());
  const [todayStr] = useState(() => new Date().toISOString().split('T')[0]);

  useEffect(() => {
    let isMounted = true;
    api.getDashboardStats()
      .then((data) => {
        if (isMounted) setLiveStats(data);
      })
      .catch((err) => console.log('Dashboard fallback to mock data:', err.message));
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    let isMounted = true;
    api.getSalesForecast(7)
      .then((data) => { if (isMounted) setSalesForecast(data); })
      .catch(() => { /* Forecast appears after sales history is available. */ });
    return () => { isMounted = false; };
  }, []);

  /* ---- Computed stats (live backend or fallback) ---- */
  const stats = useMemo(() => {
    if (liveStats) {
      return {
        todayRevenue: liveStats.today_sales,
        todaySales: liveStats.today_orders,
        todayCash: liveStats.today_cash ?? 0,
        todayUpi: liveStats.today_upi ?? 0,
        todayUdhaar: liveStats.today_udhaar ?? 0,
        totalUdhaarPending: liveStats.pending_udhaar,
        highRiskCustomers: liveStats.high_risk_customers ?? 0,
        expiringProducts: liveStats.expiring_soon_count,
        deadStockProducts: liveStats.dead_stock_count ?? 0,
        lowStockProducts: liveStats.low_stock_count,
        activeAlerts: liveStats.critical_alerts,
      };
    }
    const todaySales = salesData.filter((s) => s.timestamp.startsWith(todayStr));
    const todayRevenue = todaySales.reduce((sum, s) => sum + s.totalAmount, 0);
    const todayCash = todaySales.filter((s) => s.paymentMode === 'cash').reduce((sum, s) => sum + s.totalAmount, 0);
    const todayUdhaar = todaySales.filter((s) => s.paymentMode === 'udhaar').reduce((sum, s) => sum + s.totalAmount, 0);
    const totalUdhaarPending = customersData.reduce((sum, c) => sum + c.pendingAmount, 0);
    const highRiskCustomers = customersData.filter((c) => c.riskLevel === 'high').length;
    const expiringProducts = inventoryData.filter((p) => {
      const days = getDaysUntilExpiry(p.expiryDate, nowMs);
      return p.expiryDate && days <= 7 && days >= 0;
    }).length;
    const deadStockProducts = inventoryData.filter((p) => getDaysSinceLastSold(p.lastSoldDate, nowMs) > 30).length;
    const lowStockProducts = inventoryData.filter((p) => p.stock <= p.minStock && p.stock > 0).length;
    const activeAlerts = insightsData.filter((i) => !i.isDismissed).length;

    return {
      todayRevenue, todaySales: todaySales.length, todayCash, todayUpi: 0, todayUdhaar,
      totalUdhaarPending, highRiskCustomers, expiringProducts,
      deadStockProducts, lowStockProducts, activeAlerts,
    };
  }, [liveStats, nowMs, todayStr]);

  /* ---- Chart: daily revenue for last 7 days ---- */
  const revenueChartData = useMemo(() => {
    if (liveStats?.weekly_sales_chart?.length) {
      return liveStats.weekly_sales_chart;
    }
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(nowMs);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const dayLabel = d.toLocaleDateString('en-IN', { weekday: 'short' });
      const daySales = salesData.filter((s) => s.timestamp.startsWith(dateStr));
      const revenue = daySales.reduce((sum, s) => sum + s.totalAmount, 0);
      days.push({ day: dayLabel, revenue, sales: daySales.length });
    }
    return days;
  }, [liveStats, nowMs]);

  /* ---- Chart: top 5 products by revenue ---- */
  const topProductsData = useMemo(() => {
    if (liveStats?.top_selling_products?.length) {
      return liveStats.top_selling_products.map((p) => ({
        name: p.name.length > 15 ? `${p.name.slice(0, 14)}…` : p.name,
        revenue: p.revenue,
      }));
    }
    const productRevMap = {};
    salesData.forEach((s) => {
      s.products.forEach((p) => {
        productRevMap[p.name] = (productRevMap[p.name] || 0) + p.qty * p.price;
      });
    });
    return Object.entries(productRevMap)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([name, revenue]) => ({ name: name.length > 15 ? `${name.slice(0, 14)}…` : name, revenue }));
  }, [liveStats]);

  /* ---- Chart: payment mode split ---- */
  const paymentSplit = useMemo(() => {
    if (liveStats?.payment_split?.length) {
      return liveStats.payment_split;
    }
    const cash = salesData.filter((s) => s.paymentMode === 'cash').reduce((sum, s) => sum + s.totalAmount, 0);
    const udhaar = salesData.filter((s) => s.paymentMode === 'udhaar').reduce((sum, s) => sum + s.totalAmount, 0);
    return [
      { name: 'Cash', value: cash },
      { name: 'Udhaar', value: udhaar },
    ];
  }, [liveStats]);

  /* ---- Recent activity ---- */
  const recentSales = useMemo(() => {
    if (liveStats?.recent_transactions?.length) {
      return liveStats.recent_transactions.map((t) => ({
        id: t.id,
        customerName: t.customer_name,
        totalAmount: t.total_amount,
        paymentMode: (t.payment_mode || 'Cash').toLowerCase(),
        itemsLabel: t.items?.length
          ? t.items.map((it) => it.name).join(', ')
          : `${t.invoice_no} (${t.items_count} items)`,
        timeLabel: t.created_at ? getRelativeTime(t.created_at, nowMs) : t.time,
      }));
    }
    return salesData.slice(0, 6).map((s) => ({
      id: s.id,
      customerName: s.customerName || 'Walk-in',
      totalAmount: s.totalAmount,
      paymentMode: (s.paymentMode || 'cash').toLowerCase(),
      itemsLabel: s.products.map((p) => p.name).join(', '),
      timeLabel: getRelativeTime(s.timestamp, nowMs),
    }));
  }, [liveStats, nowMs]);

  return (
    <PageWrapper title="Dashboard" titleHi="डैशबोर्ड">
      <section className="hidden lg:flex items-end justify-between gap-6 px-1 pt-1">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-accent-600">Today at your store</p>
          <h2 className="mt-1 text-2xl font-extrabold tracking-[-0.04em] text-[#1e2926] dark:text-white">Trade with clarity, not guesswork.</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Your sales, stock, and customer dues in one calm workspace.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/insights" className="px-3.5 py-2.5 rounded-xl border border-[#dfd8cc] dark:border-gray-700 text-[13px] font-bold text-gray-700 dark:text-gray-200 hover:bg-[#fffdfa] dark:hover:bg-surface-dark transition-colors">
            Review alerts {stats.activeAlerts > 0 && <span className="ml-1.5 rounded-full bg-accent-100 text-accent-700 px-1.5 py-0.5 text-[11px]">{stats.activeAlerts}</span>}
          </Link>
          <Link to="/voice-billing" className="px-3.5 py-2.5 rounded-xl border border-[#dfd8cc] dark:border-gray-700 text-[13px] font-bold text-gray-700 dark:text-gray-200 hover:bg-[#fffdfa] dark:hover:bg-surface-dark transition-colors">
            Voice bill
          </Link>
          <Link to="/manual-bill" className="primary-action px-3.5 py-2.5 rounded-xl text-[13px] font-bold flex items-center gap-1.5">
            Create a bill <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>
      </section>
      {/* ===== Quick Actions ===== */}
      <div className="grid grid-cols-3 gap-3 lg:hidden">
        {[
          { to: '/voice-billing', icon: Mic, label: 'Voice Bill', labelHi: 'आवाज़ बिल', color: 'bg-primary-500' },
          { to: '/khata-scan', icon: ScanLine, label: 'Scan Khata', labelHi: 'खाता स्कैन', color: 'bg-accent-600' },
          { to: '/bill-scan', icon: Receipt, label: 'Scan Bill', labelHi: 'बिल स्कैन', color: 'bg-blue-600' },
        ].map((a) => (
          <Link key={a.to} to={a.to} className={`${a.color} rounded-2xl p-3 flex flex-col items-center gap-1.5 text-white shadow-md hover:shadow-lg transition-shadow`}>
            <a.icon className="w-6 h-6" />
            <span className="text-xs font-semibold">{tr(a.label, a.labelHi, a.labelMr)}</span>
          </Link>
        ))}
      </div>

      {/* ===== Stat Cards ===== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: tr("Today's Revenue", 'आज की बिक्री', 'आजची विक्री'),
            value: formatCurrency(stats.todayRevenue),
            sub: `${stats.todaySales} ${tr('bills', 'बिल', 'बिले')}`,
            icon: IndianRupee, iconBg: 'bg-primary-50 dark:bg-primary-900/30', iconColor: 'text-primary-600 dark:text-primary-300',
            trend: '+12%', trendUp: true,
          },
          {
            label: tr('Total credit due', 'कुल उधार बाकी', 'एकूण उधारी बाकी'),
            value: formatCurrency(stats.totalUdhaarPending),
            sub: `${stats.highRiskCustomers} ${tr('high risk', 'ज़्यादा जोखिम', 'जास्त धोका')}`,
            icon: CreditCard, iconBg: 'bg-amber-50 dark:bg-amber-900/30', iconColor: 'text-amber-600 dark:text-amber-400',
            trend: '-5%', trendUp: false,
          },
          {
            label: tr('Stock alerts', 'स्टॉक अलर्ट', 'साठा सूचना'),
            value: `${stats.expiringProducts + stats.deadStockProducts + stats.lowStockProducts}`,
            sub: `${stats.expiringProducts} ${tr('expiring', 'एक्सपायरी', 'लवकर संपणार')}`,
            icon: Package, iconBg: 'bg-red-50 dark:bg-red-900/30', iconColor: 'text-red-600 dark:text-red-400',
          },
          {
            label: tr('Insights', 'AI सुझाव', 'सूचना'),
            value: `${stats.activeAlerts}`,
            sub: tr('needs action', 'कार्रवाई ज़रूरी', 'कृती आवश्यक'),
            icon: Brain, iconBg: 'bg-purple-50 dark:bg-purple-900/30', iconColor: 'text-purple-600 dark:text-purple-400',
            link: '/insights',
          },
        ].map((card, idx) => (
          <motion.div
            key={idx}
            {...fadeUp}
            transition={{ ...fadeUp.transition, delay: idx * 0.08 }}
            className="glass-card p-4 lg:p-5"
          >
            <div className="flex items-start justify-between mb-3">
              <div className={`p-2 rounded-xl ${card.iconBg}`}>
                <card.icon className={`w-5 h-5 ${card.iconColor}`} />
              </div>
              {card.trend && (
                <span className={`flex items-center gap-0.5 text-xs font-semibold ${card.trendUp ? 'text-green-600' : 'text-red-500'}`}>
                  {card.trendUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  {card.trend}
                </span>
              )}
            </div>
            <p className="text-2xl font-bold text-gray-900 dark:text-white">{card.value}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{card.label}</p>
            <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">{card.sub}</p>
            {card.link && (
              <Link to={card.link} className="text-xs text-primary-600 dark:text-primary-400 font-medium flex items-center gap-1 mt-2 hover:underline">
                {tr('View all', 'देखें', 'सर्व पहा')} <ArrowRight className="w-3 h-3" />
              </Link>
            )}
          </motion.div>
        ))}
      </div>

      {salesForecast && (
        <motion.section {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.25 }} className="glass-card p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-primary-600">Demand forecast</p>
              <h2 className="mt-1 text-lg font-extrabold text-[#1e2926] dark:text-white">
                Expected sales: {formatCurrency(salesForecast.predicted_revenue)} in the next {salesForecast.horizon_days} days
              </h2>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Based on the weighted average of the last 28 days of recorded bills.</p>
            </div>
            <Link to="/inventory" className="shrink-0 text-xs font-bold text-primary-700 dark:text-primary-300 hover:underline">Review inventory →</Link>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {salesForecast.predictions?.filter((item) => item.status === 'ready').slice(0, 3).map((item) => (
              <div key={item.product_id} className="rounded-xl bg-primary-50/70 dark:bg-primary-900/20 px-3.5 py-3">
                <p className="truncate text-sm font-bold text-gray-800 dark:text-gray-100">{item.product_name}</p>
                <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">Expected: {item.forecast_quantity} {item.unit} · Stock cover: {item.stock_cover_days ?? '—'} days</p>
                {item.recommended_reorder > 0 && <p className="mt-1 text-xs font-bold text-accent-700">Reorder {item.recommended_reorder} {item.unit}</p>}
              </div>
            ))}
            {!salesForecast.predictions?.some((item) => item.status === 'ready') && (
              <p className="text-sm text-gray-500 dark:text-gray-400">Add sales on at least 3 different days to unlock product-level demand predictions.</p>
            )}
          </div>
        </motion.section>
      )}

      {/* ===== Charts Row ===== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Revenue Chart */}
        <motion.div {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.3 }} className="lg:col-span-2 glass-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">
              {tr('Weekly revenue', 'हफ्ते की बिक्री', 'आठवड्याची विक्री')}
            </h2>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenueChartData}>
                <defs>
                  <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f766e" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#0f766e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${v}`} />
                <Tooltip
                  contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 20px rgba(0,0,0,0.1)' }}
                  formatter={(value) => [`₹${value}`, 'Revenue']}
                />
                <Area type="monotone" dataKey="revenue" stroke="#0f766e" strokeWidth={2.5} fill="url(#colorRev)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </motion.div>

        {/* Payment Split */}
        <motion.div {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.4 }} className="glass-card p-5">
          <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-4">
              {tr('Payment split', 'भुगतान बंटवारा', 'पेमेंट विभागणी')}
          </h2>
          <div className="h-44 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={paymentSplit}
                  cx="50%" cy="50%"
                  innerRadius={50} outerRadius={70}
                  paddingAngle={4}
                  dataKey="value"
                  strokeWidth={0}
                >
                  {paymentSplit.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value) => [`₹${value}`, '']} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap justify-center gap-4 mt-2">
            {paymentSplit.map((item, i) => (
              <div key={item.name} className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                {item.name}: {formatCurrency(item.value)}
              </div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* ===== Bottom Row: Top Products + Quick Actions + Activity ===== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Top Products */}
        <motion.div {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.5 }} className="glass-card p-5">
          <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-4">
              {tr('Top products', 'टॉप प्रोडक्ट', 'सर्वाधिक विकलेले पदार्थ')}
          </h2>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topProductsData} layout="vertical" barCategoryGap={8}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${v}`} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} width={100} />
                <Tooltip formatter={(value) => [`₹${value}`, 'Revenue']} contentStyle={{ borderRadius: '10px', border: 'none' }} />
                <Bar dataKey="revenue" fill="#0f766e" radius={[0, 6, 6, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </motion.div>

        {/* Quick Actions (Desktop) */}
        <motion.div {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.55 }} className="glass-card p-5 hidden lg:block">
          <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-4">
              {tr('Quick actions', 'त्वरित कार्रवाई', 'जलद कृती')}
          </h2>
          <div className="space-y-3">
            {[
              { to: '/voice-billing', icon: Mic, label: tr('Create bill by voice', 'आवाज़ से बिल बनाओ', 'आवाजेतून बिल तयार करा'), desc: tr('Speak naturally to add items', 'बोलो, बिल बन जाएगा', 'बोला, बिल तयार होईल'), color: 'text-primary-600', bg: 'bg-primary-50 dark:bg-primary-900/20' },
              { to: '/khata-scan', icon: ScanLine, label: tr('Scan handwritten khata', 'खाता फोटो स्कैन करो', 'हाताने लिहिलेली खातेवही स्कॅन करा'), desc: tr('Photo to digital records', 'फोटो खींचो, AI पढ़ेगा', 'फोटो घ्या, नोंदी डिजिटल करा'), color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-900/20' },
              { to: '/bill-scan', icon: Receipt, label: tr('Scan supplier bill', 'सप्लायर बिल स्कैन करो', 'पुरवठादाराचे बिल स्कॅन करा'), desc: tr('Update stock automatically', 'स्टॉक ऑटो अपडेट', 'साठा आपोआप अपडेट करा'), color: 'text-blue-600', bg: 'bg-blue-50 dark:bg-blue-900/20' },
              { to: '/insights', icon: Brain, label: tr('View insights', 'AI सुझाव देखो', 'सूचना पहा'), desc: `${stats.activeAlerts} ${tr('alerts need action', 'कार्रवाई ज़रूरी', 'सूचनांवर कृती आवश्यक')}`, color: 'text-purple-600', bg: 'bg-purple-50 dark:bg-purple-900/20' },
            ].map((action) => (
              <Link
                key={action.to}
                to={action.to}
                className={`flex items-center gap-3 p-3 rounded-xl ${action.bg} hover:shadow-md transition-all group`}
              >
                <action.icon className={`w-5 h-5 ${action.color} shrink-0`} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">{action.label}</p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">{action.desc}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-gray-300 ml-auto group-hover:text-gray-500 transition-colors shrink-0" />
              </Link>
            ))}
          </div>
        </motion.div>

        {/* Recent Activity */}
        <motion.div {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.6 }} className="glass-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">
              {tr('Recent activity', 'हालिया गतिविधि', 'अलीकडील नोंदी')}
            </h2>
            <Link to="/sales" className="text-xs text-primary-600 dark:text-primary-400 hover:underline">
              {tr('View all', 'सब देखें', 'सर्व पहा')}
            </Link>
          </div>
          <div className="space-y-3">
            {recentSales.map((sale) => (
              <div key={sale.id} className="flex items-start gap-3 py-2 border-b border-gray-50 dark:border-gray-800 last:border-0">
                <div className={`mt-0.5 p-1.5 rounded-lg ${
                  sale.paymentMode === 'udhaar'
                    ? 'bg-amber-50 dark:bg-amber-900/20'
                    : sale.paymentMode === 'upi'
                      ? 'bg-blue-50 dark:bg-blue-900/20'
                      : 'bg-green-50 dark:bg-green-900/20'
                }`}>
                  {sale.paymentMode === 'udhaar'
                    ? <CreditCard className="w-3.5 h-3.5 text-amber-600" />
                    : sale.paymentMode === 'upi'
                      ? <Smartphone className="w-3.5 h-3.5 text-blue-600" />
                      : <Banknote className="w-3.5 h-3.5 text-green-600" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-gray-800 dark:text-gray-200 truncate">
                    {sale.itemsLabel}
                  </p>
                  <p className="text-[11px] text-gray-400">
                    {sale.customerName || 'Walk-in'} • {sale.timeLabel}
                  </p>
                </div>
                <span className={`text-xs font-semibold shrink-0 ${
                  sale.paymentMode === 'udhaar' ? 'text-amber-600' : sale.paymentMode === 'upi' ? 'text-blue-600' : 'text-green-600'
                }`}>
                  {formatCurrency(sale.totalAmount)}
                </span>
              </div>
            ))}
          </div>
        </motion.div>
      </div>
    </PageWrapper>
  );
}
