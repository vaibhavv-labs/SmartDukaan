/* ===== APP CONSTANTS ===== */

export const APP_NAME = 'KiranaMind AI';
export const APP_TAGLINE = 'Smart Dukan, Smart Decisions';
export const APP_TAGLINE_HI = 'स्मार्ट दुकान, स्मार्ट फैसले';
export const APP_TAGLINE_MR = 'स्मार्ट दुकान, स्पष्ट निर्णय';

/* Navigation items */
export const NAV_ITEMS = [
  { key: 'dashboard', label: 'Overview', labelHi: 'डैशबोर्ड', labelMr: 'आढावा', path: '/', icon: 'LayoutDashboard' },
  { key: 'inventory', label: 'Stock', labelHi: 'इन्वेंटरी', labelMr: 'साठा', path: '/inventory', icon: 'Package' },
  { key: 'sales', label: 'Sales', labelHi: 'बिक्री', labelMr: 'विक्री', path: '/sales', icon: 'ShoppingCart' },
  { key: 'khata', label: 'Khata', labelHi: 'खाता बुक', labelMr: 'खातेवही', path: '/khata', icon: 'BookOpen' },
  { key: 'insights', label: 'Insights', labelHi: 'सुझाव', labelMr: 'सूचना', path: '/insights', icon: 'Brain' },
  { key: 'divider1', type: 'divider', label: 'Tools', labelHi: 'टूल्स', labelMr: 'साधने' },
  { key: 'manual-bill', label: 'Manual bill', labelHi: 'मैनुअल बिल', labelMr: 'मॅन्युअल बिल', path: '/manual-bill', icon: 'ReceiptText' },
  { key: 'voice', label: 'Voice bill', labelHi: 'आवाज़ बिल', labelMr: 'आवाज बिल', path: '/voice-billing', icon: 'Mic' },
  { key: 'khata-scan', label: 'Scan khata', labelHi: 'खाता स्कैन', labelMr: 'खातेवही स्कॅन', path: '/khata-scan', icon: 'ScanLine' },
  { key: 'bill-scan', label: 'Scan bill', labelHi: 'बिल स्कैन', labelMr: 'बिल स्कॅन', path: '/bill-scan', icon: 'Receipt' },
  { key: 'operations', label: 'Operations', labelHi: 'संचालन', labelMr: 'कामकाज', path: '/operations', icon: 'WalletCards' },
  { key: 'demo', label: 'Demo integrations', labelHi: 'डेमो इंटीग्रेशन', labelMr: 'डेमो इंटिग्रेशन', path: '/demo-integrations', icon: 'BadgeCheck' },
  { key: 'divider2', type: 'divider', label: 'Account', labelHi: 'सेटिंग्स', labelMr: 'सेटिंग्ज' },
  { key: 'settings', label: 'Settings', labelHi: 'सेटिंग्स', labelMr: 'सेटिंग्ज', path: '/settings', icon: 'Settings' },
];

/* Product categories */
export const CATEGORIES = [
  'All', 'Biscuits', 'Snacks', 'Dairy', 'Grocery', 'Beverages',
  'Detergent', 'Cleaning', 'Personal Care', 'Bakery', 'Instant Food',
  'Stationery', 'Confectionery', 'Grains & Flours', 'Spices & Seasoning',
  'Oils & Ghee', 'Packaged Food',
];

/* Stock statuses */
export const STOCK_STATUS = {
  OUT: { label: 'Out of Stock', labelHi: 'स्टॉक खत्म', color: 'danger', min: 0, max: 0 },
  LOW: { label: 'Low Stock', labelHi: 'कम स्टॉक', color: 'warning' },
  OK: { label: 'In Stock', labelHi: 'स्टॉक में', color: 'success' },
  EXCESS: { label: 'Excess Stock', labelHi: 'ज़्यादा स्टॉक', color: 'info' },
};

