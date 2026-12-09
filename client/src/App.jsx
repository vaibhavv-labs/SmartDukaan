import { Routes, Route, Navigate } from 'react-router-dom';
import { useApp } from './context/AppContext';
import AppLayout from './components/layout/AppLayout';
import Auth from './pages/Auth';
import AdminDashboard from './pages/AdminDashboard';
import Dashboard from './pages/Dashboard';
import Inventory from './pages/Inventory';
import Sales from './pages/Sales';
import KhataBook from './pages/KhataBook';
import Insights from './pages/Insights';
import ManualBill from './pages/ManualBill';
import VoiceBilling from './pages/VoiceBilling';
import KhataScan from './pages/KhataScan';
import BillScan from './pages/BillScan';
import SettingsPage from './pages/Settings';
import NotFound from './pages/NotFound';

function OwnerGuard() {
  const { state } = useApp();
  if (!state.authToken || !state.currentUser) {
    return <Navigate to="/register" replace />;
  }
  if (state.currentUser.role === 'admin') {
    return <Navigate to="/admin" replace />;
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
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
