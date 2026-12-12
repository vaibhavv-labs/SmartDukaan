/**
 * KiranaMind AI - Unified Backend API Client
 * Connects frontend to the FastAPI + SQLite backend with seamless error handling.
 */

// In local development Vite proxies /api to FastAPI.  In production, set
// VITE_API_URL to the public backend URL, for example
// https://smartdukaan-api.onrender.com/api/v1.
const API_BASE_URL = (import.meta.env.VITE_API_URL || '/api/v1').trim().replace(/\/+$/, '');
const AUTH_EXPIRED_EVENT = 'kiranamind:auth-expired';

function clearExpiredSession() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem('kiranamind_token');
    window.localStorage.removeItem('kiranamind_user');
    window.localStorage.removeItem('kiranamind_logged_out');
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  } catch {
    // The original API error is still returned if browser storage is unavailable.
  }
}

async function request(endpoint, options = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const token = typeof window !== 'undefined' ? window.localStorage.getItem('kiranamind_token') : null;

  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const config = {
    ...options,
    headers,
  };

  if (config.body != null && typeof config.body === 'object' && !isFormData) {
    config.body = JSON.stringify(config.body);
  }

  try {
    const res = await fetch(url, config);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = Array.isArray(errData.detail)
        ? errData.detail.map((d) => d.msg).join(', ')
        : errData.detail || `HTTP Error ${res.status}`;
      const error = new Error(msg);
      error.status = res.status;
      // A stale token must not leave the user on a protected screen where an
      // image scan appears to fail for an AI reason. The app context receives
      // this event and sends the user back through normal sign-in.
      if (res.status === 401 && !endpoint.startsWith('/auth/login') && !endpoint.startsWith('/auth/register')) {
        clearExpiredSession();
        error.isAuthExpired = true;
      }
      throw error;
    }
    if (res.status === 204) return null;
    return await res.json();
  } catch (error) {
    console.warn(`[API] Failed request to ${endpoint}:`, error.message);
    throw error;
  }
}

function buildUploadBody(fileOrFormData) {
  if (!fileOrFormData) return undefined;
  if (typeof FormData !== 'undefined' && fileOrFormData instanceof FormData) {
    return fileOrFormData;
  }
  if (typeof File !== 'undefined' && fileOrFormData instanceof File) {
    const fd = new FormData();
    fd.append('file', fileOrFormData);
    return fd;
  }
  return undefined;
}

