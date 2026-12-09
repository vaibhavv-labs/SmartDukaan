import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldCheck, Store, IndianRupee, CreditCard, Users, Search,
  RefreshCw, LogOut, Phone, Mail, MapPin, FileText, Package, AlertCircle,
  KeyRound, Trash2, Check, X, AlertTriangle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { formatCurrency, formatDate } from '../utils/formatters';

export default function AdminDashboard() {
  const { state, dispatch } = useApp();
  const navigate = useNavigate();

  const [data, setData] = useState({
    summary: { total_owners: 0, total_sales: 0, total_debt: 0, total_orders: 0 },
    shop_owners: [],
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);
  const [notice, setNotice] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassForm, setResetPassForm] = useState({ next: '', confirm: '' });
  const [removeTarget, setRemoveTarget] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  const refreshOwners = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.getAdminShopOwners();
      setData(res);
    } catch (err) {
      setErrorMsg(err.message || 'Could not load registered shop owners.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.getAdminShopOwners()
      .then((res) => {
        if (active && res) setData(res);
      })
      .catch((err) => {
        if (active) setErrorMsg(err.message || 'Could not load registered shop owners.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const filteredOwners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.shop_owners || [];
    return (data.shop_owners || []).filter((o) =>
      (o.store_name || '').toLowerCase().includes(q)
      || (o.full_name || '').toLowerCase().includes(q)
      || (o.username || '').toLowerCase().includes(q)
      || (o.phone || '').toLowerCase().includes(q)
      || (o.email || '').toLowerCase().includes(q)
      || (o.gstin || '').toLowerCase().includes(q),
    );
  }, [data.shop_owners, searchQuery]);

  const handleLogout = () => {
    dispatch({ type: 'LOGOUT' });
    navigate('/auth', { replace: true });
  };

  const handleOpenResetModal = (owner) => {
    setResetTarget(owner);
    setResetPassForm({ next: '', confirm: '' });
    setNotice(null);
  };

  const handleAdminResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPassForm.next.length < 4) {
      setNotice({ type: 'error', text: 'New password must be at least 4 characters.' });
      return;
    }
    if (resetPassForm.next !== resetPassForm.confirm) {
      setNotice({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    setActionLoading(true);
    try {
      const res = await api.adminResetOwnerPassword(resetTarget.id, resetPassForm.next);
      setNotice({ type: 'success', text: res.message || `Password updated for ${resetTarget.store_name}.` });
      setResetTarget(null);
      setResetPassForm({ next: '', confirm: '' });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to reset password.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmRemoveShop = async () => {
    if (!removeTarget) return;
    setActionLoading(true);
    try {
      const res = await api.adminRemoveShopOwner(removeTarget.id);
      setNotice({ type: 'success', text: res.message || `Removed ${removeTarget.store_name}.` });
      setRemoveTarget(null);
      await refreshOwners();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to remove shop.' });
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f3ee]">
      {/* Admin Header */}
      <header className="sticky top-0 z-30 bg-[#fffdfa]/95 backdrop-blur-md border-b border-[#e8e3d9] px-4 lg:px-8 h-[72px] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center text-white shadow-sm">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-[#1e2926] tracking-tight">SmartDukaan Admin Portal</h1>
            <p className="text-xs text-gray-500">
              Signed in as {state.currentUser?.full_name || state.currentUser?.username || 'Admin'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={refreshOwners}
            className="px-3 py-2 rounded-xl border border-[#e8e3d9] bg-white hover:bg-[#f8f5ee] text-xs font-semibold text-gray-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="px-3.5 py-2 rounded-xl bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 lg:p-8 space-y-6">
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {notice && (
          <div className={`p-3.5 rounded-xl text-sm flex items-center justify-between gap-2 border ${
            notice.type === 'error'
              ? 'bg-red-500/10 border-red-500/20 text-red-700'
              : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700'
          }`}>
            <div className="flex items-center gap-2">
              {notice.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
              <span>{notice.text}</span>
            </div>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-70 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="glass-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-500 uppercase">Registered Shop Owners</span>
              <Users className="w-5 h-5 text-primary-600" />
            </div>
            <p className="text-3xl font-black text-gray-900 mt-2">{data.summary?.total_owners ?? 0}</p>
            <p className="text-xs text-gray-500 mt-1">Active kirana store accounts</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="glass-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-500 uppercase">Total Platform Sales</span>
              <IndianRupee className="w-5 h-5 text-emerald-600" />
            </div>
            <p className="text-3xl font-black text-emerald-700 mt-2">
              {formatCurrency(data.summary?.total_sales ?? 0)}
            </p>
            <p className="text-xs text-gray-500 mt-1">{data.summary?.total_orders ?? 0} total bills recorded</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="glass-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-500 uppercase">Total Shop Debt (Udhaar)</span>
              <CreditCard className="w-5 h-5 text-amber-600" />
            </div>
            <p className="text-3xl font-black text-amber-700 mt-2">
              {formatCurrency(data.summary?.total_debt ?? 0)}
            </p>
            <p className="text-xs text-gray-500 mt-1">Pending customer credit across stores</p>
          </motion.div>
        </div>

        {/* Search Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-gray-800">All Registered Shop Owners</h2>
            <p className="text-xs text-gray-500">Store profile details, GSTIN, total sales, and total customer debt</p>
          </div>
          <div className="flex items-center gap-2 app-input px-3 py-2.5 w-full sm:w-80">
            <Search className="w-4 h-4 text-gray-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search owner, store, phone, GSTIN..."
              className="bg-transparent text-sm text-gray-800 outline-none w-full"
            />
          </div>
        </div>

        {/* Shop Owners Table */}
        <div className="glass-card overflow-hidden">
          {loading ? (
            <div className="py-12 text-center text-sm text-gray-500">Loading registered shop owners...</div>
          ) : filteredOwners.length === 0 ? (
            <div className="py-12 text-center text-sm text-gray-500">
              No shop owners found matching your search.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[820px]">
                <thead>
                  <tr className="text-[11px] font-bold text-gray-500 uppercase bg-[#f8f5ee] border-b border-[#e8e3d9]">
                    <th className="text-left px-5 py-3.5">Shop & Owner</th>
                    <th className="text-left px-4 py-3.5">Contact & Address</th>
                    <th className="text-left px-4 py-3.5">GSTIN & UPI</th>
                    <th className="text-right px-4 py-3.5">Total Sales</th>
                    <th className="text-right px-4 py-3.5">Total Debt</th>
                    <th className="text-right px-4 py-3.5">Registered</th>
                    <th className="text-right px-5 py-3.5">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOwners.map((owner) => (
                    <tr key={owner.id} className="border-b border-[#efeae0] last:border-0 hover:bg-[#fcfaf5]">
                      <td className="px-5 py-4 align-top">
                        <div className="flex items-start gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-primary-50 text-primary-700 flex items-center justify-center shrink-0 mt-0.5">
                            <Store className="w-4.5 h-4.5" />
                          </div>
                          <div>
                            <p className="font-bold text-gray-900">{owner.store_name || 'Unnamed Store'}</p>
                            <p className="text-xs font-medium text-gray-700">{owner.full_name || owner.username}</p>
                            <p className="text-[11px] text-gray-500">@{owner.username} · <Package className="w-3 h-3 inline" /> {owner.products_count} items</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 align-top text-xs text-gray-600 space-y-1">
                        <p className="flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                          <span>{owner.phone || '—'}</span>
                        </p>
                        <p className="flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                          <span>{owner.email}</span>
                        </p>
                        {owner.address && (
                          <p className="flex items-start gap-1.5 text-gray-500">
                            <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-0.5" />
                            <span>{owner.address}</span>
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-4 align-top text-xs text-gray-600 space-y-1">
                        <p className="flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                          <span className="font-mono">{owner.gstin || 'Not provided'}</span>
                        </p>
                        <p className="flex items-center gap-1.5 text-gray-500">
                          <CreditCard className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                          <span>{owner.upi_id || '—'}</span>
                        </p>
                      </td>
                      <td className="px-4 py-4 align-top text-right">
                        <p className="font-extrabold text-emerald-700 text-base">
                          {formatCurrency(owner.total_sales)}
                        </p>
                        <p className="text-[11px] text-gray-500">{owner.total_orders} bills</p>
                      </td>
                      <td className="px-4 py-4 align-top text-right">
                        <p className="font-extrabold text-amber-700 text-base">
                          {formatCurrency(owner.total_debt)}
                        </p>
                        <p className="text-[11px] text-gray-500">{owner.customers_count} customers</p>
                      </td>
                      <td className="px-4 py-4 align-top text-right text-xs text-gray-500">
                        {formatDate(owner.created_at)}
                      </td>
                      <td className="px-5 py-4 align-top text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={() => handleOpenResetModal(owner)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 border border-primary-200 flex items-center gap-1 cursor-pointer"
                            title={`Reset password for ${owner.username}`}
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Reset Password
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRemoveTarget(owner);
                              setNotice(null);
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 flex items-center gap-1 cursor-pointer"
                            title={`Remove shop ${owner.store_name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove Shop
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {/* Reset Owner Password Modal */}
      <AnimatePresence>
        {resetTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => !actionLoading && setResetTarget(null)}
          >
            <motion.div
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94 }}
              className="bg-[#fffdfa] rounded-2xl p-6 max-w-md w-full shadow-2xl border border-[#e8e3d9] space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-gray-900">Reset Shop Owner Password</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {resetTarget.store_name} (@{resetTarget.username})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  disabled={actionLoading}
                  className="text-gray-400 hover:text-gray-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleAdminResetPassword} className="space-y-3">
                <div>
                  <label htmlFor="admin-reset-new" className="block text-xs font-medium text-gray-600 mb-1">New Password</label>
                  <input
                    id="admin-reset-new"
                    type="password"
                    required
                    minLength={4}
                    value={resetPassForm.next}
                    onChange={(e) => setResetPassForm((f) => ({ ...f, next: e.target.value }))}
                    placeholder="Min 4 characters"
                    className="w-full app-input px-3 py-2.5 text-sm text-gray-800 outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="admin-reset-confirm" className="block text-xs font-medium text-gray-600 mb-1">Confirm Password</label>
                  <input
                    id="admin-reset-confirm"
                    type="password"
                    required
                    minLength={4}
                    value={resetPassForm.confirm}
                    onChange={(e) => setResetPassForm((f) => ({ ...f, confirm: e.target.value }))}
                    placeholder="Re-enter password"
                    className="w-full app-input px-3 py-2.5 text-sm text-gray-800 outline-none"
                  />
                </div>
                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    disabled={actionLoading}
                    className="flex-1 px-4 py-2.5 rounded-xl text-xs font-semibold text-gray-700 border border-[#dfd8cc] hover:bg-[#f8f5ee] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={actionLoading}
                    className="flex-1 primary-action px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {actionLoading ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Remove Shop Confirmation Modal */}
      <AnimatePresence>
        {removeTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => !actionLoading && setRemoveTarget(null)}
          >
            <motion.div
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94 }}
              className="bg-[#fffdfa] rounded-2xl p-6 max-w-md w-full shadow-2xl border border-[#e8e3d9] space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-gray-900">Remove Registered Shop?</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    This will permanently delete <strong>{removeTarget.store_name}</strong> (@{removeTarget.username}) along with all its products, bills, and khata records.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs bg-[#f8f5ee] rounded-xl p-3 border border-[#e8e3d9]">
                <div>
                  <span className="text-gray-500 block">Total Sales</span>
                  <span className="font-bold text-emerald-700">{formatCurrency(removeTarget.total_sales)} ({removeTarget.total_orders} bills)</span>
                </div>
                <div>
                  <span className="text-gray-500 block">Total Debt</span>
                  <span className="font-bold text-amber-700">{formatCurrency(removeTarget.total_debt)} ({removeTarget.customers_count} customers)</span>
                </div>
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setRemoveTarget(null)}
                  disabled={actionLoading}
                  className="flex-1 px-4 py-2.5 rounded-xl text-xs font-semibold text-gray-700 border border-[#dfd8cc] hover:bg-[#f8f5ee] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRemoveShop}
                  disabled={actionLoading}
                  className="flex-1 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 cursor-pointer disabled:opacity-60"
                >
                  {actionLoading ? 'Removing...' : 'Yes, Remove Shop'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
