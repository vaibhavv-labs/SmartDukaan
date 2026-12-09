import { useState, useMemo, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BookOpen, Phone, MessageCircle, AlertTriangle, Search,
  X, IndianRupee, Send, User, Check, Plus, RefreshCw, ArrowDownLeft, ArrowUpRight, Edit2,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import customersData from '../data/customers.json';
import { RISK_LEVELS } from '../utils/constants';
import { api } from '../services/api';
import {
  formatCurrency, getInitials, getRelativeTime,
  generateReminderMessage,
} from '../utils/formatters';

function tierToRiskGroup(tier, riskScore) {
  const t = (tier || '').toLowerCase();
  if (t === 'high risk' || t === 'high' || riskScore >= 75) return 'high';
  if (t === 'moderate' || riskScore >= 50) return 'moderate';
  return 'low';
}

function normalizeCustomer(c) {
  const riskScore = Number(c.risk_score ?? c.riskScore ?? 0);
  const trustTier = c.trust_tier || (c.riskLevel === 'high' ? 'High Risk' : c.riskLevel === 'moderate' ? 'Moderate' : 'Good');
  const transactions = Array.isArray(c.transactions) ? c.transactions : [];
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    address: c.address || '',
    creditLimit: Number(c.credit_limit ?? c.creditLimit ?? 5000),
    pendingAmount: Number(c.pending_amount ?? c.pendingAmount ?? 0),
    riskScore,
    trustTier,
    riskLevel: c.riskLevel || tierToRiskGroup(trustTier, riskScore),
    lastPaymentDate: c.last_payment_date ?? c.lastPaymentDate ?? null,
    totalTransactions: c.totalTransactions ?? transactions.length,
    transactions,
  };
}