export const api = {
  // 0. Auth & Profile
  login: async (username, password, role = undefined) => {
    const res = await request('/auth/login', { method: 'POST', body: role ? { username, password, role } : { username, password } });
    if (res?.access_token) {
      window.localStorage.setItem('kiranamind_token', res.access_token);
      if (res.user) window.localStorage.setItem('kiranamind_user', JSON.stringify(res.user));
    }
    return res;
  },
  register: async (data) => {
    const res = await request('/auth/register', { method: 'POST', body: data });
    if (res?.access_token) {
      window.localStorage.setItem('kiranamind_token', res.access_token);
      if (res.user) window.localStorage.setItem('kiranamind_user', JSON.stringify(res.user));
    }
    return res;
  },
  getOtpStatus: () => request('/auth/otp/status'),
  requestMobileOtp: (phone, role = 'owner') =>
    request('/auth/otp/request', { method: 'POST', body: { phone, role } }),
  verifyMobileOtp: async (phone, otp, role = 'owner') => {
    const res = await request('/auth/otp/verify', { method: 'POST', body: { phone, otp, role } });
    if (res?.access_token) {
      window.localStorage.setItem('kiranamind_token', res.access_token);
      if (res.user) window.localStorage.setItem('kiranamind_user', JSON.stringify(res.user));
    }
    return res;
  },
  loginWithFirebasePhone: async (idToken, role = 'owner') => {
    const res = await request('/auth/firebase/phone', {
      method: 'POST',
      body: { id_token: idToken, role },
    });
    if (res?.access_token) {
      window.localStorage.setItem('kiranamind_token', res.access_token);
      if (res.user) window.localStorage.setItem('kiranamind_user', JSON.stringify(res.user));
    }
    return res;
  },
  getMe: () => request('/auth/me'),
  forgotPassword: (data) => request('/auth/forgot-password', { method: 'POST', body: data }),
  resetPassword: (currentPassword, newPassword) =>
    request('/auth/reset-password', {
      method: 'POST',
      body: { current_password: currentPassword, new_password: newPassword },
    }),
  getAccountSummary: () => request('/auth/account-summary'),
  deleteAccount: () => request('/auth/account', { method: 'DELETE' }),
  updateProfile: (data) =>
    request('/auth/profile', { method: 'PUT', body: data }),
  getAdminShopOwners: () => request('/admin/shop-owners'),
  adminResetOwnerPassword: (ownerId, newPassword) =>
    request(`/admin/shop-owners/${ownerId}/reset-password`, { method: 'POST', body: { new_password: newPassword } }),
  adminRemoveShopOwner: (ownerId) => request(`/admin/shop-owners/${ownerId}`, { method: 'DELETE' }),

  // 1. Health & Dashboard
  getHealth: () => request('/health'),
  getDashboardStats: () => request('/dashboard/stats'),
  getSalesForecast: (days = 7) => request(`/dashboard/sales-forecast?days=${days}`),

  // 2. Inventory
  getProducts: (params = {}) => {
    const q = new URLSearchParams();
    if (params.search) q.append('search', params.search);
    if (params.category && params.category !== 'All') q.append('category', params.category);
    if (params.stock_status && params.stock_status !== 'all') q.append('stock_status', params.stock_status);
    if (params.sort_by) q.append('sort_by', params.sort_by);
    if (params.sort_dir) q.append('sort_dir', params.sort_dir);
    if (params.limit) q.append('limit', params.limit);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return request(`/inventory/${qs}`);
  },
  getInventoryStats: () => request('/inventory/summary/stats'),
  getProduct: (id) => request(`/inventory/${id}`),
  createProduct: (data) => request('/inventory/', { method: 'POST', body: data }),
  updateProduct: (id, data) => request(`/inventory/${id}`, { method: 'PUT', body: data }),
  deleteProduct: (id) => request(`/inventory/${id}`, { method: 'DELETE' }),

  // 3. Sales & Billing
  getSales: (params = {}) => {
    const q = new URLSearchParams();
    if (params.payment_mode && params.payment_mode !== 'all') {
      q.append('payment_mode', params.payment_mode);
    }
    if (params.limit) q.append('limit', params.limit);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return request(`/sales/${qs}`);
  },
  createSale: (saleData) => request('/sales/', { method: 'POST', body: saleData }),
  getSale: (id) => request(`/sales/${id}`),
  returnSale: (id) => request(`/sales/${id}/return`, { method: 'POST' }),

  // 3b. Supplier purchases / stock inward
  getSuppliers: () => request('/purchases/suppliers'),
  createSupplier: (data) => request('/purchases/suppliers', { method: 'POST', body: data }),
  paySupplierDue: (supplierId, data) => request(`/purchases/suppliers/${supplierId}/pay`, { method: 'POST', body: data }),
  getPurchases: () => request('/purchases/'),
  createPurchase: (data) => request('/purchases/', { method: 'POST', body: data }),
  getExpenses: () => request('/expenses/'),
  createExpense: (data) => request('/expenses/', { method: 'POST', body: data }),
  getProfitLoss: () => request('/expenses/report/profit-loss'),
  exportBackup: () => request('/backup/export'),
  importBackup: (data) => request('/backup/import', { method: 'POST', body: data }),
  demoGstDocument: (invoice_no, amount) => request('/demo/gst-document', { method: 'POST', body: { invoice_no, amount } }),
  demoMessage: (channel, recipient, message) => request('/demo/message', { method: 'POST', body: { channel, recipient, message } }),
  demoPaymentConfirmation: (invoice_no, amount) => request('/demo/payment-confirmation', { method: 'POST', body: { invoice_no, amount } }),
  demoBankSync: () => request('/demo/bank-sync', { method: 'POST' }),
  demoCloudSync: () => request('/demo/cloud-sync', { method: 'POST' }),

  // 4. Khata Book & Udhaar
  getKhataSummary: () => request('/khata/summary'),
  getCustomers: (params = {}) => {
    const q = new URLSearchParams();
    if (params.search) q.append('search', params.search);
    if (params.tier && params.tier !== 'All') q.append('tier', params.tier);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return request(`/khata/customers${qs}`);
  },
  getCustomer: (id) => request(`/khata/customers/${id}`),
  createCustomer: (data) => request('/khata/customers', { method: 'POST', body: data }),
  updateCustomer: (id, data) => request(`/khata/customers/${id}`, { method: 'PUT', body: data }),
  addKhataTransaction: (customerId, txData) =>
    request(`/khata/customers/${customerId}/transaction`, { method: 'POST', body: txData }),
  getKhataReminder: (customerId) =>
    request(`/khata/customers/${customerId}/reminder`, { method: 'POST' }),

  // 5. Proactive Insights
  getInsights: (params = {}) => {
    const q = new URLSearchParams();
    if (params.insight_type) q.append('insight_type', params.insight_type);
    if (params.severity) q.append('severity', params.severity);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return request(`/insights/${qs}`);
  },
  recalculateInsights: () => request('/insights/recalculate', { method: 'POST' }),
  takeInsightAction: (id) => request(`/insights/${id}/action`, { method: 'POST' }),
  dismissInsight: (id) => request(`/insights/${id}`, { method: 'DELETE' }),

  // 6. AI Multi-Modal
  getAiStatus: () => request('/ai/status'),
  parseVoiceBilling: (audioText, language = 'hinglish') =>
    request('/ai/voice-billing', { method: 'POST', body: { audio_text: audioText, language } }),
  parseVoiceAudio: (fileOrFormData) =>
    request('/ai/voice-billing/audio', { method: 'POST', body: buildUploadBody(fileOrFormData) }),
  scanWholesalerBill: (fileOrFormData) =>
    request('/ai/scan-bill', { method: 'POST', body: buildUploadBody(fileOrFormData) }),
  applyScannedBill: (items) =>
    request('/ai/scan-bill/apply', { method: 'POST', body: { items } }),
  scanKhataSheet: (fileOrFormData) =>
    request('/ai/scan-khata', { method: 'POST', body: buildUploadBody(fileOrFormData) }),
  applyScannedKhata: (entries) =>
    request('/ai/scan-khata/apply', { method: 'POST', body: { entries } }),
  askCopilot: (message, conversationHistory = []) =>
    request('/ai/chat', { method: 'POST', body: { message, conversation_history: conversationHistory } }),
};
