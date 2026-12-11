import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Store, User, Phone, MapPin, CreditCard, FileText, Bell, Save, Check, AlertCircle,
  Trash2, AlertTriangle, ShieldAlert, Download, Upload, Globe, LogOut, HeartHandshake, X, KeyRound, Lock,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { formatCurrency, formatDate } from '../utils/formatters';
import { localize } from '../utils/i18n';

export default function SettingsPage() {
  const { state, dispatch } = useApp();
  const navigate = useNavigate();
  const {
    language, currentUser, shopName, ownerName, ownerPhone, address, upiId, gstin,
    deadStockDays, expiryWarningDays, lowStockThreshold,
  } = state;
  const tr = (en, hi, mr) => localize(language, en, hi, mr);

  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [backupNotice, setBackupNotice] = useState(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreMode, setRestoreMode] = useState('merge');
  const [draftEdits, setDraftEdits] = useState(null);
  const restoreInputRef = useRef(null);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [accountSummary, setAccountSummary] = useState(null);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [farewellReport, setFarewellReport] = useState(null);

  const [passwordForm, setPasswordForm] = useState({ current: '', next: '', confirm: '' });
  const [resettingPassword, setResettingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState(null);

  const baseForm = {
    shopName,
    ownerName,
    ownerPhone,
    address: address || '',
    upiId: upiId || '',
    gstin: gstin || '',
    deadStockDays: deadStockDays ?? 20,
    expiryWarningDays: expiryWarningDays ?? 15,
    lowStockThreshold: lowStockThreshold ?? 50,
  };

  const form = draftEdits ? { ...baseForm, ...draftEdits } : baseForm;

  const setForm = (updater) => {
    setDraftEdits((prev) => {
      const current = prev ? { ...baseForm, ...prev } : baseForm;
      return typeof updater === 'function' ? updater(current) : updater;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    const payload = {
      shopName: form.shopName,
      ownerName: form.ownerName,
      ownerPhone: form.ownerPhone,
      address: form.address,
      upiId: form.upiId,
      gstin: form.gstin.trim().toUpperCase(),
      deadStockDays: form.deadStockDays,
      expiryWarningDays: form.expiryWarningDays,
      lowStockThreshold: form.lowStockThreshold,
    };

    try {
      await api.updateProfile({
        store_name: form.shopName,
        full_name: form.ownerName,
        phone: form.ownerPhone,
        address: form.address,
        upi_id: form.upiId,
        gstin: form.gstin.trim().toUpperCase(),
      });
    } catch (err) {
      setErrorMsg(`Saved locally (backend sync notice: ${err.message})`);
    } finally {
      dispatch({ type: 'UPDATE_SETTINGS', payload });
      setDraftEdits(null);
      setSaving(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    }
  };

  const downloadBackup = async () => {
    setBackupNotice(null);
    try {
      const data = await api.exportBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `smartdukaan-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setBackupNotice({
        type: 'success',
        text: tr(
          'Backup JSON downloaded. You can restore it anytime from this section.',
          'बैकअप JSON डाउनलोड हो गया। आप इसे यहीं से कभी भी रिस्टोर कर सकते हैं।',
          'बॅकअप JSON डाउनलोड झाला. तुम्ही येथून कधीही रिस्टोर करू शकता.',
        ),
      });
    } catch (error) {
      setBackupNotice({ type: 'error', text: `Could not export backup: ${error.message}` });
    }
  };

  const handleRestoreFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setRestoringBackup(true);
    setBackupNotice(null);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);
      const res = await api.importBackup({ ...parsed, mode: restoreMode });
      const counts = res?.restored || {};
      setBackupNotice({
        type: 'success',
        text: `Backup restored (${restoreMode}): ${counts.products || 0} products, ${counts.customers || 0} customers, ${counts.sales || 0} bills.`,
      });
    } catch (error) {
      setBackupNotice({ type: 'error', text: `Could not restore backup: ${error.message}` });
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleOpenDeleteModal = async () => {
    setShowDeleteModal(true);
    setLoadingSummary(true);
    setErrorMsg(null);
    try {
      const summary = await api.getAccountSummary();
      setAccountSummary(summary);
    } catch {
      setAccountSummary(null);
    } finally {
      setLoadingSummary(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    setDeletingAccount(true);
    setErrorMsg(null);
    try {
      const res = await api.deleteAccount();
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem('kiranamind_token');
        window.localStorage.removeItem('kiranamind_user');
      }
      setShowDeleteModal(false);
      setFarewellReport(res.report);
    } catch (err) {
      setErrorMsg(`Could not delete account: ${err.message}`);
      setShowDeleteModal(false);
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleDownloadFarewellReport = () => {
    if (!farewellReport) return;
    const { owner, summary, top_products: topProducts, pending_customers: pendingCustomers } = farewellReport;
    const lines = [
      '=== SMARTDUKAAN (KIRANAMIND AI) — FINAL ACCOUNT REPORT ===',
      `Generated At: ${farewellReport.generated_at}`,
      '',
      '--- SHOP & OWNER DETAILS ---',
      `Store Name: ${owner.store_name || ''}`,
      `Owner Name: ${owner.full_name || ''}`,
      `Username: @${owner.username || ''}`,
      `Email: ${owner.email || ''}`,
      `Phone: ${owner.phone || ''}`,
      `GSTIN: ${owner.gstin || 'Not provided'}`,
      `UPI ID: ${owner.upi_id || 'Not provided'}`,
      `Address: ${owner.address || 'Not provided'}`,
      `Joined On: ${owner.joined_at ? formatDate(owner.joined_at) : 'N/A'}`,
      '',
      '--- BUSINESS & LEDGER SUMMARY ---',
      `Total Products: ${summary.total_products} (Inventory Value: ${formatCurrency(summary.inventory_value)})`,
      `Total Sales: ${formatCurrency(summary.total_sales)} across ${summary.total_orders} bills`,
      `  - Cash: ${formatCurrency(summary.cash_sales)} | UPI: ${formatCurrency(summary.upi_sales)} | Udhaar: ${formatCurrency(summary.udhaar_sales)}`,
      `Total Khata Customers: ${summary.total_customers}`,
      `Total Pending Udhaar (Debt): ${formatCurrency(summary.pending_udhaar)} (${summary.high_risk_customers} high-risk)`,
      '',
      '--- TOP SELLING PRODUCTS ---',
      ...(topProducts?.length
        ? topProducts.map((p, idx) => `${idx + 1}. ${p.name} — Qty: ${p.quantity}, Revenue: ${formatCurrency(p.revenue)}`)
        : ['No recorded sales items']),
      '',
      '--- PENDING KHATA BALANCES ---',
      ...(pendingCustomers?.length
        ? pendingCustomers.map((c, idx) => `${idx + 1}. ${c.name} (${c.phone}) — Pending: ${formatCurrency(c.pending_amount)} [${c.trust_tier}]`)
        : ['No pending customer balances']),
      '',
      'Thank you for using SmartDukaan. You can register again anytime to keep managing your shop cleanly.',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartdukaan_account_report_${owner.username || 'store'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFinishFarewell = () => {
    setFarewellReport(null);
    dispatch({ type: 'LOGOUT' });
    navigate('/login', { replace: true });
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setPasswordNotice(null);
    if (!passwordForm.current || passwordForm.next.length < 8) {
      setPasswordNotice({
        type: 'error',
        text: tr(
          'Enter your current password and a new password (min 8 chars).',
          'मौजूदा पासवर्ड और नया पासवर्ड (कम से कम 8 अक्षर) दर्ज करें।',
          'सध्याचा पासवर्ड आणि नवीन पासवर्ड (किमान 8 अक्षरे) टाका.',
        ),
      });
      return;
    }
    if (passwordForm.next !== passwordForm.confirm) {
      setPasswordNotice({ type: 'error', text: tr('New passwords do not match.', 'नया पासवर्ड मेल नहीं खा रहा है।', 'नवीन पासवर्ड जुळत नाहीत.') });
      return;
    }

    setResettingPassword(true);
    try {
      const res = await api.resetPassword(passwordForm.current, passwordForm.next);
      setPasswordForm({ current: '', next: '', confirm: '' });
      setPasswordNotice({ type: 'success', text: res.message || tr('Password updated successfully!', 'पासवर्ड सफलतापूर्वक बदल गया!', 'पासवर्ड यशस्वीरित्या बदलला!') });
    } catch (err) {
      setPasswordNotice({ type: 'error', text: err.message || tr('Failed to update password.', 'पासवर्ड अपडेट नहीं हो सका।', 'पासवर्ड अपडेट होऊ शकला नाही.') });
    } finally {
      setResettingPassword(false);
    }
  };

  return (
    <PageWrapper title="Settings" titleHi="सेटिंग्स">
      <div className="max-w-2xl mx-auto space-y-6">
        {errorMsg && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Shop Info */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="glass-card p-5">
          <div className="flex items-center gap-2 mb-4">
            <Store className="w-5 h-5 text-primary-600" />
            <h2 className="font-semibold text-gray-800 dark:text-white">
              {language === 'hi' ? 'दुकान की जानकारी' : 'Shop Information'}
            </h2>
          </div>
          <div className="space-y-4">
            {[
              { key: 'shopName', label: language === 'hi' ? 'दुकान का नाम' : 'Shop Name', icon: Store },
              { key: 'ownerName', label: language === 'hi' ? 'मालिक का नाम' : 'Owner Name', icon: User },
              { key: 'ownerPhone', label: language === 'hi' ? 'फोन नंबर' : 'Phone Number', icon: Phone },
              { key: 'upiId', label: language === 'hi' ? 'UPI आईडी (रिमाइंडर के लिए)' : 'UPI ID (for WhatsApp reminders)', icon: CreditCard },
              { key: 'gstin', label: language === 'hi' ? 'GSTIN नंबर' : 'GSTIN Number', icon: FileText, placeholder: 'e.g. 07AABCS1429B1Z5' },
              { key: 'address', label: language === 'hi' ? 'दुकान का पता' : 'Shop Address', icon: MapPin },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{field.label}</label>
                <div className="flex items-center gap-2 bg-gray-50 dark:bg-gray-800 rounded-xl px-3 py-2.5 border border-gray-200 dark:border-gray-700 focus-within:border-primary-400">
                  <field.icon className="w-4 h-4 text-gray-400 shrink-0" />
                  <input type="text" value={form[field.key]} placeholder={field.placeholder || ''} onChange={(e) => setForm((f) => ({ ...f, [field.key]: e.target.value }))}
                    className="bg-transparent text-sm outline-none w-full text-gray-700 dark:text-gray-200" />
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Alert Preferences */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }} className="glass-card p-5">
          <div className="flex items-center gap-2 mb-4">
            <Bell className="w-5 h-5 text-amber-500" />
            <h2 className="font-semibold text-gray-800 dark:text-white">
              {language === 'hi' ? 'अलर्ट प्राथमिकताएं' : 'Alert Preferences'}
            </h2>
          </div>
          <div className="space-y-4">
            {[
              { key: 'deadStockDays', label: language === 'hi' ? 'डेड स्टॉक थ्रेसहोल्ड (दिन)' : 'Dead Stock Threshold (days)', suffix: 'days' },
              { key: 'expiryWarningDays', label: language === 'hi' ? 'एक्सपायरी चेतावनी (दिन पहले)' : 'Expiry Warning (days before)', suffix: 'days' },
              { key: 'lowStockThreshold', label: language === 'hi' ? 'कम स्टॉक अलर्ट (%)' : 'Low Stock Alert (%)', suffix: '%' },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{field.label}</label>
                <div className="flex items-center gap-2">
                  <input type="range" min={field.suffix === '%' ? 10 : 1} max={field.suffix === '%' ? 100 : 90}
                    value={form[field.key]} onChange={(e) => setForm((f) => ({ ...f, [field.key]: Number(e.target.value) }))}
                    className="flex-1 accent-primary-500" />
                  <span className="text-sm font-semibold text-gray-800 dark:text-white w-16 text-right">
                    {form[field.key]} {field.suffix}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Language Preferences */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="glass-card p-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Globe className="w-5 h-5 text-green-600" />
              <div>
                <p className="text-sm font-semibold text-gray-800 dark:text-white">
                  {tr('Language', 'भाषा', 'भाषा')}
                </p>
                <p className="text-xs text-gray-500">
                  {language === 'hi' ? 'हिंदी' : language === 'mr' ? 'मराठी' : 'English'}
                </p>
              </div>
            </div>
            <div className="flex bg-gray-100 dark:bg-gray-800 rounded-lg p-0.5">
              {[
                { code: 'en', label: 'EN' },
                { code: 'hi', label: 'हिंदी' },
                { code: 'mr', label: 'मराठी' },
              ].map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => dispatch({ type: 'SET_LANGUAGE', payload: opt.code })}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${language === opt.code ? 'bg-white dark:bg-gray-600 text-gray-800 dark:text-white shadow-sm' : 'text-gray-500'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </motion.div>

        {/* Save Button */}
        <button onClick={handleSave} disabled={saving}
          className={`w-full px-4 py-3 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 ${saved ? 'bg-green-500' : 'gradient-primary hover:shadow-lg'}`}>
          {saved ? (
            <><Check className="w-4 h-4" /> {language === 'hi' ? 'सेव हो गया!' : 'Saved!'}</>
          ) : saving ? (
            'Saving...'
          ) : (
            <><Save className="w-4 h-4" /> {language === 'hi' ? 'सेटिंग्स सेव करो' : 'Save Settings'}</>
          )}
        </button>

        {/* Store Backup & Restore */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.11 }} className="glass-card p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-semibold text-gray-800 dark:text-white">
                {tr('Store Backup & Restore', 'स्टोर बैकअप और रिस्टोर', 'स्टोअर बॅकअप व रिस्टोर')}
              </h2>
              <p className="mt-1 text-xs text-gray-500">
                Download or restore products, customers, khata transactions, sales, suppliers, purchases, and expenses as JSON.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <select
                aria-label="Restore mode"
                value={restoreMode}
                onChange={(e) => setRestoreMode(e.target.value)}
                className="rounded-xl border border-gray-200 bg-gray-50 px-2.5 py-2 text-xs font-semibold text-gray-700 outline-none"
              >
                <option value="merge">Merge</option>
                <option value="replace">Replace</option>
              </select>
              <button
                type="button"
                disabled={restoringBackup}
                onClick={() => restoreInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-primary-200 bg-primary-50 px-3 py-2.5 text-xs font-bold text-primary-700 hover:bg-primary-100 cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" /> {restoringBackup ? 'Restoring...' : 'Restore'}
              </button>
              <button type="button" onClick={downloadBackup} className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-primary-700 cursor-pointer">
                <Download className="w-3.5 h-3.5" /> Download
              </button>
            </div>
          </div>
          <input
            ref={restoreInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleRestoreFileChange}
          />
          {backupNotice && (
            <div className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${backupNotice.type === 'error'
              ? 'bg-red-500/10 border-red-500/20 text-red-700'
              : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700'
              }`}>
              {backupNotice.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
              <span>{backupNotice.text}</span>
            </div>
          )}
        </motion.div>

        {/* Reset Password */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12 }}
          className="glass-card p-5"
        >
          <div className="flex items-center gap-2 mb-4">
            <KeyRound className="w-5 h-5 text-primary-600" />
            <h2 className="font-semibold text-gray-800 dark:text-white">
              {tr('Reset Password', 'पासवर्ड बदलें', 'पासवर्ड बदला')}
            </h2>
          </div>

          {passwordNotice && (
            <div className={`mb-4 p-3 rounded-xl text-xs flex items-center gap-2 border ${passwordNotice.type === 'error'
              ? 'bg-red-500/10 border-red-500/20 text-red-700'
              : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700'
              }`}>
              {passwordNotice.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
              <span>{passwordNotice.text}</span>
            </div>
          )}

          <form onSubmit={handleResetPassword} className="space-y-3">
            <div>
              <label htmlFor="settings-curr-pass" className="block text-xs font-medium text-gray-500 mb-1">
                {tr('Current Password', 'मौजूदा पासवर्ड', 'सध्याचा पासवर्ड')}
              </label>
              <div className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5 border border-gray-200 focus-within:border-primary-400">
                <Lock className="w-4 h-4 text-gray-400 shrink-0" />
                <input
                  id="settings-curr-pass"
                  type="password"
                  required
                  value={passwordForm.current}
                  onChange={(e) => setPasswordForm((f) => ({ ...f, current: e.target.value }))}
                  placeholder={tr('Enter current password', 'मौजूदा पासवर्ड डालें', 'सध्याचा पासवर्ड टाका')}
                  className="bg-transparent text-sm outline-none w-full text-gray-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="settings-new-pass" className="block text-xs font-medium text-gray-500 mb-1">
                  {tr('New Password', 'नया पासवर्ड', 'नवीन पासवर्ड')}
                </label>
                <div className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5 border border-gray-200 focus-within:border-primary-400">
                  <KeyRound className="w-4 h-4 text-gray-400 shrink-0" />
                  <input
                    id="settings-new-pass"
                    type="password"
                    required
                    minLength={8}
                    value={passwordForm.next}
                    onChange={(e) => setPasswordForm((f) => ({ ...f, next: e.target.value }))}
                    placeholder={tr('Min 8 characters', 'कम से कम 8 अक्षर', 'किमान 8 अक्षरे')}
                    className="bg-transparent text-sm outline-none w-full text-gray-700"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="settings-confirm-pass" className="block text-xs font-medium text-gray-500 mb-1">
                  {tr('Confirm New Password', 'नया पासवर्ड दोहराएं', 'नवीन पासवर्ड पुष्टी करा')}
                </label>
                <div className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5 border border-gray-200 focus-within:border-primary-400">
                  <Lock className="w-4 h-4 text-gray-400 shrink-0" />
                  <input
                    id="settings-confirm-pass"
                    type="password"
                    required
                    minLength={8}
                    value={passwordForm.confirm}
                    onChange={(e) => setPasswordForm((f) => ({ ...f, confirm: e.target.value }))}
                    placeholder={tr('Re-enter new password', 'फिर से नया पासवर्ड डालें', 'पुन्हा नवीन पासवर्ड टाका')}
                    className="bg-transparent text-sm outline-none w-full text-gray-700"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={resettingPassword}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-white primary-action flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <KeyRound className="w-4 h-4" />
              {resettingPassword
                ? tr('Updating...', 'अपडेट हो रहा है...', 'अपडेट होत आहे...')
                : tr('Update Password', 'पासवर्ड अपडेट करें', 'पासवर्ड अपडेट करा')}
            </button>
          </form>
        </motion.div>

        {/* Danger Zone: Delete Shop Owner Account */}
        {currentUser?.role === 'owner' && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="rounded-2xl border border-red-200 bg-red-50/70 p-5 space-y-3"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h2 className="text-sm font-bold text-red-800">
                  {tr('Delete Shop Account', 'दुकान अकाउंट डिलीट करें', 'दुकान खाते हटवा')}
                </h2>
                <p className="text-xs text-red-700/80 mt-0.5 leading-relaxed">
                  {tr(
                    'Permanently remove your store profile, inventory, sales bills, and khata records. You will receive a full account report before leaving.',
                    'अपना स्टोर प्रोफ़ाइल, इन्वेंटरी, बिक्री बिल और खाता रिकॉर्ड स्थायी रूप से हटाएं। जाने से पहले आपको पूरा अकाउंट रिपोर्ट मिलेगा।',
                    'तुमचे दुकान प्रोफाइल, साठा, विक्री बिले आणि खातेवही नोंदी कायमच्या हटवा. बाहेर पडण्यापूर्वी तुम्हाला संपूर्ण खाते अहवाल मिळेल.',
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenDeleteModal}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              {tr('Delete My Account', 'मेरा अकाउंट डिलीट करें', 'माझे खाते हटवा')}
            </button>
          </motion.div>
        )}
      </div>

      {/* ===== Step 1: Retention & Confirmation Modal ===== */}
      <AnimatePresence>
        {showDeleteModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => !deletingAccount && setShowDeleteModal(false)}
          >
            <motion.div
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94 }}
              className="bg-[#fffdfa] rounded-2xl p-6 max-w-lg w-full shadow-2xl border border-[#e8e3d9] space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <HeartHandshake className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-gray-900">
                      {tr('Wait! Stay to Keep Managing Your Shop Well', 'रुकिए! अपनी दुकान को स्मार्ट तरीके से चलाते रहें', 'थांबा! तुमचे दुकान चांगल्या प्रकारे सांभाळत राहा')}
                    </h3>
                    <p className="text-xs text-gray-500">
                      {shopName || currentUser?.store_name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  disabled={deletingAccount}
                  className="text-gray-400 hover:text-gray-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-primary-50 border border-primary-100 text-xs text-primary-900 space-y-1.5 leading-relaxed">
                <p className="font-bold">
                  {tr(
                    'Why shop owners stay with SmartDukaan:',
                    'दुकान मालिक SmartDukaan के साथ क्यों जुड़े रहते हैं:',
                    'दुकान मालक SmartDukaan सोबत का राहतात:',
                  )}
                </p>
                <p>• {tr('Track every rupee of pending Udhaar and send instant WhatsApp reminders.', 'बकाया उधार का पूरा हिसाब रखें और तुरंत WhatsApp रिमाइंडर भेजें।', 'उधारीचा प्रत्येक रुपया ट्रॅक करा आणि त्वरित WhatsApp स्मरणपत्र पाठवा.')}</p>
                <p>• {tr('Catch expiring items & dead stock early so your capital stays safe.', 'एक्सपायर होने वाले और डेड स्टॉक को समय पर पकड़ें ताकि पूंजी सुरक्षित रहे।', 'कालबाह्य होणारा माल आणि डेड स्टॉक वेळेवर ओळखून भांडवल वाचवा.')}</p>
                <p>• {tr('Fast manual & voice billing with automatic stock and GSTIN records.', 'तेज़ मैनुअल व आवाज़ बिलिंग और ऑटो स्टॉक अपडेट पाएं।', 'जलद मॅन्युअल व आवाज बिलिंगसह आपोआप साठा अपडेट मिळवा.')}</p>
              </div>

              {loadingSummary ? (
                <p className="text-xs text-gray-500 text-center py-2">Loading your store snapshot...</p>
              ) : accountSummary?.summary && (
                <div className="grid grid-cols-3 gap-2 text-center bg-[#f8f5ee] rounded-xl p-3 border border-[#e8e3d9]">
                  <div>
                    <p className="text-base font-extrabold text-gray-900">{accountSummary.summary.total_products}</p>
                    <p className="text-[11px] text-gray-500">Products</p>
                  </div>
                  <div>
                    <p className="text-base font-extrabold text-emerald-700">{formatCurrency(accountSummary.summary.total_sales)}</p>
                    <p className="text-[11px] text-gray-500">{accountSummary.summary.total_orders} Bills</p>
                  </div>
                  <div>
                    <p className="text-base font-extrabold text-amber-700">{formatCurrency(accountSummary.summary.pending_udhaar)}</p>
                    <p className="text-[11px] text-gray-500">{accountSummary.summary.total_customers} Khata</p>
                  </div>
                </div>
              )}

              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {tr(
                    'If you still proceed, your account and all store records will be permanently deleted, and a final downloadable account report will be shown.',
                    'यदि आप फिर भी आगे बढ़ते हैं, तो आपका अकाउंट और सभी रिकॉर्ड स्थायी रूप से हटा दिए जाएंगे और अंतिम रिपोर्ट दिखाई जाएगी।',
                    'तरीही पुढे गेल्यास तुमचे खाते आणि सर्व नोंदी कायमच्या हटवल्या जातील व अंतिम खाते अहवाल दिला जाईल.',
                  )}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  disabled={deletingAccount}
                  className="flex-1 primary-action px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {tr('Stay & Maintain My Shop', 'नहीं, दुकान चलाते रहें', 'थांबा, दुकान सांभाळत राहा')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteAccount}
                  disabled={deletingAccount}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-red-700 bg-red-100 hover:bg-red-200 border border-red-200 cursor-pointer disabled:opacity-60"
                >
                  {deletingAccount
                    ? 'Deleting & Preparing Report...'
                    : tr('Delete & Get Final Report', 'डिलीट करें और रिपोर्ट पाएं', 'हटवा आणि अहवाल घ्या')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===== Step 2: Final Account Farewell Report Modal ===== */}
      <AnimatePresence>
        {farewellReport && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          >
            <motion.div
              initial={{ scale: 0.94, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-[#fffdfa] rounded-2xl p-6 max-w-2xl w-full shadow-2xl border border-[#e8e3d9] max-h-[90vh] overflow-y-auto space-y-4"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[#e8e3d9] pb-3">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-[11px] font-bold mb-1">
                    Account Deleted · Final Report
                  </span>
                  <h3 className="text-lg font-extrabold text-gray-900">
                    {farewellReport.owner.store_name} — Final Account Summary
                  </h3>
                  <p className="text-xs text-gray-500">
                    Owner: {farewellReport.owner.full_name} (@{farewellReport.owner.username}) · GSTIN: {farewellReport.owner.gstin || 'N/A'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-[#f8f5ee] border border-[#e8e3d9]">
                  <p className="text-[11px] text-gray-500">Total Sales</p>
                  <p className="text-base font-extrabold text-emerald-700">
                    {formatCurrency(farewellReport.summary.total_sales)}
                  </p>
                  <p className="text-[10px] text-gray-500">{farewellReport.summary.total_orders} bills</p>
                </div>
                <div className="p-3 rounded-xl bg-[#f8f5ee] border border-[#e8e3d9]">
                  <p className="text-[11px] text-gray-500">Pending Debt</p>
                  <p className="text-base font-extrabold text-amber-700">
                    {formatCurrency(farewellReport.summary.pending_udhaar)}
                  </p>
                  <p className="text-[10px] text-gray-500">{farewellReport.summary.total_customers} customers</p>
                </div>
                <div className="p-3 rounded-xl bg-[#f8f5ee] border border-[#e8e3d9]">
                  <p className="text-[11px] text-gray-500">Inventory Value</p>
                  <p className="text-base font-extrabold text-gray-900">
                    {formatCurrency(farewellReport.summary.inventory_value)}
                  </p>
                  <p className="text-[10px] text-gray-500">{farewellReport.summary.total_products} products</p>
                </div>
                <div className="p-3 rounded-xl bg-[#f8f5ee] border border-[#e8e3d9]">
                  <p className="text-[11px] text-gray-500">Payment Split</p>
                  <p className="text-xs font-bold text-gray-800 mt-0.5">
                    Cash: {formatCurrency(farewellReport.summary.cash_sales)}
                  </p>
                  <p className="text-[10px] text-gray-500">
                    UPI: {formatCurrency(farewellReport.summary.upi_sales)} · Udhaar: {formatCurrency(farewellReport.summary.udhaar_sales)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-[#f8f5ee] border border-[#e8e3d9]">
                  <p className="font-bold text-gray-800 mb-2">Top Products</p>
                  {farewellReport.top_products?.length ? (
                    <ul className="space-y-1 text-gray-700">
                      {farewellReport.top_products.map((p) => (
                        <li key={p.name} className="flex justify-between">
                          <span className="truncate pr-2">{p.name} ({p.quantity})</span>
                          <span className="font-semibold shrink-0">{formatCurrency(p.revenue)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-gray-500">No sales recorded.</p>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-[#f8f5ee] border border-[#e8e3d9]">
                  <p className="font-bold text-gray-800 mb-2">Pending Khata Balances</p>
                  {farewellReport.pending_customers?.length ? (
                    <ul className="space-y-1 text-gray-700">
                      {farewellReport.pending_customers.map((c) => (
                        <li key={`${c.name}-${c.phone}`} className="flex justify-between">
                          <span className="truncate pr-2">{c.name} ({c.phone})</span>
                          <span className="font-semibold text-amber-700 shrink-0">{formatCurrency(c.pending_amount)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-gray-500">No pending udhaar balances.</p>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleDownloadFarewellReport}
                  className="flex-1 px-4 py-2.5 rounded-xl text-xs font-bold border border-[#dfd8cc] bg-white hover:bg-[#f8f5ee] text-gray-800 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download Account Report (.txt)
                </button>
                <button
                  type="button"
                  onClick={handleFinishFarewell}
                  className="flex-1 primary-action px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Done & Exit to Registration
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </PageWrapper>
  );
}