export default function KhataBook() {
  const { state, dispatch } = useApp();
  const { language } = state;

  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isLive, setIsLive] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState('all');

  const [showReminder, setShowReminder] = useState(null);
  const [reminderData, setReminderData] = useState(null);
  const [loadingReminder, setLoadingReminder] = useState(false);

  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [customerForm, setCustomerForm] = useState({ name: '', phone: '', address: '', credit_limit: 5000, pending_amount: 0 });

  const [txModalCustomer, setTxModalCustomer] = useState(null);
  const [txForm, setTxForm] = useState({ type: 'RECEIVED', amount: '', payment_mode: 'Cash', note: '' });

  const [notice, setNotice] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [nowMs] = useState(() => Date.now());

  const showNotice = (type, text) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 3500);
  };

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getCustomers();
      setCustomers(Array.isArray(data) ? data.map(normalizeCustomer) : []);
      setIsLive(true);
    } catch {
      setCustomers(customersData.map(normalizeCustomer));
      setIsLive(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.getCustomers()
      .then((data) => {
        if (!active) return;
        setCustomers(Array.isArray(data) ? data.map(normalizeCustomer) : []);
        setIsLive(true);
      })
      .catch(() => {
        if (!active) return;
        setCustomers(customersData.map(normalizeCustomer));
        setIsLive(false);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  /* Stats */
  const totalPending = customers.reduce((s, c) => s + c.pendingAmount, 0);
  const highRiskCount = customers.filter((c) => c.riskLevel === 'high').length;
  const totalCustomers = customers.length;

  /* Filtered */
  const filtered = useMemo(() => {
    let result = [...customers];
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter((c) => c.name.toLowerCase().includes(q) || (c.phone || '').includes(q));
    }
    if (riskFilter !== 'all') {
      result = result.filter((c) => c.riskLevel === riskFilter);
    }
    return result.sort((a, b) => b.pendingAmount - a.pendingAmount);
  }, [customers, searchQuery, riskFilter]);

  const getOverdueDays = (lastPayment) => {
    if (!lastPayment) return null;
    const d = new Date(lastPayment);
    if (Number.isNaN(d.getTime())) return null;
    return Math.max(0, Math.floor((nowMs - d.getTime()) / 86400000));
  };

  const openReminderModal = async (customer) => {
    setShowReminder(customer);
    setReminderData(null);
    if (isLive) {
      setLoadingReminder(true);
      try {
        const res = await api.getKhataReminder(customer.id);
        setReminderData(res);
      } catch {
        // Fallback to local template below
      } finally {
        setLoadingReminder(false);
      }
    }
  };

  const handleSendWhatsApp = (customer) => {
    if (reminderData?.whatsapp_url) {
      window.open(reminderData.whatsapp_url, '_blank', 'noopener,noreferrer');
    } else {
      const overdue = getOverdueDays(customer.lastPaymentDate);
      const msg = generateReminderMessage(customer.name, customer.pendingAmount, overdue);
      const digits = (customer.phone || '').replace(/\D/g, '');
      const waPhone = digits.length === 10 ? `91${digits}` : digits;
      window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    }
    showNotice('success', `WhatsApp reminder opened for ${customer.name}`);
    setShowReminder(null);
  };

  const openAddCustomerModal = () => {
    setEditingCustomer(null);
    setCustomerForm({ name: '', phone: '', address: '', credit_limit: 5000, pending_amount: 0 });
    setShowAddCustomer(true);
  };

  const openEditCustomerModal = (customer) => {
    setEditingCustomer(customer);
    setCustomerForm({
      name: customer.name || '',
      phone: customer.phone || '',
      address: customer.address || '',
      credit_limit: customer.creditLimit ?? 5000,
      pending_amount: customer.pendingAmount ?? 0,
    });
    setShowAddCustomer(true);
  };

  const closeCustomerModal = () => {
    setShowAddCustomer(false);
    setEditingCustomer(null);
  };

  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    const trimmedName = customerForm.name.trim();
    const trimmedPhone = customerForm.phone.trim();
    if (!trimmedName || trimmedPhone.length < 5) {
      showNotice('error', 'Please enter a valid customer name and phone number.');
      return;
    }

    const parsedLimit = customerForm.credit_limit === '' ? 5000 : Math.max(0, Number(customerForm.credit_limit) || 0);
    const parsedPending = customerForm.pending_amount === '' ? 0 : Math.max(0, Number(customerForm.pending_amount) || 0);

    setSubmitting(true);
    try {
      if (editingCustomer) {
        const updatePayload = {
          name: trimmedName,
          phone: trimmedPhone,
          address: customerForm.address.trim() || null,
          credit_limit: parsedLimit,
        };
        if (isLive) {
          await api.updateCustomer(editingCustomer.id, updatePayload);
          await fetchCustomers();
        } else {
          setCustomers((prev) => prev.map((c) => (
            c.id === editingCustomer.id
              ? { ...c, name: trimmedName, phone: trimmedPhone, address: updatePayload.address || '', creditLimit: parsedLimit }
              : c
          )));
        }
        dispatch({
          type: 'ADD_NOTIFICATION',
          payload: { title: `Customer updated: ${trimmedName}`, time: 'Just now', type: 'khata' },
        });
        showNotice('success', language === 'hi' ? 'ग्राहक विवरण अपडेट हो गया।' : 'Customer details updated.');
      } else {
        if (isLive) {
          await api.createCustomer({
            name: trimmedName,
            phone: trimmedPhone,
            address: customerForm.address.trim() || null,
            credit_limit: parsedLimit,
            pending_amount: parsedPending,
          });
          await fetchCustomers();
        } else {
          const nextId = customers.length ? Math.max(...customers.map((c) => c.id)) + 1 : 1;
          setCustomers((prev) => [
            normalizeCustomer({
              id: nextId,
              name: trimmedName,
              phone: trimmedPhone,
              address: customerForm.address.trim(),
              pending_amount: parsedPending,
              credit_limit: parsedLimit,
            }),
            ...prev,
          ]);
        }
        dispatch({
          type: 'ADD_NOTIFICATION',
          payload: { title: `Customer added: ${trimmedName}`, time: 'Just now', type: 'khata' },
        });
        showNotice('success', language === 'hi' ? 'नया ग्राहक जुड़ गया।' : 'Customer added to Khata Book.');
      }
      setCustomerForm({ name: '', phone: '', address: '', credit_limit: 5000, pending_amount: 0 });
      closeCustomerModal();
    } catch (err) {
      showNotice('error', `Failed to ${editingCustomer ? 'update' : 'create'} customer: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddTransaction = async (e) => {
    e.preventDefault();
    if (!txModalCustomer) return;
    const amt = Number(txForm.amount);
    if (!amt || amt <= 0) return;

    setSubmitting(true);
    try {
      if (isLive) {
        await api.addKhataTransaction(txModalCustomer.id, {
          type: txForm.type,
          amount: amt,
          payment_mode: txForm.payment_mode,
          note: txForm.note.trim() || (txForm.type === 'RECEIVED' ? 'Payment received' : 'Udhaar added'),
        });
        await fetchCustomers();
      } else {
        setCustomers((prev) => prev.map((c) => {
          if (c.id !== txModalCustomer.id) return c;
          const nextPending = txForm.type === 'GIVEN'
            ? c.pendingAmount + amt
            : Math.max(0, c.pendingAmount - amt);
          return { ...c, pendingAmount: nextPending };
        }));
      }
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          title: `${txForm.type === 'RECEIVED' ? 'Payment received' : 'Udhaar added'} (${txModalCustomer.name}: ₹${amt})`,
          time: 'Just now',
          type: 'khata',
        },
      });
      setTxModalCustomer(null);
      setTxForm({ type: 'RECEIVED', amount: '', payment_mode: 'Cash', note: '' });
      showNotice('success', 'Khata ledger updated successfully!');
    } catch (err) {
      showNotice('error', `Failed to record transaction: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageWrapper title="Khata Book" titleHi="खाता बुक">
      {!isLive && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs flex items-center justify-between">
          <span>Offline demo mode. Showing local sample customers because the backend is unreachable.</span>
          <button onClick={fetchCustomers} className="font-semibold underline cursor-pointer">Retry</button>
        </div>
      )}

      {notice && (
        <div className={`p-3 rounded-xl text-sm flex items-center gap-2 border ${
          notice.type === 'error'
            ? 'bg-red-500/10 border-red-500/20 text-red-600 dark:text-red-400'
            : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700 dark:text-emerald-300'
        }`}>
          {notice.type === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
          className="bg-amber-50 dark:bg-amber-900/30 rounded-xl p-4">
          <IndianRupee className="w-5 h-5 text-amber-600 mb-1" />
          <p className="text-xl font-bold text-amber-700 dark:text-amber-400">{formatCurrency(totalPending)}</p>
          <p className="text-xs text-gray-500">{language === 'hi' ? 'कुल उधार बाकी' : 'Total Pending'}</p>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}
          className="bg-red-50 dark:bg-red-900/30 rounded-xl p-4">
          <AlertTriangle className="w-5 h-5 text-red-600 mb-1" />
          <p className="text-xl font-bold text-red-700 dark:text-red-400">{highRiskCount}</p>
          <p className="text-xs text-gray-500">{language === 'hi' ? 'ज़्यादा जोखिम' : 'High Risk'}</p>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          className="bg-blue-50 dark:bg-blue-900/30 rounded-xl p-4">
          <User className="w-5 h-5 text-blue-600 mb-1" />
          <p className="text-xl font-bold text-blue-700 dark:text-blue-400">{totalCustomers}</p>
          <p className="text-xs text-gray-500">{language === 'hi' ? 'कुल ग्राहक' : 'Customers'}</p>
        </motion.div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex items-center gap-2 bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 flex-1 border border-transparent focus-within:border-primary-300">
          <Search className="w-4 h-4 text-gray-400 shrink-0" />
          <input type="text" placeholder={language === 'hi' ? 'ग्राहक खोजें...' : 'Search customers...'}
            value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-transparent text-sm outline-none w-full text-gray-700 dark:text-gray-200" />
          {searchQuery && <button onClick={() => setSearchQuery('')} className="cursor-pointer"><X className="w-4 h-4 text-gray-400" /></button>}
        </div>
        <div className="flex bg-gray-100 dark:bg-gray-800 rounded-xl p-1 gap-1 shrink-0">
          {[
            { key: 'all', label: language === 'hi' ? 'सब' : 'All' },
            { key: 'high', label: language === 'hi' ? 'ज़्यादा जोखिम' : 'High Risk' },
            { key: 'moderate', label: language === 'hi' ? 'मध्यम' : 'Moderate' },
            { key: 'low', label: language === 'hi' ? 'कम' : 'Low' },
          ].map((f) => (
            <button key={f.key} onClick={() => setRiskFilter(f.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${riskFilter === f.key ? 'bg-white dark:bg-gray-700 text-gray-800 dark:text-white shadow-sm' : 'text-gray-500'}`}>
              {f.label}
            </button>
          ))}
        </div>
        <button
          onClick={fetchCustomers}
          className="px-3 py-2 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 cursor-pointer flex items-center justify-center"
          aria-label="Refresh customers"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button
          onClick={openAddCustomerModal}
          className="gradient-primary text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 hover:shadow-lg transition-shadow cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          {language === 'hi' ? 'नया ग्राहक' : 'Add Customer'}
        </button>
      </div>

      {/* Customer Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading && customers.length === 0 ? (
          <div className="col-span-full text-center py-12 text-gray-400">Loading customers...</div>
        ) : filtered.length === 0 ? (
          <div className="col-span-full text-center py-12 text-gray-400">
            <BookOpen className="w-10 h-10 mx-auto mb-2 text-gray-300" />
            <p>{language === 'hi' ? 'कोई ग्राहक नहीं मिला' : 'No customers found'}</p>
          </div>
        ) : (
          filtered.map((customer, idx) => {
            const riskConfig = RISK_LEVELS[customer.trustTier] || RISK_LEVELS[customer.riskLevel] || RISK_LEVELS.low;
            const overdueDays = getOverdueDays(customer.lastPaymentDate);

            return (
              <motion.div
                key={customer.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.03 }}
                className="glass-card p-4 hover:shadow-lg transition-shadow"
              >
                {/* Header */}
                <div className="flex items-center gap-3 mb-3">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 ${
                    customer.riskLevel === 'high' ? 'bg-red-500' : customer.riskLevel === 'moderate' ? 'bg-amber-500' : 'bg-green-500'
                  }`}>
                    {getInitials(customer.name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-800 dark:text-white truncate">{customer.name}</p>
                    <p className="text-xs text-gray-400 flex items-center gap-1">
                      <Phone className="w-3 h-3" /> {customer.phone}
                    </p>
                  </div>
                  <span className={`badge ${riskConfig.bgClass} shrink-0`}>
                    {language === 'hi' ? riskConfig.labelHi : riskConfig.label}
                  </span>
                </div>

                {/* Amount & Details */}
                <div className="bg-gray-50 dark:bg-gray-800/50 rounded-xl p-3 mb-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs text-gray-500">{language === 'hi' ? 'बकाया राशि' : 'Pending Amount'}</span>
                    <span className="text-lg font-bold text-amber-600">{formatCurrency(customer.pendingAmount)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-gray-500">
                    <div>
                      <span className="text-gray-400">{language === 'hi' ? 'आखिरी भुगतान' : 'Last Payment'}:</span>{' '}
                      <span className="font-medium text-gray-600 dark:text-gray-300">
                        {overdueDays != null ? getRelativeTime(customer.lastPaymentDate, nowMs) : 'No record'}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400">{language === 'hi' ? 'लेन-देन' : 'Entries'}:</span>{' '}
                      <span className="font-medium text-gray-600 dark:text-gray-300">{customer.totalTransactions}</span>
                    </div>
                  </div>
                  {/* Risk Score Bar */}
                  <div className="mt-2">
                    <div className="flex items-center justify-between text-[10px] mb-0.5">
                      <span className="text-gray-400">{language === 'hi' ? 'जोखिम स्कोर' : 'Risk Score'}</span>
                      <span className="font-bold" style={{ color: customer.riskScore >= 75 ? '#dc2626' : customer.riskScore >= 50 ? '#f59e0b' : '#16a34a' }}>
                        {customer.riskScore}/100
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, customer.riskScore)}%`,
                          background: customer.riskScore >= 75 ? '#dc2626' : customer.riskScore >= 50 ? '#f59e0b' : '#16a34a',
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setTxModalCustomer(customer);
                      setTxForm({ type: 'RECEIVED', amount: '', payment_mode: 'Cash', note: '' });
                    }}
                    className="flex-1 flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold text-white gradient-primary hover:shadow-md transition-all cursor-pointer"
                  >
                    <IndianRupee className="w-3.5 h-3.5" />
                    {language === 'hi' ? 'लेन-देन' : 'Record'}
                  </button>
                  <button
                    onClick={() => openReminderModal(customer)}
                    className="flex-1 flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold text-white bg-green-600 hover:bg-green-700 transition-colors cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    {language === 'hi' ? 'रिमाइंडर' : 'Remind'}
                  </button>
                  <button
                    onClick={() => openEditCustomerModal(customer)}
                    className="px-2.5 py-2 rounded-xl text-xs font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors flex items-center justify-center cursor-pointer"
                    aria-label={`Edit ${customer.name}`}
                    title={language === 'hi' ? 'ग्राहक संपादित करें' : 'Edit customer'}
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <a
                    href={`tel:${customer.phone}`}
                    className="px-2.5 py-2 rounded-xl text-xs font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors flex items-center justify-center"
                    aria-label={`Call ${customer.name}`}
                  >
                    <Phone className="w-3.5 h-3.5" />
                  </a>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {/* ===== Record Payment / Udhaar Modal ===== */}
      <AnimatePresence>
        {txModalCustomer && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setTxModalCustomer(null)}>
            <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9 }}
              className="bg-white dark:bg-surface-dark rounded-2xl p-6 max-w-md w-full shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-bold text-gray-800 dark:text-white">{txModalCustomer.name}</h3>
                  <p className="text-xs text-gray-400">
                    Current Pending: <span className="font-semibold text-amber-600">{formatCurrency(txModalCustomer.pendingAmount)}</span>
                  </p>
                </div>
                <button onClick={() => setTxModalCustomer(null)} className="cursor-pointer"><X className="w-5 h-5 text-gray-400" /></button>
              </div>

              <form onSubmit={handleAddTransaction} className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTxForm((f) => ({ ...f, type: 'RECEIVED' }))}
                    className={`p-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer ${
                      txForm.type === 'RECEIVED'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700'
                    }`}
                  >
                    <ArrowDownLeft className="w-4 h-4" /> Jama (Received)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxForm((f) => ({ ...f, type: 'GIVEN' }))}
                    className={`p-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer ${
                      txForm.type === 'GIVEN'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700'
                    }`}
                  >
                    <ArrowUpRight className="w-4 h-4" /> Udhaar (Given)
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Amount (₹)</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={txForm.amount}
                    onChange={(e) => setTxForm((f) => ({ ...f, amount: e.target.value }))}
                    placeholder="e.g. 500"
                    className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2.5 text-sm border border-gray-200 dark:border-gray-700 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Payment Mode</label>
                  <select
                    value={txForm.payment_mode}
                    onChange={(e) => setTxForm((f) => ({ ...f, payment_mode: e.target.value }))}
                    className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2.5 text-sm border border-gray-200 dark:border-gray-700 outline-none"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Udhaar">Udhaar</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Note (optional)</label>
                  <input
                    type="text"
                    value={txForm.note}
                    onChange={(e) => setTxForm((f) => ({ ...f, note: e.target.value }))}
                    placeholder="e.g. Paid via PhonePe"
                    className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2.5 text-sm border border-gray-200 dark:border-gray-700 outline-none"
                  />
                </div>

                <div className="flex gap-3">
                  <button type="button" onClick={() => setTxModalCustomer(null)}
                    className="flex-1 px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 border border-gray-200 dark:border-gray-700 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={submitting}
                    className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold text-white gradient-primary cursor-pointer disabled:opacity-60">
                    {submitting ? 'Saving...' : 'Save Entry'}
                  </button>
                </div>
              </form>

              {txModalCustomer.transactions?.length > 0 && (
                <div className="mt-5 pt-4 border-t border-gray-100 dark:border-gray-800">
                  <p className="text-xs font-semibold text-gray-500 uppercase mb-2">Recent Ledger History</p>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {txModalCustomer.transactions.slice(-5).reverse().map((tx) => (
                      <div key={tx.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-gray-50 dark:bg-gray-800/50">
                        <div>
                          <p className="font-medium text-gray-700 dark:text-gray-200">{tx.note || tx.type}</p>
                          <p className="text-[10px] text-gray-400">{getRelativeTime(tx.date, nowMs)} • {tx.payment_mode}</p>
                        </div>
                        <span className={`font-bold ${tx.type === 'RECEIVED' ? 'text-emerald-600' : 'text-amber-600'}`}>
                          {tx.type === 'RECEIVED' ? '-' : '+'}{formatCurrency(tx.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===== Add / Edit Customer Modal ===== */}
      <AnimatePresence>
        {showAddCustomer && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={closeCustomerModal}>
            <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9 }}
              className="bg-white dark:bg-surface-dark rounded-2xl p-6 max-w-md w-full shadow-xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-bold text-gray-800 dark:text-white">
                  {editingCustomer
                    ? (language === 'hi' ? 'ग्राहक विवरण संपादित करें' : 'Edit Customer Details')
                    : (language === 'hi' ? 'नया ग्राहक जोड़ें' : 'Add New Customer')}
                </h3>
                <button onClick={closeCustomerModal} className="cursor-pointer"><X className="w-5 h-5 text-gray-400" /></button>
              </div>
              <form onSubmit={handleSaveCustomer} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={customerForm.name}
                    onChange={(e) => setCustomerForm((c) => ({ ...c, name: e.target.value }))}
                    placeholder="e.g. Mahesh Verma"
                    className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Phone Number</label>
                  <input
                    type="tel"
                    required
                    minLength={5}
                    value={customerForm.phone}
                    onChange={(e) => setCustomerForm((c) => ({ ...c, phone: e.target.value }))}
                    placeholder="10-digit mobile number"
                    className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 outline-none"
                  />
                </div>
                <div className={`grid gap-3 ${editingCustomer ? 'grid-cols-1' : 'grid-cols-2'}`}>
                  {!editingCustomer && (
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Opening Udhaar (₹)</label>
                      <input
                        type="number"
                        min="0"
                        value={customerForm.pending_amount}
                        onChange={(e) => setCustomerForm((c) => ({ ...c, pending_amount: e.target.value }))}
                        className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 outline-none"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">Credit Limit (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={customerForm.credit_limit}
                      onChange={(e) => setCustomerForm((c) => ({ ...c, credit_limit: e.target.value }))}
                      className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Address (optional)</label>
                  <input
                    type="text"
                    value={customerForm.address}
                    onChange={(e) => setCustomerForm((c) => ({ ...c, address: e.target.value }))}
                    className="w-full bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 outline-none"
                  />
                </div>
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={closeCustomerModal}
                    className="flex-1 px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 border border-gray-200 dark:border-gray-700 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={submitting}
                    className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold text-white gradient-primary cursor-pointer disabled:opacity-60">
                    {submitting ? 'Saving...' : editingCustomer ? 'Save Changes' : 'Add Customer'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===== WhatsApp Reminder Preview Modal ===== */}
      <AnimatePresence>
        {showReminder && (() => {
          const overdueDays = getOverdueDays(showReminder.lastPaymentDate);
          const previewText = reminderData?.message || generateReminderMessage(
            showReminder.name,
            showReminder.pendingAmount,
            overdueDays,
          );
          return (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setShowReminder(null)}>
              <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9 }}
                className="bg-white dark:bg-surface-dark rounded-2xl p-6 max-w-md w-full shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <MessageCircle className="w-5 h-5 text-green-600" />
                    <h3 className="font-bold text-gray-800 dark:text-white">WhatsApp Reminder Preview</h3>
                  </div>
                  <button onClick={() => setShowReminder(null)} className="cursor-pointer"><X className="w-5 h-5 text-gray-400" /></button>
                </div>

                <div className="bg-[#dcf8c6] dark:bg-green-900/30 rounded-2xl rounded-tr-sm p-4 mb-4">
                  <p className="text-sm text-gray-800 dark:text-gray-200 leading-relaxed whitespace-pre-wrap">
                    {loadingReminder ? 'Generating personalized reminder...' : previewText}
                  </p>
                  <p className="text-[10px] text-gray-500 mt-2 text-right">
                    {reminderData?.tone ? `AI tone: ${reminderData.tone.toUpperCase()}` : 'AI-generated. Tone auto-adjusted'}
                  </p>
                </div>

                {overdueDays != null && (
                  <div className="flex items-center gap-2 text-xs text-gray-500 mb-4">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      {language === 'hi'
                        ? `${overdueDays} दिन से बाकी। टोन अपने आप बदल गया है`
                        : `${overdueDays} days since last payment. Tone auto-calibrated`}
                    </span>
                  </div>
                )}

                <div className="flex gap-3">
                  <button onClick={() => setShowReminder(null)}
                    className="flex-1 px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer">
                    Cancel
                  </button>
                  <button onClick={() => handleSendWhatsApp(showReminder)} disabled={loadingReminder}
                    className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-green-600 hover:bg-green-700 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
                    <Send className="w-4 h-4" /> Send via WhatsApp
                  </button>
                </div>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>
    </PageWrapper>
  );
}
