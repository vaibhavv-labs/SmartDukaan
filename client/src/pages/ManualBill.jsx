import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ReceiptText, Plus, Minus, Trash2, ShoppingCart, Check, RotateCcw,
  Mic, ScanLine, Receipt, Banknote, Smartphone, CreditCard, User, AlertCircle, ArrowRight, Camera, X, Printer, Share2,
} from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { useApp } from '../context/AppContext';
import inventoryData from '../data/inventory.json';
import customersData from '../data/customers.json';
import { api } from '../services/api';
import { formatCurrency } from '../utils/formatters';
import { localize } from '../utils/i18n';

function normalizeProduct(p) {
  return {
    id: p.id,
    name: p.name,
    category: p.category || 'Grocery',
    stock: Number(p.stock ?? 0),
    unit: p.unit || 'pcs',
    sellPrice: Number(p.sell_price ?? p.sellPrice ?? 0),
    barcode: String(p.barcode ?? '').trim(),
  };
}

function normalizeCustomer(c) {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone || '',
    pendingAmount: Number(c.pending_amount ?? c.pendingAmount ?? 0),
  };
}

export default function ManualBill() {
  const { state, dispatch } = useApp();
  const { language } = state;
  const tr = (en, hi, mr) => localize(language, en, hi, mr);

  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [isLive, setIsLive] = useState(true);

  const [selectedProductId, setSelectedProductId] = useState('');
  const [qtyInput, setQtyInput] = useState('1');
  const [billItems, setBillItems] = useState([]);

  const [paymentMode, setPaymentMode] = useState('Cash');
  const [splitPayments, setSplitPayments] = useState({ Cash: '', UPI: '', Udhaar: '' });
  const [discountInput, setDiscountInput] = useState('0');
  const [roundOffInput, setRoundOffInput] = useState('0');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [savedInvoice, setSavedInvoice] = useState(null);
  const [savedSale, setSavedSale] = useState(null);
  const [statusMsg, setStatusMsg] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerCode, setScannerCode] = useState('');
  const [scannerError, setScannerError] = useState('');
  const [linkingCode, setLinkingCode] = useState(false);
  const scannerVideoRef = useRef(null);
  const scannerStreamRef = useRef(null);
  const scannerFrameRef = useRef(null);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const [prodRes, custRes] = await Promise.all([
        api.getProducts({ limit: 500 }),
        api.getCustomers(),
      ]);
      const normalizedProds = (Array.isArray(prodRes) ? prodRes : [])
        .map(normalizeProduct)
        .sort((a, b) => a.name.localeCompare(b.name));
      const normalizedCusts = (Array.isArray(custRes) ? custRes : [])
        .map(normalizeCustomer)
        .sort((a, b) => a.name.localeCompare(b.name));
      setProducts(normalizedProds);
      setCustomers(normalizedCusts);
      if (normalizedProds.length > 0) {
        setSelectedProductId((prev) => prev || String(normalizedProds[0].id));
      }
      setIsLive(true);
    } catch {
      const fallbackProds = inventoryData
        .map(normalizeProduct)
        .sort((a, b) => a.name.localeCompare(b.name));
      const fallbackCusts = customersData
        .map(normalizeCustomer)
        .sort((a, b) => a.name.localeCompare(b.name));
      setProducts(fallbackProds);
      setCustomers(fallbackCusts);
      if (fallbackProds.length > 0) {
        setSelectedProductId((prev) => prev || String(fallbackProds[0].id));
      }
      setIsLive(false);
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getProducts({ limit: 500 }),
      api.getCustomers(),
    ])
      .then(([prodRes, custRes]) => {
        if (!active) return;
        const normalizedProds = (Array.isArray(prodRes) ? prodRes : [])
          .map(normalizeProduct)
          .sort((a, b) => a.name.localeCompare(b.name));
        const normalizedCusts = (Array.isArray(custRes) ? custRes : [])
          .map(normalizeCustomer)
          .sort((a, b) => a.name.localeCompare(b.name));
        setProducts(normalizedProds);
        setCustomers(normalizedCusts);
        if (normalizedProds.length > 0) {
          setSelectedProductId((prev) => prev || String(normalizedProds[0].id));
        }
        setIsLive(true);
      })
      .catch(() => {
        if (!active) return;
        const fallbackProds = inventoryData
          .map(normalizeProduct)
          .sort((a, b) => a.name.localeCompare(b.name));
        const fallbackCusts = customersData
          .map(normalizeCustomer)
          .sort((a, b) => a.name.localeCompare(b.name));
        setProducts(fallbackProds);
        setCustomers(fallbackCusts);
        if (fallbackProds.length > 0) {
          setSelectedProductId((prev) => prev || String(fallbackProds[0].id));
        }
        setIsLive(false);
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => { active = false; };
  }, []);

  const selectedProduct = useMemo(
    () => products.find((p) => String(p.id) === String(selectedProductId)) || null,
    [products, selectedProductId],
  );

  const parsedQty = Math.max(0, Number(qtyInput) || 0);
  const previewSubtotal = selectedProduct
    ? Number((parsedQty * selectedProduct.sellPrice).toFixed(2))
    : 0;

  const subtotalAmount = useMemo(
    () => Number(billItems.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2)),
    [billItems],
  );
  const discountAmount = Math.min(subtotalAmount, Math.max(0, Number(discountInput) || 0));
  const roundOffAmount = Math.max(-1, Math.min(1, Number(roundOffInput) || 0));
  const grandTotal = Math.max(0, Number((subtotalAmount - discountAmount + roundOffAmount).toFixed(2)));
  const splitTotal = Number(Object.values(splitPayments).reduce((sum, value) => sum + (Number(value) || 0), 0).toFixed(2));
  const hasCreditPayment = paymentMode === 'Udhaar' || (paymentMode === 'Split' && (Number(splitPayments.Udhaar) || 0) > 0);

  const totalUnitsCount = useMemo(
    () => billItems.reduce((sum, item) => sum + item.quantity, 0),
    [billItems],
  );

  const addProductToBill = useCallback((product, quantity = 1) => {
    if (!product || quantity <= 0) return;
    setBillItems((prev) => {
      const existingIdx = prev.findIndex((it) => it.product_id === product.id);
      if (existingIdx >= 0) {
        return prev.map((it, idx) => idx !== existingIdx ? it : {
          ...it,
          quantity: Number((it.quantity + quantity).toFixed(2)),
          subtotal: Number(((it.quantity + quantity) * it.unit_price).toFixed(2)),
        });
      }
      return [...prev, {
        product_id: product.id, product_name: product.name, unit: product.unit,
        stock: product.stock, quantity, unit_price: product.sellPrice,
        subtotal: Number((quantity * product.sellPrice).toFixed(2)),
      }];
    });
  }, []);

  const closeScanner = useCallback(() => {
    if (scannerFrameRef.current) cancelAnimationFrame(scannerFrameRef.current);
    scannerStreamRef.current?.getTracks().forEach((track) => track.stop());
    scannerStreamRef.current = null;
    setScannerOpen(false);
  }, []);

  const applyScannedCode = useCallback((rawCode) => {
    const code = String(rawCode || '').trim();
    if (!code) return;
    setScannerCode(code);
    const productIdMatch = code.match(/(?:product:|product\/)(\d+)$/i);
    const product = products.find((item) => item.barcode === code)
      || (productIdMatch && products.find((item) => String(item.id) === productIdMatch[1]));
    if (!product) {
      setScannerError(`No catalog product matches “${code}”. Select the correct product on the bill screen, then link this code once.`);
      return;
    }
    addProductToBill(product, 1);
    setSelectedProductId(String(product.id));
    setStatusMsg({ type: 'success', text: `${product.name} added to bill from scanner.` });
    closeScanner();
  }, [addProductToBill, closeScanner, products]);

  const linkCodeToSelectedProduct = async () => {
    if (!scannerCode || !selectedProduct) return;
    setLinkingCode(true);
    setScannerError('');
    try {
      const updated = await api.updateProduct(selectedProduct.id, { barcode: scannerCode });
      const normalized = normalizeProduct(updated);
      setProducts((previous) => previous.map((product) => product.id === normalized.id ? normalized : product));
      addProductToBill(normalized, 1);
      setStatusMsg({ type: 'success', text: `${normalized.name} linked to this code and added to bill.` });
      closeScanner();
    } catch (error) {
      setScannerError(error.message || 'Could not link this code to the selected product.');
    } finally {
      setLinkingCode(false);
    }
  };

  useEffect(() => {
    if (!scannerOpen) return undefined;
    let active = true;
    const startScanner = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!active) { stream.getTracks().forEach((track) => track.stop()); return; }
        scannerStreamRef.current = stream;
        if (scannerVideoRef.current) {
          scannerVideoRef.current.srcObject = stream;
          await scannerVideoRef.current.play();
        }
        if (!('BarcodeDetector' in window)) {
          setScannerError('Camera preview is available, but this browser cannot decode codes. Use Chrome/Edge on Android or enter the barcode / QR value below.');
          return;
        }
        const detector = new window.BarcodeDetector({ formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'upc_a', 'upc_e'] });
        const scanFrame = async () => {
          if (!active || !scannerVideoRef.current) return;
          try {
            const results = await detector.detect(scannerVideoRef.current);
            if (results[0]?.rawValue) { applyScannedCode(results[0].rawValue); return; }
          } catch { /* Try again on the next frame. */ }
          scannerFrameRef.current = requestAnimationFrame(scanFrame);
        };
        scanFrame();
      } catch {
        setScannerError('Camera permission was not granted. Enter the barcode or QR value below.');
      }
    };
    startScanner();
    return () => {
      active = false;
      if (scannerFrameRef.current) cancelAnimationFrame(scannerFrameRef.current);
      scannerStreamRef.current?.getTracks().forEach((track) => track.stop());
      scannerStreamRef.current = null;
    };
  }, [applyScannedCode, scannerOpen]);

  const handleAddProduct = (e) => {
    e.preventDefault();
    if (!selectedProduct || parsedQty <= 0) {
      setStatusMsg({
        type: 'error',
        text: tr(
          'Select a product and enter a quantity greater than 0.',
          'कृपया प्रोडक्ट चुनें और 0 से ज़्यादा मात्रा डालें।',
          'कृपया उत्पादन निवडा आणि 0 पेक्षा जास्त प्रमाण टाका.',
        ),
      });
      return;
    }

    setStatusMsg(null);
    setSavedInvoice(null);
    setSavedSale(null);

    addProductToBill(selectedProduct, parsedQty);
    setQtyInput('1');
  };

  const updateItemQty = (idx, nextQtyRaw) => {
    const nextQty = Number(nextQtyRaw);
    if (Number.isNaN(nextQty) || nextQty <= 0) {
      setBillItems((prev) => prev.filter((_, i) => i !== idx));
      return;
    }
    setBillItems((prev) =>
      prev.map((item, i) => (
        i === idx
          ? {
              ...item,
              quantity: Number(nextQty.toFixed(2)),
              subtotal: Number((nextQty * item.unit_price).toFixed(2)),
            }
          : item
      )),
    );
  };

  const removeItem = (idx) => {
    setBillItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleReset = () => {
    setBillItems([]);
    setQtyInput('1');
    setPaymentMode('Cash');
    setSplitPayments({ Cash: '', UPI: '', Udhaar: '' });
    setDiscountInput('0');
    setRoundOffInput('0');
    setSelectedCustomerId('');
    setNotes('');
    setSavedInvoice(null);
    setStatusMsg(null);
  };

  const handleSaveBill = async () => {
    if (billItems.length === 0 || saving) return;

    const chosenCustomer = customers.find((c) => String(c.id) === String(selectedCustomerId)) || null;
    if (hasCreditPayment && !chosenCustomer) {
      setStatusMsg({
        type: 'error',
        text: tr(
          'Please select a customer for an Udhaar (credit) bill.',
          'उधार बिल के लिए कृपया ग्राहक चुनें।',
          'उधारी बिलासाठी कृपया ग्राहक निवडा.',
        ),
      });
      return;
    }
    if (paymentMode === 'Split' && Math.abs(splitTotal - grandTotal) > 0.01) {
      setStatusMsg({ type: 'error', text: `Split total (${formatCurrency(splitTotal)}) must equal bill total (${formatCurrency(grandTotal)}).` });
      return;
    }

    setSaving(true);
    setStatusMsg(null);

    const payload = {
      customer_id: chosenCustomer ? chosenCustomer.id : null,
      customer_name: chosenCustomer ? chosenCustomer.name : 'Walk-in Customer',
      payment_mode: paymentMode,
      total_amount: grandTotal,
      discount_amount: discountAmount,
      round_off_amount: roundOffAmount,
      payments: paymentMode === 'Split'
        ? Object.entries(splitPayments).filter(([, amount]) => Number(amount) > 0).map(([mode, amount]) => ({ mode, amount: Number(amount) }))
        : [],
      notes: notes.trim() || 'Manual Bill',
      items: billItems.map((it) => ({
        product_id: it.product_id,
        product_name: it.product_name,
        quantity: it.quantity,
        unit: it.unit,
        unit_price: it.unit_price,
        subtotal: it.subtotal,
      })),
    };

    try {
      const created = await api.createSale(payload);
      setSavedInvoice(created.invoice_no || `INV-${created.id}`);
      setSavedSale(created);
      setStatusMsg({
        type: 'success',
        text: `${tr('Bill saved', 'बिल सेव हो गया', 'बिल सेव्ह झाले')}: ${created.invoice_no || ''}`,
      });
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          title: `Manual Bill Saved: ${created.invoice_no || ''} (${formatCurrency(grandTotal)})`,
          time: 'Just now',
          type: 'sale',
        },
      });
      loadCatalog();
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: `${tr('Failed to save bill', 'बिल सेव नहीं हुआ', 'बिल सेव्ह झाले नाही')}: ${err.message}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const invoiceText = () => {
    if (!savedSale) return '';
    const itemLines = (savedSale.items || billItems).map((item) => `${item.product_name} × ${item.quantity} ${item.unit} — ${formatCurrency(item.subtotal)}`).join('\n');
    return `${state.shopName || 'SmartDukaan'}\nInvoice: ${savedSale.invoice_no}\nCustomer: ${savedSale.customer_name || 'Walk-in Customer'}\n\n${itemLines}\n\nTotal: ${formatCurrency(savedSale.total_amount)}`;
  };

  const printInvoice = () => {
    if (!savedSale) return;
    const popup = window.open('', '_blank', 'width=480,height=720');
    if (!popup) { setStatusMsg({ type: 'error', text: 'Allow pop-ups to print or save this invoice as PDF.' }); return; }
    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const rows = (savedSale.items || billItems).map((item) => `<tr><td>${escapeHtml(item.product_name)}</td><td>${item.quantity} ${escapeHtml(item.unit)}</td><td>₹${Number(item.subtotal).toFixed(2)}</td></tr>`).join('');
    popup.document.write(`<!doctype html><html><head><title>${escapeHtml(savedSale.invoice_no)}</title><style>body{font:14px Arial;color:#17201e;padding:28px;max-width:420px;margin:auto}h1{font-size:22px;margin:0}p{color:#56615e}table{width:100%;border-collapse:collapse;margin-top:20px}td,th{padding:8px 0;border-bottom:1px solid #ddd;text-align:left}td:last-child,th:last-child{text-align:right}.total{font-size:20px;font-weight:bold;margin-top:18px;text-align:right}@media print{body{padding:0}}</style></head><body><h1>${escapeHtml(state.shopName || 'SmartDukaan')}</h1><p>Invoice ${escapeHtml(savedSale.invoice_no)}<br>Customer: ${escapeHtml(savedSale.customer_name || 'Walk-in Customer')}<br>${new Date(savedSale.created_at || Date.now()).toLocaleString('en-IN')}</p><table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table><p class="total">Total: ₹${Number(savedSale.total_amount).toFixed(2)}</p><p>Thank you for shopping with us.</p><script>window.print();<${'/'}script></body></html>`);
    popup.document.close();
  };

  const shareInvoice = async () => {
    const text = invoiceText();
    try {
      if (navigator.share) await navigator.share({ title: `Invoice ${savedSale?.invoice_no || ''}`, text });
      else if (navigator.clipboard) { await navigator.clipboard.writeText(text); setStatusMsg({ type: 'success', text: 'Invoice summary copied. Paste it into WhatsApp or SMS.' }); }
      else setStatusMsg({ type: 'error', text: 'Sharing is not supported in this browser. Use Print to save the invoice as PDF.' });
    } catch (error) {
      if (error?.name !== 'AbortError') setStatusMsg({ type: 'error', text: 'Could not share the invoice.' });
    }
  };

  const openUpiPayment = () => {
    if (!savedSale) return;
    const upiId = state.upiId || state.currentUser?.upi_id;
    if (!upiId) { setStatusMsg({ type: 'error', text: 'Add your UPI ID in Settings before creating a UPI payment link.' }); return; }
    const params = new URLSearchParams({ pa: upiId, pn: state.shopName || 'SmartDukaan', am: String(savedSale.total_amount), cu: 'INR', tn: `Invoice ${savedSale.invoice_no}` });
    window.location.href = `upi://pay?${params.toString()}`;
    setStatusMsg({ type: 'success', text: 'UPI payment app opened. This demo cannot automatically confirm payment.' });
  };

  const otherInputModes = [
    {
      to: '/voice-billing',
      icon: Mic,
      title: tr('Voice Billing', 'आवाज़ से बिल', 'आवाजेतून बिल'),
      desc: tr('Speak items in Hinglish or English', 'बोलकर आइटम जोड़ें', 'बोलून वस्तू जोडा'),
      accent: 'text-primary-600 bg-primary-50',
    },
    {
      to: '/khata-scan',
      icon: ScanLine,
      title: tr('Scan Khata', 'खाता स्कैन', 'खातेवही स्कॅन'),
      desc: tr('Digitize handwritten udhaar pages', 'हाथ से लिखे खाते की फोटो स्कैन करें', 'हाताने लिहिलेली खातेवही स्कॅन करा'),
      accent: 'text-amber-600 bg-amber-50',
    },
    {
      to: '/bill-scan',
      icon: Receipt,
      title: tr('Scan Bill', 'बिल स्कैन', 'बिल स्कॅन'),
      desc: tr('Import stock from supplier invoices', 'सप्लायर बिल से स्टॉक अपडेट करें', 'पुरवठादार बिलातून साठा अपडेट करा'),
      accent: 'text-blue-600 bg-blue-50',
    },
  ];

  return (
    <PageWrapper title="Manual Bill" titleHi="मैनुअल बिल" titleMr="मॅन्युअल बिल">
      <div className="max-w-4xl mx-auto space-y-5">
        {!isLive && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-800 text-xs flex items-center justify-between">
            <span>
              {tr(
                'Offline catalog mode. Connect the backend server to save bills directly to SQLite.',
                'ऑफलाइन मोड। बिल सेव करने के लिए बैकएंड सर्वर कनेक्ट करें।',
                'ऑफलाइन मोड. बिल सेव्ह करण्यासाठी बॅकएंड सर्व्हर कनेक्ट करा.',
              )}
            </span>
            <button onClick={loadCatalog} className="font-semibold underline cursor-pointer">
              {tr('Retry', 'पुनः प्रयास', 'पुन्हा प्रयत्न')}
            </button>
          </div>
        )}

        {/* Quick Links to Other 3 Input Options */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {otherInputModes.map((mode) => (
            <Link
              key={mode.to}
              to={mode.to}
              className="glass-card p-3.5 flex items-center gap-3 group hover:border-primary-200 transition-all"
            >
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${mode.accent}`}>
                <mode.icon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-gray-800 truncate">{mode.title}</p>
                <p className="text-[11px] text-gray-500 truncate">{mode.desc}</p>
              </div>
              <ArrowRight className="w-4 h-4 text-gray-300 group-hover:text-primary-600 transition-colors shrink-0" />
            </Link>
          ))}
        </div>

        {/* Add Product Selector */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="glass-card p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <ReceiptText className="w-5 h-5 text-primary-600" />
              <h2 className="text-base font-bold text-gray-800">
                {tr('Add Items to Bill', 'बिल में आइटम जोड़ें', 'बिलात वस्तू जोडा')}
              </h2>
            </div>
            <span className="text-xs text-gray-500">
              {products.length} {tr('items in catalog', 'आइटम उपलब्ध', 'वस्तू उपलब्ध')}
            </span>
          </div>

          <button
            type="button"
            onClick={() => { setScannerError(''); setScannerCode(''); setScannerOpen(true); }}
            disabled={Boolean(savedInvoice)}
            className="mb-4 inline-flex items-center gap-2 rounded-xl border border-primary-200 bg-primary-50 px-3.5 py-2.5 text-sm font-bold text-primary-700 hover:bg-primary-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Camera className="h-4 w-4" /> Scan product QR / barcode
          </button>

          <form onSubmit={handleAddProduct} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-6">
              <label htmlFor="manual-bill-product" className="block text-xs font-medium text-gray-500 mb-1">
                {tr('Select Product', 'प्रोडक्ट चुनें', 'उत्पादन निवडा')}
              </label>
              <select
                id="manual-bill-product"
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                disabled={loadingCatalog || Boolean(savedInvoice)}
                className="w-full app-input px-3 py-2.5 text-sm text-gray-800 outline-none cursor-pointer"
              >
                {products.length === 0 ? (
                  <option value="">{loadingCatalog ? 'Loading products...' : 'No products found'}</option>
                ) : (
                  products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatCurrency(p.sellPrice)}/{p.unit} ({tr('Stock', 'स्टॉक', 'साठा')}: {p.stock})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="manual-bill-qty" className="block text-xs font-medium text-gray-500 mb-1">
                {tr('Quantity', 'मात्रा', 'प्रमाण')} {selectedProduct ? `(${selectedProduct.unit})` : ''}
              </label>
              <input
                id="manual-bill-qty"
                type="number"
                min="0.1"
                step="any"
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                disabled={Boolean(savedInvoice)}
                className="w-full app-input px-3 py-2.5 text-sm text-gray-800 outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <p className="text-xs font-medium text-gray-500 mb-1">
                {tr('Auto Price', 'स्वचालित कीमत', 'आपोआप दर')}
              </p>
              <div className="bg-[#f8f5ee] border border-[#e8e3d9] rounded-xl px-3 py-2.5 text-sm font-bold text-gray-800">
                {formatCurrency(previewSubtotal)}
                {selectedProduct && (
                  <span className="block text-[10px] font-normal text-gray-500">
                    @ {formatCurrency(selectedProduct.sellPrice)}/{selectedProduct.unit}
                  </span>
                )}
              </div>
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={!selectedProduct || Boolean(savedInvoice)}
                className="w-full primary-action px-4 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                {tr('Add', 'जोड़ें', 'जोडा')}
              </button>
            </div>
          </form>
        </motion.div>

        {scannerOpen && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-md rounded-2xl bg-[#fffdfa] p-5 shadow-2xl">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-gray-900">Scan product code</h2>
                  <p className="mt-0.5 text-xs text-gray-500">Point the camera at the product QR code or barcode.</p>
                </div>
                <button type="button" onClick={closeScanner} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close scanner"><X className="h-5 w-5" /></button>
              </div>
              <video ref={scannerVideoRef} muted playsInline className="aspect-square w-full rounded-xl bg-black object-cover" />
              {scannerError && <p className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">{scannerError}</p>}
              <form className="mt-4 flex gap-2" onSubmit={(event) => { event.preventDefault(); applyScannedCode(scannerCode); }}>
                <input value={scannerCode} onChange={(event) => setScannerCode(event.target.value)} placeholder="Enter barcode / QR value" className="min-w-0 flex-1 app-input px-3 py-2 text-sm outline-none" autoFocus />
                <button type="submit" className="rounded-xl bg-primary-600 px-3 text-sm font-bold text-white hover:bg-primary-700">Add</button>
              </form>
              {scannerError && scannerCode && selectedProduct && (
                <button
                  type="button"
                  onClick={linkCodeToSelectedProduct}
                  disabled={linkingCode}
                  className="mt-3 w-full rounded-xl border border-primary-200 bg-primary-50 px-3 py-2.5 text-sm font-bold text-primary-700 hover:bg-primary-100 disabled:opacity-60"
                >
                  {linkingCode ? 'Linking…' : `Link this code to ${selectedProduct.name} and add it`}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Status Message */}
        {statusMsg && (
          <div className={`p-3 rounded-xl text-sm flex items-center gap-2 border ${
            statusMsg.type === 'error'
              ? 'bg-red-500/10 border-red-500/20 text-red-700'
              : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-700'
          }`}>
            {statusMsg.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Current Bill Table + Payment & Total */}
        <div className="glass-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#e8e3d9]">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-primary-600" />
              <h3 className="text-sm font-bold text-gray-800">
                {tr('Current Bill', 'वर्तमान बिल', 'सध्याचे बिल')} ({billItems.length} {tr('items', 'आइटम', 'वस्तू')})
              </h3>
            </div>

            <div className="flex items-center gap-1.5">
              {['Cash', 'UPI', 'Udhaar', 'Split'].map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={Boolean(savedInvoice)}
                  onClick={() => setPaymentMode(mode)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer transition-all ${
                    paymentMode === mode
                      ? mode === 'Udhaar'
                        ? 'bg-amber-500 text-white'
                        : mode === 'UPI'
                          ? 'bg-blue-600 text-white'
                          : 'bg-emerald-600 text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {mode === 'Udhaar' ? (
                    <CreditCard className="w-3.5 h-3.5" />
                  ) : mode === 'UPI' ? (
                    <Smartphone className="w-3.5 h-3.5" />
                  ) : mode === 'Split' ? (
                    <ReceiptText className="w-3.5 h-3.5" />
                  ) : (
                    <Banknote className="w-3.5 h-3.5" />
                  )}
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {paymentMode === 'Split' && (
            <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-bold text-blue-900">Split payment</p>
                <p className={`text-xs font-semibold ${Math.abs(splitTotal - grandTotal) <= 0.01 ? 'text-emerald-700' : 'text-amber-700'}`}>Entered {formatCurrency(splitTotal)} / {formatCurrency(grandTotal)}</p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {['Cash', 'UPI', 'Udhaar'].map((mode) => (
                  <label key={mode} className="text-[11px] font-medium text-gray-600">
                    {mode} (₹)
                    <input type="number" min="0" step="0.01" value={splitPayments[mode]} disabled={Boolean(savedInvoice)} onChange={(event) => setSplitPayments((previous) => ({ ...previous, [mode]: event.target.value }))} className="mt-1 w-full app-input px-2 py-2 text-sm outline-none" />
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Customer & Note */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="manual-bill-customer" className="block text-xs font-medium text-gray-500 mb-1">
                {tr('Customer', 'ग्राहक', 'ग्राहक')} {paymentMode === 'Udhaar' ? '*' : `(${tr('optional', 'वैकल्पिक', 'ऐच्छिक')})`}
              </label>
              <div className="flex items-center gap-2 app-input px-3 py-2">
                <User className="w-4 h-4 text-primary-600 shrink-0" />
                <select
                  id="manual-bill-customer"
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  disabled={Boolean(savedInvoice)}
                  className="bg-transparent text-sm text-gray-800 outline-none w-full cursor-pointer"
                >
                  <option value="">{tr('Walk-in Customer', 'वॉक-इन ग्राहक', 'वॉक-इन ग्राहक')}</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="manual-bill-notes" className="block text-xs font-medium text-gray-500 mb-1">
                {tr('Note (optional)', 'नोट (वैकल्पिक)', 'टीप (ऐच्छिक)')}
              </label>
              <input
                id="manual-bill-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={Boolean(savedInvoice)}
                placeholder={tr('e.g. Counter sale, Home delivery', 'उदा. काउंटर बिक्री, होम डिलीवरी', 'उदा. काउंटर विक्री')}
                className="w-full app-input px-3 py-2 text-sm text-gray-800 outline-none"
              />
            </div>
          </div>

          {/* Items Table */}
          {billItems.length === 0 ? (
            <div className="text-center py-10 bg-[#f8f5ee] rounded-xl border border-dashed border-[#dfd8cc] text-gray-500 text-sm">
              {tr(
                'No items added yet. Select a product above and click Add.',
                'अभी कोई आइटम नहीं जुड़ा है। ऊपर से प्रोडक्ट चुनकर जोड़ें।',
                'अद्याप कोणतीही वस्तू जोडलेली नाही. वरून उत्पादन निवडून जोडा.',
              )}
            </div>
          ) : (
            <div className="bg-[#f8f5ee] rounded-xl overflow-x-auto border border-[#e8e3d9]">
              <table className="w-full text-sm min-w-[520px]">
                <thead>
                  <tr className="text-[11px] text-gray-500 uppercase border-b border-[#e8e3d9]">
                    <th className="text-left px-4 py-2.5">{tr('Item', 'आइटम', 'वस्तू')}</th>
                    <th className="text-center px-4 py-2.5">{tr('Qty', 'मात्रा', 'प्रमाण')}</th>
                    <th className="text-right px-4 py-2.5">{tr('Unit Price', 'दर', 'दर')}</th>
                    <th className="text-right px-4 py-2.5">{tr('Subtotal', 'कुल', 'एकूण')}</th>
                    {!savedInvoice && <th className="px-2"></th>}
                  </tr>
                </thead>
                <tbody>
                  {billItems.map((item, idx) => (
                    <tr key={item.product_id} className="border-b border-[#efeae0] last:border-0">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-gray-800">{item.product_name}</p>
                        <p className="text-[11px] text-gray-500">
                          {tr('Available', 'उपलब्ध', 'उपलब्ध')}: {item.stock} {item.unit}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          {!savedInvoice && (
                            <button
                              type="button"
                              onClick={() => updateItemQty(idx, item.quantity - 1)}
                              className="p-1 rounded bg-white border border-gray-200 hover:bg-gray-100 cursor-pointer"
                              aria-label={`Decrease quantity of ${item.product_name}`}
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                          )}
                          <input
                            type="number"
                            min="0.1"
                            step="any"
                            value={item.quantity}
                            disabled={Boolean(savedInvoice)}
                            onChange={(e) => updateItemQty(idx, e.target.value)}
                            aria-label={`Quantity for ${item.product_name}`}
                            className="w-16 text-center bg-white border border-gray-200 rounded-lg py-1 text-xs font-semibold outline-none"
                          />
                          <span className="text-xs text-gray-500">{item.unit}</span>
                          {!savedInvoice && (
                            <button
                              type="button"
                              onClick={() => updateItemQty(idx, item.quantity + 1)}
                              className="p-1 rounded bg-white border border-gray-200 hover:bg-gray-100 cursor-pointer"
                              aria-label={`Increase quantity of ${item.product_name}`}
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right text-gray-700">
                        {formatCurrency(item.unit_price)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-gray-900">
                        {formatCurrency(item.subtotal)}
                      </td>
                      {!savedInvoice && (
                        <td className="px-2 text-right">
                          <button
                            type="button"
                            onClick={() => removeItem(idx)}
                            className="p-1.5 rounded hover:bg-red-50 text-gray-400 hover:text-red-600 cursor-pointer"
                            aria-label={`Remove ${item.product_name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Total Display at End */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-gray-600">
              Invoice discount (₹)
              <input type="number" min="0" step="0.01" value={discountInput} onChange={(event) => setDiscountInput(event.target.value)} disabled={Boolean(savedInvoice)} className="mt-1 w-full app-input px-3 py-2 text-sm outline-none" />
            </label>
            <label className="text-xs font-medium text-gray-600">
              Round-off (₹)
              <input type="number" min="-1" max="1" step="0.01" value={roundOffInput} onChange={(event) => setRoundOffInput(event.target.value)} disabled={Boolean(savedInvoice)} className="mt-1 w-full app-input px-3 py-2 text-sm outline-none" />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-primary-50 rounded-xl border border-primary-100">
            <div>
              <p className="text-sm font-bold text-gray-800">
                {tr('Grand Total', 'कुल बिल राशि', 'एकूण रक्कम')}
              </p>
              <p className="text-xs text-gray-600">
                {billItems.length} {tr('line items', 'आइटम', 'वस्तू')} · {Number(totalUnitsCount.toFixed(2))} {tr('total qty', 'कुल मात्रा', 'एकूण प्रमाण')} · {paymentMode}
              </p>
            </div>
            <span className="text-2xl font-black text-primary-700">
              {formatCurrency(grandTotal)}
            </span>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={handleReset}
              className="sm:w-44 px-4 py-3 rounded-xl text-sm font-semibold text-gray-700 border border-[#dfd8cc] hover:bg-[#f8f5ee] flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              {savedInvoice ? tr('New Bill', 'नया बिल', 'नवीन बिल') : tr('Clear Bill', 'बिल साफ़ करें', 'बिल साफ करा')}
            </button>
            <button
              type="button"
              onClick={handleSaveBill}
              disabled={billItems.length === 0 || saving || Boolean(savedInvoice)}
              className={`flex-1 px-4 py-3 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 ${
                savedInvoice ? 'bg-emerald-600' : 'primary-action'
              }`}
            >
              {savedInvoice ? (
                <>
                  <Check className="w-4 h-4" />
                  {tr('Saved', 'सेव हो गया', 'सेव्ह झाले')} ({savedInvoice})
                </>
              ) : saving ? (
                tr('Saving Bill...', 'बिल सेव हो रहा है...', 'बिल सेव्ह होत आहे...')
              ) : (
                <>
                  <ShoppingCart className="w-4 h-4" />
                  {tr('Confirm & Save Bill', 'बिल सेव करें', 'बिल सेव्ह करा')}
                </>
              )}
            </button>
          </div>
          {savedSale && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <button type="button" onClick={printInvoice} className="rounded-xl border border-primary-200 bg-primary-50 px-4 py-2.5 text-sm font-bold text-primary-700 hover:bg-primary-100 flex items-center justify-center gap-2">
                <Printer className="w-4 h-4" /> Print / Save PDF
              </button>
              <button type="button" onClick={shareInvoice} className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-bold text-blue-700 hover:bg-blue-100 flex items-center justify-center gap-2">
                <Share2 className="w-4 h-4" /> Share invoice
              </button>
              <button type="button" onClick={openUpiPayment} className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-700 hover:bg-emerald-100 flex items-center justify-center gap-2">
                <Smartphone className="w-4 h-4" /> Pay by UPI
              </button>
            </div>
          )}
        </div>
      </div>
    </PageWrapper>
  );
}
