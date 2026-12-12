import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Receipt, Upload, Camera, Check, RotateCcw, Zap, Package, Edit2, AlertCircle,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import { formatCurrency } from '../utils/formatters';
import { api } from '../services/api';

export default function BillScan() {
  const { state, dispatch } = useApp();
  const { language } = state;

  const [step, setStep] = useState('upload');
  const [result, setResult] = useState(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [editingIdx, setEditingIdx] = useState(null);
  const [saved, setSaved] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);
  const [aiStatus, setAiStatus] = useState(null);

  const fileInputRef = useRef(null);

  useEffect(() => {
    let active = true;
    api.getAiStatus().then((data) => { if (active) setAiStatus(data); }).catch(() => { });
    return () => { active = false; };
  }, []);

  const runScan = async (file) => {
    if (!file) return;
    setStep('processing');
    setStatusMsg(null);
    setSaved(false);
    setEditingIdx(null);
    setSelectedFileName(file.name);

    try {
      const data = await api.scanWholesalerBill(file);
      setResult({
        supplier: data.supplier_name,
        billNo: data.bill_number,
        billDate: data.bill_date,
        items: data.items.map((it) => ({
          name: it.product_name,
          qty: it.quantity,
          costPrice: it.cost_price,
          mrp: it.mrp,
          total: it.total,
          category: it.category,
          unit: it.unit || 'pkt',
        })),
        totalAmount: data.total_amount,
      });
      setStep('result');
    } catch (err) {
      setResult(null);
      setStep('upload');
      setSelectedFileName('');
      setStatusMsg({
        type: 'error',
        text: err?.status === 401
          ? 'Your session has expired. Please sign in again, then scan the supplier bill.'
          : `Could not scan this bill: ${err.message}`,
      });
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      runScan(file);
    }
    e.target.value = '';
  };

  const handleItemChange = (idx, field, val) => {
    const numVal = Math.max(0, Number(val) || 0);
    setResult((prev) => {
      if (!prev) return prev;
      const items = prev.items.map((it, i) => {
        if (i !== idx) return it;
        const updated = { ...it, [field]: numVal };
        updated.total = Number((updated.qty * updated.costPrice).toFixed(2));
        return updated;
      });
      const totalAmount = Number(items.reduce((sum, it) => sum + it.total, 0).toFixed(2));
      return { ...prev, items, totalAmount };
    });
  };

  const handleApplyToInventory = async () => {
    if (!result || result.items.length === 0) return;
    const missingMrpIdx = result.items.findIndex((it) => Number(it.mrp) <= 0);
    if (missingMrpIdx >= 0) {
      setEditingIdx(missingMrpIdx);
      setStatusMsg({
        type: 'error',
        text: `Please enter a valid selling MRP (> ₹0) for "${result.items[missingMrpIdx].name}" before updating inventory.`,
      });
      return;
    }
    setIsUpdating(true);
    setStatusMsg(null);
    try {
      const res = await api.applyScannedBill(
        result.items.map((it) => ({
          product_name: it.name,
          quantity: it.qty,
          cost_price: it.costPrice,
          mrp: it.mrp,
          category: it.category || 'Grocery',
          unit: it.unit || 'pkt',
        })),
      );
      setSaved(true);
      setEditingIdx(null);
      setStatusMsg({
        type: 'success',
        text: res?.message || 'Stock & cost prices updated in database successfully!',
      });
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          title: `Wholesaler Bill Applied (${result.billNo})`,
          time: 'Just now',
          type: 'inventory',
        },
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: `Failed to update inventory: ${err.message}`,
      });
    } finally {
      setIsUpdating(false);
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
    <PageWrapper title="Bill Scan" titleHi="बिल स्कैन">
      {/* Hero */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
        className="bg-gradient-to-r from-blue-600 to-indigo-600 rounded-2xl p-5 text-white text-center">
        <h2 className="text-lg font-bold mb-1">
          {language === 'hi' ? '📄 सप्लायर बिल स्कैन करो' : '📄 Scan Supplier Bill'}
        </h2>
        <p className="text-sm text-white/80">
          {language === 'hi' ? 'बिल की फोटो खींचो। स्टॉक और कीमत ऑटो अपडेट' : 'Photo your wholesale bill. Stock and cost prices auto-update'}
        </p>
        {aiStatus && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white">
            <Zap className="w-3 h-3" />
            {aiStatus.configured ? `${aiStatus.provider.toUpperCase()} · ${aiStatus.model}` : 'AI scanner key missing'}
          </p>
        )}
      </motion.div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Upload */}
      {step === 'upload' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
          <div
            className="glass-card p-8 text-center cursor-pointer hover:shadow-lg transition-shadow"
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="w-20 h-20 mx-auto rounded-2xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center mb-4">
              <Receipt className="w-10 h-10 text-blue-600" />
            </div>
            <p className="font-semibold text-gray-800 dark:text-white mb-1">
              {language === 'hi' ? 'सप्लायर बिल अपलोड करो' : 'Upload Supplier Bill'}
            </p>
            <p className="text-sm text-gray-500 mb-4">
              {language === 'hi' ? 'प्रिंटेड या हाथ से लिखा बिल चुनें' : 'Choose a printed or handwritten wholesale bill image'}
            </p>
            <div className="flex justify-center gap-3">
              <span className="px-3 py-1.5 rounded-lg bg-blue-100 dark:bg-blue-900/20 text-blue-700 text-xs font-medium flex items-center gap-1">
                <Camera className="w-3 h-3" /> Camera
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 text-xs font-medium flex items-center gap-1">
                <Upload className="w-3 h-3" /> Gallery
              </span>
            </div>
          </div>

        </motion.div>
      )}

      {/* Processing */}
      {step === 'processing' && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          className="glass-card p-12 text-center">
          <div className="w-16 h-16 mx-auto border-4 border-blue-200 border-t-blue-500 rounded-full animate-spin mb-4" />
          <p className="font-semibold text-gray-800 dark:text-white">
            {language === 'hi' ? 'AI बिल पढ़ रहा है...' : 'AI Reading Bill...'}
          </p>
          <p className="text-sm text-gray-500 mt-1">
            {selectedFileName ? `${selectedFileName} · ` : ''}
            {language === 'hi' ? 'आइटम, मात्रा, कीमत पहचान रहा है' : 'Extracting items, quantities, prices'}
          </p>
        </motion.div>
      )}

      {/* Status notification */}
      {statusMsg && (
        <div
          className={`p-4 rounded-xl flex items-center gap-3 text-sm ${statusMsg.type === 'success'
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
          {/* Supplier info */}
          <div className="glass-card p-4">
            <div className="flex items-center gap-2 mb-3">
              <Zap className="w-4 h-4 text-blue-500" />
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                {language === 'hi' ? 'बिल की जानकारी' : 'Bill Information'}
              </span>
              {selectedFileName && (
                <span className="ml-auto text-[11px] text-gray-400 truncate max-w-[180px]">{selectedFileName}</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-gray-400">{language === 'hi' ? 'सप्लायर' : 'Supplier'}</p>
                <p className="font-semibold text-gray-800 dark:text-white">{result.supplier}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400">{language === 'hi' ? 'बिल नंबर' : 'Bill No'}</p>
                <p className="font-semibold text-gray-800 dark:text-white">{result.billNo}</p>
              </div>
            </div>
          </div>

          {/* Items */}
          <div className="glass-card overflow-hidden">
            <div className="p-4 border-b border-gray-100 dark:border-gray-800">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-blue-500" />
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  {language === 'hi' ? 'आइटम · स्टॉक में जुड़ेंगे' : 'Items · Will Update Inventory'}
                </span>
                <span className="badge badge-info ml-auto">{result.items.length} items</span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[11px] text-gray-500 uppercase border-b border-gray-100 dark:border-gray-800">
                    <th className="text-left px-4 py-2">{language === 'hi' ? 'आइटम' : 'Item'}</th>
                    <th className="text-center px-4 py-2">{language === 'hi' ? 'मात्रा' : 'Qty'}</th>
                    <th className="text-right px-4 py-2">{language === 'hi' ? 'लागत' : 'Cost/Unit'}</th>
                    <th className="text-right px-4 py-2">MRP</th>
                    <th className="text-right px-4 py-2">{language === 'hi' ? 'कुल' : 'Total'}</th>
                    <th className="px-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((item, i) => (
                    <motion.tr key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.06 }}
                      className="border-b border-gray-50 dark:border-gray-800/50">
                      <td className="px-4 py-2.5 font-medium text-gray-800 dark:text-gray-200">{item.name}</td>
                      <td className="px-4 py-2.5 text-center text-gray-600 dark:text-gray-300">
                        {editingIdx === i ? (
                          <input
                            type="number"
                            min="1"
                            value={item.qty}
                            onChange={(e) => handleItemChange(i, 'qty', e.target.value)}
                            className="w-16 text-center rounded-lg border border-blue-300 px-1.5 py-0.5 text-sm bg-white dark:bg-gray-800"
                          />
                        ) : (
                          item.qty
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right text-gray-600 dark:text-gray-300">
                        {editingIdx === i ? (
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={item.costPrice}
                            onChange={(e) => handleItemChange(i, 'costPrice', e.target.value)}
                            className="w-20 text-right rounded-lg border border-blue-300 px-1.5 py-0.5 text-sm bg-white dark:bg-gray-800"
                          />
                        ) : (
                          formatCurrency(item.costPrice)
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right text-gray-600 dark:text-gray-300">
                        {editingIdx === i ? (
                          <input
                            type="number"
                            min="0.01"
                            step="0.5"
                            value={item.mrp ?? ''}
                            onChange={(e) => handleItemChange(i, 'mrp', e.target.value)}
                            className="w-20 text-right rounded-lg border border-blue-300 px-1.5 py-0.5 text-sm bg-white dark:bg-gray-800"
                          />
                        ) : (
                          item.mrp > 0 ? formatCurrency(item.mrp) : 'Add MRP'
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-gray-800 dark:text-white">{formatCurrency(item.total)}</td>
                      <td className="px-2">
                        {!saved && (
                          <button
                            type="button"
                            onClick={() => setEditingIdx(editingIdx === i ? null : i)}
                            className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer ${editingIdx === i ? 'text-blue-600' : 'text-gray-400'}`}
                            aria-label="Edit bill item"
                          >
                            {editingIdx === i ? <Check className="w-3.5 h-3.5" /> : <Edit2 className="w-3 h-3" />}
                          </button>
                        )}
                      </td>
                    </motion.tr>
                  ))}
                  <tr className="bg-blue-50/50 dark:bg-blue-900/10">
                    <td colSpan={4} className="px-4 py-2.5 text-right font-semibold text-gray-600 dark:text-gray-300">{language === 'hi' ? 'कुल राशि' : 'Total'}</td>
                    <td className="px-4 py-2.5 text-right text-lg font-bold text-blue-600">{formatCurrency(result.totalAmount)}</td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex gap-3">
            <button onClick={handleReset}
              className="flex-1 px-4 py-3 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 flex items-center justify-center gap-2 cursor-pointer">
              <RotateCcw className="w-4 h-4" /> {language === 'hi' ? 'फिर से' : 'Rescan'}
            </button>
            <button onClick={handleApplyToInventory}
              disabled={saved || isUpdating}
              className={`flex-1 px-4 py-3 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-60 ${saved ? 'bg-green-500' : 'bg-blue-600 hover:bg-blue-700 hover:shadow-lg'}`}>
              {saved ? <><Check className="w-4 h-4" /> Stock Updated!</> : isUpdating ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Updating...</> : <><Package className="w-4 h-4" /> {language === 'hi' ? 'स्टॉक अपडेट करो' : 'Update Inventory'}</>}
            </button>
          </div>
        </motion.div>
      )}
    </PageWrapper>
  );
}
