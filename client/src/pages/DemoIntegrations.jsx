import { useState } from 'react';
import { BadgeCheck, Building2, Cloud, Landmark, MessageCircle, ReceiptText, Smartphone } from 'lucide-react';
import PageWrapper from '../components/layout/PageWrapper';
import { api } from '../services/api';

const samples = { invoice: 'INV-DEMO-001', amount: 1250, phone: '919876543210', message: 'Namaste, your payment reminder from SmartDukaan.' };

export default function DemoIntegrations() {
  const [result, setResult] = useState(null); const [loading, setLoading] = useState('');
  const run = async (name, action) => { setLoading(name); try { setResult(await action()); } catch (error) { setResult({ error: error.message }); } finally { setLoading(''); } };
  const cards = [
    { key: 'gst', icon: ReceiptText, title: 'GST e-Invoice & e-Way Bill', desc: 'Creates demo IRN, e-way bill number, and CGST/SGST calculation.', action: () => api.demoGstDocument(samples.invoice, samples.amount) },
    { key: 'message', icon: MessageCircle, title: 'WhatsApp / SMS Delivery', desc: 'Simulates queuing a reminder; no message is sent.', action: () => api.demoMessage('WhatsApp', samples.phone, samples.message) },
    { key: 'payment', icon: Smartphone, title: 'Payment Gateway Confirmation', desc: 'Simulates verified payment with a gateway reference.', action: () => api.demoPaymentConfirmation(samples.invoice, samples.amount) },
    { key: 'cloud', icon: Cloud, title: 'Cloud Backup & Multi-device Sync', desc: 'Simulates sync between shop counter and owner mobile.', action: () => api.demoCloudSync() },
    { key: 'bank', icon: Landmark, title: 'Bank API Reconciliation', desc: 'Simulates bank sync and matched/unmatched transactions.', action: () => api.demoBankSync() },
  ];
  return <PageWrapper title="Demo Integrations" titleHi="डेमो इंटीग्रेशन"><div className="mx-auto max-w-5xl space-y-5"><div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><b>College Demo Mode:</b> These buttons demonstrate complete external-service flows but never send messages, collect money, upload data, connect a bank, or submit to GSTN.</div><div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{cards.map(({ key, icon: Icon, title, desc, action }) => <section key={key} className="glass-card p-5"><Icon className="h-6 w-6 text-primary-600"/><h2 className="mt-3 font-extrabold text-gray-900">{title}</h2><p className="mt-2 min-h-10 text-xs text-gray-500">{desc}</p><button onClick={() => run(key, action)} disabled={Boolean(loading)} className="mt-4 w-full rounded-xl bg-primary-600 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-60">{loading === key ? 'Running demo…' : 'Run demo'}</button></section>)}</div>{result && <section className="glass-card p-5"><div className="flex items-center gap-2"><BadgeCheck className="h-5 w-5 text-primary-600"/><h2 className="font-bold">Demo result</h2></div><pre className="mt-3 overflow-auto rounded-xl bg-gray-950 p-4 text-xs text-green-300">{JSON.stringify(result, null, 2)}</pre></section>}<section className="glass-card p-5 text-sm text-gray-600"><Building2 className="mr-2 inline h-4 w-4 text-primary-600"/>GST reporting demo uses 18% illustrative GST split. Actual filing and document submission require a GSTIN, proper invoice data, and an approved integration.</section></div></PageWrapper>;
}