/* Payment modes */
export const PAYMENT_MODES = [
  { value: 'cash', label: 'Cash', labelHi: 'नकद', icon: 'Banknote' },
  { value: 'udhaar', label: 'Udhaar (Credit)', labelHi: 'उधार', icon: 'CreditCard' },
  { value: 'upi', label: 'UPI', labelHi: 'UPI', icon: 'Smartphone' },
];

/* Risk levels (supports both frontend and backend trust_tier labels) */
export const RISK_LEVELS = {
  low: { label: 'Low Risk', labelHi: 'कम जोखिम', color: 'success', bgClass: 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300' },
  moderate: { label: 'Moderate', labelHi: 'मध्यम जोखिम', color: 'warning', bgClass: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' },
  high: { label: 'High Risk', labelHi: 'ज़्यादा जोखिम', color: 'danger', bgClass: 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300' },
  Platinum: { label: 'Platinum', labelHi: 'प्लैटिनम', color: 'success', bgClass: 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300' },
  Good: { label: 'Good', labelHi: 'अच्छा', color: 'success', bgClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' },
  Moderate: { label: 'Moderate', labelHi: 'मध्यम जोखिम', color: 'warning', bgClass: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' },
  'High Risk': { label: 'High Risk', labelHi: 'ज़्यादा जोखिम', color: 'danger', bgClass: 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300' },
};

/* Insight types (supports both frontend mock keys and backend snake_case keys) */
const EXPIRY_META = { label: 'Expiry Alert', icon: 'Clock', color: '#dc2626', bgColor: 'rgba(220, 38, 38, 0.08)' };
const DEAD_STOCK_META = { label: 'Dead Stock', icon: 'PackageX', color: '#b45309', bgColor: 'rgba(180, 83, 9, 0.08)' };
const CASHFLOW_META = { label: 'Cash Flow', icon: 'TrendingDown', color: '#dc2626', bgColor: 'rgba(220, 38, 38, 0.08)' };
const REORDER_META = { label: 'Reorder', icon: 'RefreshCw', color: '#3b82f6', bgColor: 'rgba(59, 130, 246, 0.08)' };
const UDHAAR_META = { label: 'Udhaar Risk', icon: 'AlertTriangle', color: '#dc2626', bgColor: 'rgba(220, 38, 38, 0.08)' };

export const INSIGHT_TYPES = {
  expiry: EXPIRY_META,
  expiry_risk: EXPIRY_META,
  'dead-stock': DEAD_STOCK_META,
  dead_stock: DEAD_STOCK_META,
  cashflow: CASHFLOW_META,
  cashflow_forecast: CASHFLOW_META,
  reorder: REORDER_META,
  smart_reorder: REORDER_META,
  'udhaar-risk': UDHAAR_META,
  udhaar_risk: UDHAAR_META,
};

/* Severity colors (supports both frontend high/medium/low and backend critical/warning/info/success) */
const HIGH_SEV = { color: '#dc2626', bg: 'bg-red-50 dark:bg-red-950/30', border: 'border-red-200 dark:border-red-800', dot: 'bg-red-500', badge: 'badge-danger' };
const MED_SEV = { color: '#f59e0b', bg: 'bg-amber-50 dark:bg-amber-950/30', border: 'border-amber-200 dark:border-amber-800', dot: 'bg-amber-500', badge: 'badge-warning' };
const LOW_SEV = { color: '#3b82f6', bg: 'bg-blue-50 dark:bg-blue-950/30', border: 'border-blue-200 dark:border-blue-800', dot: 'bg-blue-500', badge: 'badge-info' };

export const SEVERITY = {
  high: HIGH_SEV,
  critical: HIGH_SEV,
  medium: MED_SEV,
  warning: MED_SEV,
  low: LOW_SEV,
  info: LOW_SEV,
  success: { color: '#16a34a', bg: 'bg-green-50 dark:bg-green-950/30', border: 'border-green-200 dark:border-green-800', dot: 'bg-green-500', badge: 'badge-success' },
};
