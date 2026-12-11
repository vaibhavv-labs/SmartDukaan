import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Upload, Check, AlertCircle, IndianRupee } from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { api } from '../services/api';
import { formatCurrency, formatDate } from '../utils/formatters';

export default function Operations() {
  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [report, setReport] = useState(null);
  const [notice, setNotice] = useState(null);
  const [settlingSupplierId, setSettlingSupplierId] = useState(null);
  const [settleAmount, setSettleAmount] = useState('');

  const [supplier, setSupplier] = useState({ name: '', phone: '' });
  const [purchase, setPurchase] = useState({
    supplier_id: '',
    product_id: '',
    quantity: 1,
    cost_price: 0,
    paid_amount: 0,
    bill_number: '',
  });
  const [expense, setExpense] = useState({ category: 'Electricity', amount: '', payment_mode: 'Cash', note: '' });
  const [bankRows, setBankRows] = useState([]);

  const showNotice = (type, text) => {
    setNotice({ type, text });
  };

  const applyLoadedData = useCallback((p, s, pu, e, r) => {
    setProducts(p);
    setSuppliers(s);
    setPurchases(pu);
    setExpenses(e);
    setReport(r);
    setPurchase((prev) => ({
      ...prev,
      product_id: prev.product_id || (p[0] ? String(p[0].id) : ''),
      cost_price: prev.product_id ? prev.cost_price : (p[0]?.cost_price || 0),
      supplier_id: prev.supplier_id || (s[0] ? String(s[0].id) : ''),
    }));
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const [p, s, pu, e, r] = await Promise.all([
        api.getProducts({ limit: 200 }),
        api.getSuppliers(),
        api.getPurchases(),
        api.getExpenses(),
        api.getProfitLoss(),
      ]);
      applyLoadedData(p, s, pu, e, r);
    } catch (err) {
      showNotice('error', err.message);
    }
  }, [applyLoadedData]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getProducts({ limit: 200 }),
      api.getSuppliers(),
      api.getPurchases(),
      api.getExpenses(),
      api.getProfitLoss(),
    ])
      .then(([p, s, pu, e, r]) => {
        if (active) applyLoadedData(p, s, pu, e, r);
      })
      .catch((err) => {
        if (active) showNotice('error', err.message);
      });
    return () => { active = false; };
  }, [applyLoadedData]);

  const supplierNames = useMemo(
    () => Object.fromEntries(suppliers.map((s) => [s.id, s.name])),
    [suppliers],
  );

  const addSupplier = async (event) => {
    event.preventDefault();
    try {
      await api.createSupplier(supplier);
      setSupplier({ name: '', phone: '' });
      showNotice('success', 'Supplier added.');
      await refreshData();
    } catch (err) {
      showNotice('error', err.message);
    }
  };

  const addPurchase = async (event) => {
    event.preventDefault();
    try {
      await api.createPurchase({
        supplier_id: Number(purchase.supplier_id),
        bill_number: purchase.bill_number,
        payment_mode: 'Cash',
        paid_amount: Number(purchase.paid_amount),
        items: [{
          product_id: Number(purchase.product_id),
          quantity: Number(purchase.quantity),
          cost_price: Number(purchase.cost_price),
        }],
      });
      showNotice('success', 'Purchase saved and stock updated.');
      await refreshData();
    } catch (err) {
      showNotice('error', err.message);
    }
  };

  const addExpense = async (event) => {
    event.preventDefault();
    try {
      await api.createExpense({ ...expense, amount: Number(expense.amount) });
      setExpense({ category: 'Electricity', amount: '', payment_mode: 'Cash', note: '' });
      showNotice('success', 'Expense recorded.');
      await refreshData();
    } catch (err) {
      showNotice('error', err.message);
    }
  };

  const handlePaySupplierDue = async (sup) => {
    const amount = Number(settleAmount);
    if (!amount || amount <= 0) {
      showNotice('error', 'Enter a valid payment amount.');
      return;
    }
    try {
      await api.paySupplierDue(sup.id, { amount, payment_mode: 'Cash' });
      setSettlingSupplierId(null);
      setSettleAmount('');
      showNotice('success', `Recorded ${formatCurrency(amount)} payment to ${sup.name}.`);
      await refreshData();
    } catch (err) {
      showNotice('error', err.message);
    }
  };

  const readBankCsv = (file) => {
    const reader = new FileReader();
    reader.onload = () => setBankRows(
      String(reader.result)
        .split(/\r?\n/)
        .filter(Boolean)
        .slice(0, 11)
        .map((line) => line.split(',').map((cell) => cell.trim())),
    );
    reader.readAsText(file);
  };

  return (
    <PageWrapper title="Operations" titleHi="संचालन">
      <div className="mx-auto max-w-5xl space-y-5">
        {notice && (
          <div className={`rounded-xl p-3 text-sm flex items-center gap-2 border ${
            notice.type === 'error'
              ? 'bg-red-500/10 border-red-500/20 text-red-700'
              : 'bg-primary-50 border-primary-100 text-primary-800'
          }`}>
            {notice.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <Check className="w-4 h-4 shrink-0" />}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Cash-View Financial Cards */}
        <section className="grid gap-4 md:grid-cols-4">
          {[
            ['Revenue', report?.revenue],
            ['Stock purchases', report?.stock_purchases],
            ['Expenses', report?.operating_expenses],
            ['Net cash view', report?.net_cash_view],
          ].map(([label, value]) => (
            <div key={label} className="glass-card p-4">
              <p className="text-xs text-gray-500">{label}</p>
              <p className="mt-1 text-xl font-extrabold">{formatCurrency(value || 0)}</p>
            </div>
          ))}
        </section>

        {/* Add Supplier + Record Expense */}
        <section className="grid gap-5 lg:grid-cols-2">
          <form onSubmit={addSupplier} className="glass-card space-y-3 p-5">
            <h2 className="font-bold">Add supplier</h2>
            <input required value={supplier.name} onChange={(e) => setSupplier({ ...supplier, name: e.target.value })} placeholder="Supplier name" className="w-full app-input p-2.5" />
            <input value={supplier.phone} onChange={(e) => setSupplier({ ...supplier, phone: e.target.value })} placeholder="Phone" className="w-full app-input p-2.5" />
            <button className="primary-action rounded-xl px-4 py-2 text-sm font-bold cursor-pointer">
              <Plus className="mr-1 inline w-4 h-4" />Add supplier
            </button>
          </form>

          <form onSubmit={addExpense} className="glass-card space-y-3 p-5">
            <h2 className="font-bold">Record expense</h2>
            <div className="grid grid-cols-2 gap-2.5">
              <input required value={expense.category} onChange={(e) => setExpense({ ...expense, category: e.target.value })} placeholder="Category (e.g. Electricity, Rent)" className="app-input p-2.5" />
              <input required type="number" min="1" step="any" value={expense.amount} onChange={(e) => setExpense({ ...expense, amount: e.target.value })} placeholder="Amount (₹)" className="app-input p-2.5" />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <select value={expense.payment_mode} onChange={(e) => setExpense({ ...expense, payment_mode: e.target.value })} className="app-input p-2.5">
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
              </select>
              <input value={expense.note} onChange={(e) => setExpense({ ...expense, note: e.target.value })} placeholder="Note (optional)" className="app-input p-2.5" />
            </div>
            <button className="primary-action rounded-xl px-4 py-2 text-sm font-bold cursor-pointer">Save expense</button>
          </form>
        </section>

        {/* Stock Inward Purchase */}
        <form onSubmit={addPurchase} className="glass-card grid gap-3 p-5 md:grid-cols-3">
          <h2 className="font-bold md:col-span-3">Stock inward purchase</h2>
          <select required value={purchase.supplier_id} onChange={(e) => setPurchase({ ...purchase, supplier_id: e.target.value })} className="app-input p-2.5">
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select required value={purchase.product_id} onChange={(e) => setPurchase({ ...purchase, product_id: e.target.value })} className="app-input p-2.5">
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input type="number" min="0.01" step="any" value={purchase.quantity} onChange={(e) => setPurchase({ ...purchase, quantity: e.target.value })} placeholder="Quantity" className="app-input p-2.5" />
          <input type="number" min="0" step="any" value={purchase.cost_price} onChange={(e) => setPurchase({ ...purchase, cost_price: e.target.value })} placeholder="Cost price" className="app-input p-2.5" />
          <input type="number" min="0" step="any" value={purchase.paid_amount} onChange={(e) => setPurchase({ ...purchase, paid_amount: e.target.value })} placeholder="Paid amount" className="app-input p-2.5" />
          <input value={purchase.bill_number} onChange={(e) => setPurchase({ ...purchase, bill_number: e.target.value })} placeholder="Supplier bill no." className="app-input p-2.5" />
          <button className="primary-action rounded-xl px-4 py-2 text-sm font-bold cursor-pointer">Save purchase</button>
        </form>

        {/* Suppliers & Dues List */}
        <section className="glass-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Suppliers & pending dues</h2>
            <span className="text-xs text-gray-500">{suppliers.length} suppliers</span>
          </div>
          {suppliers.length === 0 ? (
            <p className="text-xs text-gray-500">No suppliers added yet.</p>
          ) : (
            <div className="divide-y divide-gray-100">
              {suppliers.map((sup) => (
                <div key={sup.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="font-semibold text-gray-800">{sup.name}</p>
                    <p className="text-xs text-gray-500">{sup.phone || 'No phone'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`font-bold ${sup.pending_amount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      Due: {formatCurrency(sup.pending_amount || 0)}
                    </span>
                    {sup.pending_amount > 0 && (
                      settlingSupplierId === sup.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="1"
                            max={sup.pending_amount}
                            step="any"
                            value={settleAmount}
                            onChange={(e) => setSettleAmount(e.target.value)}
                            className="w-24 app-input px-2 py-1 text-xs"
                            placeholder="Amount"
                          />
                          <button type="button" onClick={() => handlePaySupplierDue(sup)} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white cursor-pointer">Pay</button>
                          <button type="button" onClick={() => setSettlingSupplierId(null)} className="rounded-lg border px-2 py-1 text-xs cursor-pointer">Cancel</button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { setSettlingSupplierId(sup.id); setSettleAmount(String(sup.pending_amount)); }}
                          className="inline-flex items-center gap-1 rounded-lg border border-primary-200 bg-primary-50 px-2.5 py-1 text-xs font-semibold text-primary-700 cursor-pointer"
                        >
                          <IndianRupee className="w-3 h-3" /> Settle due
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Purchases & Recorded Expenses */}
        <section className="grid gap-5 lg:grid-cols-2">
          <div className="glass-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold">Recent purchases</h2>
              <span className="text-xs text-gray-500">{purchases.length} records</span>
            </div>
            {purchases.length === 0 ? (
              <p className="text-xs text-gray-500">No purchases recorded yet.</p>
            ) : (
              <div className="overflow-auto max-h-64">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-gray-500">
                      <th className="py-1.5 pr-2">Supplier</th>
                      <th className="py-1.5 pr-2">Bill No</th>
                      <th className="py-1.5 pr-2 text-right">Total</th>
                      <th className="py-1.5 text-right">Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchases.slice(0, 15).map((p) => (
                      <tr key={p.id} className="border-b border-gray-100">
                        <td className="py-2 pr-2 font-medium text-gray-800">{supplierNames[p.supplier_id] || `#${p.supplier_id}`}</td>
                        <td className="py-2 pr-2 text-gray-500">{p.bill_number || '—'}</td>
                        <td className="py-2 pr-2 text-right font-semibold">{formatCurrency(p.total_amount)}</td>
                        <td className={`py-2 text-right font-semibold ${p.due_amount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {formatCurrency(p.due_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="glass-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold">Recorded expenses</h2>
              <span className="text-xs text-gray-500">{expenses.length} entries</span>
            </div>
            {expenses.length === 0 ? (
              <p className="text-xs text-gray-500">No expenses recorded yet.</p>
            ) : (
              <div className="overflow-auto max-h-64">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-gray-500">
                      <th className="py-1.5 pr-2">Category</th>
                      <th className="py-1.5 pr-2">Date</th>
                      <th className="py-1.5 pr-2">Mode</th>
                      <th className="py-1.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.slice(0, 15).map((exp) => (
                      <tr key={exp.id} className="border-b border-gray-100">
                        <td className="py-2 pr-2">
                          <p className="font-medium text-gray-800">{exp.category}</p>
                          {exp.note && <p className="text-[11px] text-gray-500 truncate max-w-[140px]">{exp.note}</p>}
                        </td>
                        <td className="py-2 pr-2 text-gray-500">{formatDate(exp.expense_date || exp.created_at)}</td>
                        <td className="py-2 pr-2 text-gray-600">{exp.payment_mode}</td>
                        <td className="py-2 text-right font-semibold text-red-700">{formatCurrency(exp.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* Bank Statement CSV Preview */}
        <section className="glass-card p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold">Bank statement CSV preview</h2>
              <p className="text-xs text-gray-500">Demo only: uploads nothing; preview rows locally for manual matching.</p>
            </div>
            <label className="cursor-pointer rounded-xl border px-3 py-2 text-sm font-bold">
              <Upload className="mr-1 inline w-4 h-4" />Choose CSV
              <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && readBankCsv(e.target.files[0])} className="hidden" />
            </label>
          </div>
          {bankRows.length > 0 && (
            <div className="mt-3 overflow-auto">
              <table className="w-full text-xs">
                <tbody>
                  {bankRows.map((row, i) => (
                    <tr key={i}>{row.map((cell, j) => <td key={j} className="border-b p-2">{cell}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </PageWrapper>
  );
}
