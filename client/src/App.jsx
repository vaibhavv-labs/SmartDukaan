import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useApp } from './context/AppContext';
import AppLayout from './components/layout/AppLayout';
import Auth from './pages/Auth';

const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Sales = lazy(() => import('./pages/Sales'));
const KhataBook = lazy(() => import('./pages/KhataBook'));
const Insights = lazy(() => import('./pages/Insights'));
const ManualBill = lazy(() => import('./pages/ManualBill'));
const VoiceBilling = lazy(() => import('./pages/VoiceBilling'));
const KhataScan = lazy(() => import('./pages/KhataScan'));
const BillScan = lazy(() => import('./pages/BillScan'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const NotFound = lazy(() => import('./pages/NotFound'));
const Operations = lazy(() => import('./pages/Operations'));
const DemoIntegrations = lazy(() => import('./pages/DemoIntegrations'));

function PageLoader() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-sm text-gray-500">
      Loading workspace...
    </div>
  );
}

// Strict login-first authentication is enabled by default so shop owners and
// platform admins always sign in or register before accessing store workspaces.
const developmentAuthBypass = import.meta.env.DEV
  && import.meta.env.VITE_DEMO_BYPASS === 'true';

function OwnerGuard() {
  const { state } = useApp();
  if (state.currentUser?.role === 'admin') {
    return <Navigate to="/admin" replace />;
  }
  const hasLoggedOut = typeof window !== 'undefined' && window.localStorage.getItem('kiranamind_logged_out') === '1';
  if (developmentAuthBypass && !hasLoggedOut) {
    return <AppLayout key={state.currentUser?.id || 'demo'} />;
  }
  if (!state.authToken || !state.currentUser) {
    return <Navigate to="/login" replace />;
  }
  return <AppLayout key={state.currentUser.id} />;
}

function AdminGuard() {
  const { state } = useApp();
  if (!state.authToken || !state.currentUser) {
    return <Navigate to="/login" replace />;
  }
  if (state.currentUser.role !== 'admin') {
    return <Navigate to="/" replace />;
  }
  return <AdminDashboard key={state.currentUser.id} />;
}

function AuthRoute({ initialTab }) {
  const { state } = useApp();
  if (state.authToken && state.currentUser) {
    return <Navigate to={state.currentUser.role === 'admin' ? '/admin' : '/'} replace />;
  }
  return <Auth key={initialTab} initialTab={initialTab} />;
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/register" element={<AuthRoute initialTab="register" />} />
        <Route path="/login" element={<AuthRoute initialTab="owner-login" />} />
        <Route path="/auth" element={<AuthRoute initialTab="owner-login" />} />
        <Route path="/admin" element={<AdminGuard />} />

        <Route element={<OwnerGuard />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/sales" element={<Sales />} />
          <Route path="/khata" element={<KhataBook />} />
          <Route path="/insights" element={<Insights />} />
          <Route path="/manual-bill" element={<ManualBill />} />
          <Route path="/voice-billing" element={<VoiceBilling />} />
          <Route path="/khata-scan" element={<KhataScan />} />
          <Route path="/bill-scan" element={<BillScan />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/operations" element={<Operations />} />
          <Route path="/demo-integrations" element={<DemoIntegrations />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
