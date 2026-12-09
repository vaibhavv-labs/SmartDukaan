import { useState, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Upload, Camera, Check, RotateCcw, Zap, FileText, Edit2, AlertCircle,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { formatCurrency } from '../utils/formatters';

const DEMO_RESULT = {
  entries: [
    { customer: 'Rahul Sharma', items: '2kg cheeni + 1 refined oil', amount: 350, type: 'udhaar' },
    { customer: 'Anjali Gupta', items: 'Masala + Atta bag', amount: 620, type: 'udhaar' },
    { customer: 'Suresh Bhai', items: 'Purana udhaar jama (Cash)', amount: 500, type: 'paid' },
    { customer: 'Vikram Singh', items: 'Doodh dahi', amount: 180, type: 'udhaar' },
  ],
};

export default function KhataScan() {
  const { state, dispatch } = useApp();
  const { language } = state;

  const [step, setStep] = useState('upload');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [result, setResult] = useState(null);
  const [editingIdx, setEditingIdx] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  const fileInputRef = useRef(null);

  const runScan = async (file = null) => {
    setSelectedFileName(file ? file.name : 'Sample Khata Page');
    setStep('processing');
    setSaved(false);
    setStatusMsg(null);
    setEditingIdx(null);

    try {
      const data = await api.scanKhataSheet(file);
      const entries = (data.entries || []).map((e) => ({
        customer: e.customer_name,
        items: e.note || '',
        amount: Number(e.amount || 0),
        type: (e.type || 'GIVEN').toUpperCase() === 'RECEIVED' ? 'paid' : 'udhaar',
      }));
      setResult({ entries });
      setStep('result');
    } catch {
      setTimeout(() => {
        setResult({ entries: DEMO_RESULT.entries.map((e) => ({ ...e })) });
        setStep('result');
        setStatusMsg({
          type: 'error',
          text: language === 'hi'
            ? 'बैकएंड से संपर्क नहीं हुआ। सैंपल डेटा दिखाया जा रहा है।'
            : 'Backend unreachable. Showing offline sample Khata entries.',
        });
      }, 800);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) runScan(file);
    e.target.value = '';
  };

  const handleEntryChange = (idx, field, val) => {
    setResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        entries: prev.entries.map((entry, i) =>
          i === idx
            ? { ...entry, [field]: field === 'amount' ? Math.max(0, Number(val) || 0) : val }
            : entry,
        ),
      };
    });
  };

  const handleConfirmAndSave = async () => {
    if (!result || result.entries.length === 0) return;
    setSaving(true);
    setStatusMsg(null);
    setEditingIdx(null);

    try {
      const payload = result.entries.map((e) => ({
        customer_name: e.customer.trim() || 'Unknown Customer',
        amount: Number(e.amount) || 0,
        note: e.items,
        type: e.type === 'paid' ? 'RECEIVED' : 'GIVEN',
      }));
      const res = await api.applyScannedKhata(payload);
      setSaved(true);
      setStatusMsg({
        type: 'success',
        text: res?.message || 'Khata entries saved to customer ledgers!',
      });
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          title: `Khata Scan Applied (${payload.length} entries)`,
          time: 'Just now',
          type: 'khata',
        },
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: `Failed to save Khata entries: ${err.message}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setStep('upload');
    setResult(null);
    setSelectedFileName('');
    setEditingIdx(null);
    setSaved(false);
    setStatusMsg(null);
  };

  return (
    <PageWrapper title="Khata Scan" titleHi="खाता स्कैन">
      {/* Hero */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
        className="bg-gradient-to-r from-amber-500 to-orange-500 rounded-2xl p-5 text-white text-center">
        <h2 className="text-lg font-bold mb-1">
          {language === 'hi' ? '📸 हाथ से लिखा खाता स्कैन करो' : '📸 Scan Your Handwritten Khata'}
        </h2>
        <p className="text-sm text-white/80">
          {language === 'hi' ? 'फोटो खींचो। AI पढ़ेगा और डिजिटल बनाएगा' : 'Take a photo. AI reads messy handwriting into digital records'}
        </p>
      </motion.div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Upload Area */}
      {step === 'upload' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
          <div
            className="glass-card p-8 text-center cursor-pointer hover:shadow-lg transition-shadow"
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="w-20 h-20 mx-auto rounded-2xl bg-amber-50 dark:bg-amber-900/30 flex items-center justify-center mb-4">
              <Camera className="w-10 h-10 text-amber-600" />
            </div>
            <p className="font-semibold text-gray-800 dark:text-white mb-1">
              {language === 'hi' ? 'खाता की फोटो अपलोड करो' : 'Upload Khata Photo'}
            </p>
            <p className="text-sm text-gray-500 mb-4">
              {language === 'hi' ? 'टैप करके कैमरा या गैलरी से चुनो' : 'Tap to capture or choose from gallery'}
            </p>
            <div className="flex justify-center gap-3">
              <span className="px-3 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-900/20 text-amber-700 text-xs font-medium flex items-center gap-1">
                <Camera className="w-3 h-3" /> Camera
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 text-xs font-medium flex items-center gap-1">
                <Upload className="w-3 h-3" /> Gallery
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => runScan(null)}
            className="w-full py-2.5 rounded-xl border border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400 text-xs font-semibold hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors cursor-pointer"
          >
            {language === 'hi' ? 'सैंपल खाता पेज टेस्ट करें' : 'Try Sample Khata Sheet Demo'}
          </button>
        </motion.div>
      )}

      {/* Processing */}
      {step === 'processing' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          className="glass-card p-12 text-center">
          <div className="w-16 h-16 mx-auto border-4 border-amber-200 border-t-amber-500 rounded-full animate-spin mb-4" />
          <p className="font-semibold text-gray-800 dark:text-white">
            {language === 'hi' ? 'AI खाता पढ़ रहा है...' : 'AI Reading Your Khata...'}
          </p>
          <p className="text-sm text-gray-500 mt-1">
            {selectedFileName ? `${selectedFileName} · ` : ''}
            {language === 'hi' ? 'हाथ की लिखावट पहचान रहा है' : 'Recognizing handwriting patterns'}
          </p>
        </motion.div>
      )}

      {statusMsg && (
        <div
          className={`p-4 rounded-xl flex items-center gap-3 text-sm ${
            statusMsg.type === 'success'
              ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
              : 'bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400'
          }`}
        >
          {statusMsg.type === 'success' ? <Check className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Result */}
      {step === 'result' && result && (
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          <div className="glass-card p-4">
            <div className="flex items-center gap-2 mb-3">
              <Zap className="w-4 h-4 text-amber-500" />
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                {language === 'hi' ? 'AI ने पढ़ा · ये मिला' : 'AI Parsed Result · Extracted Entries'}
              </span>
              <span className="badge badge-success ml-auto">{result.entries.length} entries</span>
            </div>

            <div className="space-y-3">
              {result.entries.map((entry, i) => (
                <motion.div key={i} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}
                  className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-800/50 rounded-xl">
                  <div className="w-8 h-8 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center text-xs font-bold text-amber-700 shrink-0">
                    {(entry.customer || '?')[0]}
                  </div>
                  <div className="flex-1 min-w-0">
                    {editingIdx === i ? (
                      <div className="space-y-1">
                        <input
                          type="text"
                          value={entry.customer}
                          onChange={(e) => handleEntryChange(i, 'customer', e.target.value)}
                          className="w-full px-2 py-1 text-sm rounded border border-amber-300 bg-white dark:bg-gray-800"
                        />
                        <input
                          type="text"
                          value={entry.items}
                          onChange={(e) => handleEntryChange(i, 'items', e.target.value)}
                          className="w-full px-2 py-1 text-xs rounded border border-gray-300 bg-white dark:bg-gray-800"
                        />
                      </div>
                    ) : (
                      <>
                        <p className="text-sm font-semibold text-gray-800 dark:text-white">{entry.customer}</p>
                        <p className="text-xs text-gray-500 truncate">{entry.items}</p>
                      </>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    {editingIdx === i ? (
                      <div className="flex flex-col items-end gap-1">
                        <input
                          type="number"
                          min="0"
                          value={entry.amount}
                          onChange={(e) => handleEntryChange(i, 'amount', e.target.value)}
                          className="w-20 text-right px-2 py-0.5 text-sm rounded border border-amber-300 bg-white dark:bg-gray-800"
                        />
                        <select
                          value={entry.type}
                          onChange={(e) => handleEntryChange(i, 'type', e.target.value)}
                          className="text-[11px] rounded border border-gray-300 bg-white dark:bg-gray-800 px-1 py-0.5"
                        >
                          <option value="udhaar">Udhaar</option>
                          <option value="paid">Paid</option>
                        </select>
                      </div>
                    ) : (
                      <>
                        <p className="text-sm font-bold text-gray-800 dark:text-white">{formatCurrency(entry.amount)}</p>
                        <span className={`text-[10px] font-medium ${entry.type === 'udhaar' ? 'text-amber-600' : 'text-green-600'}`}>
                          {entry.type === 'udhaar' ? 'Udhaar' : 'Paid'}
                        </span>
                      </>
                    )}
                  </div>
                  {!saved && (
                    <button
                      type="button"
                      onClick={() => setEditingIdx(editingIdx === i ? null : i)}
                      className={`p-1.5 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 cursor-pointer ${editingIdx === i ? 'text-amber-600' : 'text-gray-400'}`}
                      aria-label="Edit entry"
                    >
                      {editingIdx === i ? <Check className="w-3.5 h-3.5" /> : <Edit2 className="w-3 h-3" />}
                    </button>
                  )}
                </motion.div>
              ))}
            </div>
          </div>

          <div className="flex gap-3">
            <button onClick={handleReset}
              className="flex-1 px-4 py-3 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 flex items-center justify-center gap-2 cursor-pointer">
              <RotateCcw className="w-4 h-4" /> {language === 'hi' ? 'फिर से' : 'Rescan'}
            </button>
            <button
              onClick={handleConfirmAndSave}
              disabled={saved || saving}
              className={`flex-1 px-4 py-3 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${saved ? 'bg-green-500' : 'gradient-primary hover:shadow-lg'}`}
            >
              {saved ? (
                <><Check className="w-4 h-4" /> Saved to Khata!</>
              ) : saving ? (
                <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Saving...</>
              ) : (
                <><FileText className="w-4 h-4" /> {language === 'hi' ? 'खाता में सेव करो' : 'Confirm & Save to Khata'}</>
              )}
            </button>
          </div>
        </motion.div>
      )}
    </PageWrapper>
  );
}
