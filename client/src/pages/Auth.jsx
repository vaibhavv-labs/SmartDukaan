import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Store, ShieldCheck, UserPlus, LogIn, User, Lock, Mail, Phone, MapPin, CreditCard, FileText, AlertCircle, Check, KeyRound, ArrowLeft,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';

const TABS = [
  { key: 'owner-login', label: 'Shop Owner Login', icon: LogIn },
  { key: 'register', label: 'Shop Owner Register', icon: UserPlus },
  { key: 'admin-login', label: 'Admin Login', icon: ShieldCheck },
];

export default function Auth({ initialTab = 'register' }) {
  const { dispatch } = useApp();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState(initialTab);
  const [forgotMode, setForgotMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [forgotForm, setForgotForm] = useState({
    username: '',
    email: '',
    new_password: '',
    confirm_password: '',
  });
  const [registerForm, setRegisterForm] = useState({
    full_name: '',
    store_name: '',
    username: '',
    email: '',
    password: '',
    phone: '',
    gstin: '',
    upi_id: '',
    address: '',
  });

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setForgotMode(false);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    if (!forgotForm.username.trim() || !forgotForm.email.trim()) {
      setErrorMsg('Please enter your username and registered email.');
      return;
    }
    if (forgotForm.new_password.length < 4) {
      setErrorMsg('New password must be at least 4 characters.');
      return;
    }
    if (forgotForm.new_password !== forgotForm.confirm_password) {
      setErrorMsg('New passwords do not match.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const role = activeTab === 'admin-login' ? 'admin' : 'owner';
      const res = await api.forgotPassword({
        username: forgotForm.username.trim(),
        email: forgotForm.email.trim(),
        new_password: forgotForm.new_password,
        role,
      });
      setLoginForm((f) => ({ ...f, username: forgotForm.username.trim(), password: '' }));
      setForgotForm({ username: '', email: '', new_password: '', confirm_password: '' });
      setForgotMode(false);
      setSuccessMsg(res.message || 'Password reset successfully. Please log in.');
    } catch (err) {
      setErrorMsg(err.message || 'Could not reset password.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e, role) => {
    e.preventDefault();
    if (!loginForm.username.trim() || !loginForm.password) {
      setErrorMsg('Please enter both username/ID and password.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.login(loginForm.username.trim(), loginForm.password, role);
      dispatch({ type: 'LOGIN_SUCCESS', payload: res });
      navigate(res.user?.role === 'admin' ? '/admin' : '/', { replace: true });
    } catch (err) {
      setErrorMsg(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    if (!registerForm.username.trim() || !registerForm.email.trim() || registerForm.password.length < 4) {
      setErrorMsg('Username, valid email, and password (min 4 chars) are required.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.register({
        username: registerForm.username.trim(),
        email: registerForm.email.trim(),
        password: registerForm.password,
        full_name: registerForm.full_name.trim() || 'Shop Owner',
        store_name: registerForm.store_name.trim() || 'My Kirana Store',
        phone: registerForm.phone.trim() || '9876543210',
        gstin: registerForm.gstin.trim().toUpperCase(),
        upi_id: registerForm.upi_id.trim(),
        address: registerForm.address.trim(),
      });
      dispatch({ type: 'LOGIN_SUCCESS', payload: res });
      navigate('/', { replace: true });
    } catch (err) {
      setErrorMsg(err.message || 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const fillDemoCredentials = (tab, username, password) => {
    setActiveTab(tab);
    setForgotMode(false);
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoginForm({ username, password });
  };

  return (
    <div className="min-h-screen bg-[#f5f3ee] flex items-center justify-center p-4 lg:p-8">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-5 gap-6 items-stretch">
        {/* Brand & Info Column */}
        <div className="lg:col-span-2 rounded-3xl gradient-hero text-white p-7 flex flex-col justify-between shadow-xl">
          <div>
            <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur flex items-center justify-center mb-5">
              <Store className="w-6 h-6 text-white" />
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight">SmartDukaan</h1>
            <p className="text-xs text-white/80 mt-1">KiranaMind AI · Store & Admin Portal</p>
            <p className="text-sm text-white/90 mt-5 leading-relaxed">
              Manage billing, stock, customer khata, and proactive insights for your Kirana store—or sign in as Admin to monitor all registered shop owners.
            </p>
          </div>

          <div className="mt-8 space-y-2.5 bg-white/10 rounded-2xl p-4 border border-white/15 text-xs">
            <p className="font-bold uppercase tracking-wider text-white/80 text-[10px]">Quick Demo Accounts</p>
            <button
              type="button"
              onClick={() => fillDemoCredentials('owner-login', 'rajesh', 'owner123')}
              className="w-full text-left px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
            >
              <span className="font-semibold block">Shop Owner: rajesh / owner123</span>
              <span className="text-white/75 text-[11px]">Sharma General Store</span>
            </button>
            <button
              type="button"
              onClick={() => fillDemoCredentials('admin-login', 'admin', 'admin123')}
              className="w-full text-left px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
            >
              <span className="font-semibold block">Admin: admin / admin123</span>
              <span className="text-white/75 text-[11px]">View all shop owners, sales & debt</span>
            </button>
          </div>
        </div>

        {/* Forms Column */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="lg:col-span-3 glass-card p-6 lg:p-7"
        >
          {/* 3-Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 bg-[#f3efe6] p-1 rounded-2xl mb-6">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleTabChange(tab.key)}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#fffdfa] text-primary-700 shadow-sm'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {errorMsg && (
            <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 text-xs flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Shop Owner Login OR Admin Login */}
          {(activeTab === 'owner-login' || activeTab === 'admin-login') && !forgotMode && (
            <form
              onSubmit={(e) => handleLoginSubmit(e, activeTab === 'admin-login' ? 'admin' : 'owner')}
              className="space-y-4"
            >
              <div>
                <h2 className="text-lg font-extrabold text-gray-800">
                  {activeTab === 'admin-login' ? 'Admin Portal Login' : 'Shop Owner Login'}
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  {activeTab === 'admin-login'
                    ? 'Enter your Admin ID and password to inspect all registered shop owners, sales, and debt.'
                    : 'Sign in with your shop owner username and password.'}
                </p>
              </div>

              <div>
                <label htmlFor="login-username" className="block text-xs font-medium text-gray-600 mb-1">
                  {activeTab === 'admin-login' ? 'Admin ID / Username' : 'Username'}
                </label>
                <div className="flex items-center gap-2 app-input px-3 py-2.5">
                  <User className="w-4 h-4 text-gray-400 shrink-0" />
                  <input
                    id="login-username"
                    type="text"
                    required
                    value={loginForm.username}
                    onChange={(e) => setLoginForm((f) => ({ ...f, username: e.target.value }))}
                    placeholder={activeTab === 'admin-login' ? 'e.g. admin' : 'e.g. rajesh'}
                    className="bg-transparent text-sm outline-none w-full text-gray-800"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="login-password" className="block text-xs font-medium text-gray-600">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotMode(true);
                      setErrorMsg(null);
                      setSuccessMsg(null);
                      setForgotForm((f) => ({ ...f, username: loginForm.username }));
                    }}
                    className="text-xs font-semibold text-primary-700 hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="flex items-center gap-2 app-input px-3 py-2.5">
                  <Lock className="w-4 h-4 text-gray-400 shrink-0" />
                  <input
                    id="login-password"
                    type="password"
                    required
                    value={loginForm.password}
                    onChange={(e) => setLoginForm((f) => ({ ...f, password: e.target.value }))}
                    placeholder="Enter password"
                    className="bg-transparent text-sm outline-none w-full text-gray-800"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full primary-action py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {activeTab === 'admin-login' ? <ShieldCheck className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
                {loading
                  ? 'Signing in...'
                  : activeTab === 'admin-login'
                    ? 'Login as Admin'
                    : 'Login to Store'}
              </button>
            </form>
          )}

          {/* Forgot Password Form */}
          {(activeTab === 'owner-login' || activeTab === 'admin-login') && forgotMode && (
            <form onSubmit={handleForgotSubmit} className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-gray-800">
                    {activeTab === 'admin-login' ? 'Reset Admin Password' : 'Forgot Password'}
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Verify your username and registered email to set a new password.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setForgotMode(false);
                    setErrorMsg(null);
                  }}
                  className="text-xs font-semibold text-gray-600 hover:text-gray-900 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back
                </button>
              </div>

              <div>
                <label htmlFor="forgot-username" className="block text-xs font-medium text-gray-600 mb-1">Username *</label>
                <div className="flex items-center gap-2 app-input px-3 py-2.5">
                  <User className="w-4 h-4 text-gray-400 shrink-0" />
                  <input
                    id="forgot-username"
                    type="text"
                    required
                    value={forgotForm.username}
                    onChange={(e) => setForgotForm((f) => ({ ...f, username: e.target.value }))}
                    placeholder={activeTab === 'admin-login' ? 'e.g. admin' : 'e.g. rajesh'}
                    className="bg-transparent text-sm outline-none w-full text-gray-800"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="forgot-email" className="block text-xs font-medium text-gray-600 mb-1">Registered Email *</label>
                <div className="flex items-center gap-2 app-input px-3 py-2.5">
                  <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={forgotForm.email}
                    onChange={(e) => setForgotForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="Enter your registered email"
                    className="bg-transparent text-sm outline-none w-full text-gray-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="forgot-new-pass" className="block text-xs font-medium text-gray-600 mb-1">New Password *</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2.5">
                    <KeyRound className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="forgot-new-pass"
                      type="password"
                      required
                      minLength={4}
                      value={forgotForm.new_password}
                      onChange={(e) => setForgotForm((f) => ({ ...f, new_password: e.target.value }))}
                      placeholder="Min 4 characters"
                      className="bg-transparent text-sm outline-none w-full text-gray-800"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="forgot-confirm-pass" className="block text-xs font-medium text-gray-600 mb-1">Confirm Password *</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2.5">
                    <Lock className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="forgot-confirm-pass"
                      type="password"
                      required
                      minLength={4}
                      value={forgotForm.confirm_password}
                      onChange={(e) => setForgotForm((f) => ({ ...f, confirm_password: e.target.value }))}
                      placeholder="Re-enter password"
                      className="bg-transparent text-sm outline-none w-full text-gray-800"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full primary-action py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <KeyRound className="w-4 h-4" />
                {loading ? 'Resetting Password...' : 'Reset Password'}
              </button>
            </form>
          )}

          {/* Shop Owner Registration */}
          {activeTab === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
              <div>
                <h2 className="text-lg font-extrabold text-gray-800">Shop Owner Registration</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Register a new Kirana store account with shop and GSTIN details.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-fullname" className="block text-xs font-medium text-gray-600 mb-1">Owner Name *</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2">
                    <User className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="reg-fullname"
                      type="text"
                      required
                      value={registerForm.full_name}
                      onChange={(e) => setRegisterForm((f) => ({ ...f, full_name: e.target.value }))}
                      placeholder="e.g. Mahesh Verma"
                      className="bg-transparent text-sm outline-none w-full text-gray-800"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-storename" className="block text-xs font-medium text-gray-600 mb-1">Shop Name *</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2">
                    <Store className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="reg-storename"
                      type="text"
                      required
                      value={registerForm.store_name}
                      onChange={(e) => setRegisterForm((f) => ({ ...f, store_name: e.target.value }))}
                      placeholder="e.g. Verma Kirana Mart"
                      className="bg-transparent text-sm outline-none w-full text-gray-800"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-username" className="block text-xs font-medium text-gray-600 mb-1">Username *</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2">
                    <User className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="reg-username"
                      type="text"
                      required
                      minLength={2}
                      value={registerForm.username}
                      onChange={(e) => setRegisterForm((f) => ({ ...f, username: e.target.value }))}
                      placeholder="e.g. mahesh123"
                      className="bg-transparent text-sm outline-none w-full text-gray-800"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-email" className="block text-xs font-medium text-gray-600 mb-1">Email *</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2">
                    <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={registerForm.email}
                      onChange={(e) => setRegisterForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="mahesh@store.in"
                      className="bg-transparent text-sm outline-none w-full text-gray-800"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-password" className="block text-xs font-medium text-gray-600 mb-1">Password *</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2">
                    <Lock className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="reg-password"
                      type="password"
                      required
                      minLength={4}
                      value={registerForm.password}
                      onChange={(e) => setRegisterForm((f) => ({ ...f, password: e.target.value }))}
                      placeholder="Min 4 characters"
                      className="bg-transparent text-sm outline-none w-full text-gray-800"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-medium text-gray-600 mb-1">Phone Number *</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2">
                    <Phone className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="reg-phone"
                      type="tel"
                      required
                      value={registerForm.phone}
                      onChange={(e) => setRegisterForm((f) => ({ ...f, phone: e.target.value }))}
                      placeholder="9876543210"
                      className="bg-transparent text-sm outline-none w-full text-gray-800"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-gstin" className="block text-xs font-medium text-gray-600 mb-1">GSTIN Number</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2">
                    <FileText className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="reg-gstin"
                      type="text"
                      value={registerForm.gstin}
                      onChange={(e) => setRegisterForm((f) => ({ ...f, gstin: e.target.value }))}
                      placeholder="e.g. 07AABCS1429B1Z5"
                      className="bg-transparent text-sm outline-none w-full text-gray-800 uppercase"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-upi" className="block text-xs font-medium text-gray-600 mb-1">UPI ID</label>
                  <div className="flex items-center gap-2 app-input px-3 py-2">
                    <CreditCard className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      id="reg-upi"
                      type="text"
                      value={registerForm.upi_id}
                      onChange={(e) => setRegisterForm((f) => ({ ...f, upi_id: e.target.value }))}
                      placeholder="shop@upi"
                      className="bg-transparent text-sm outline-none w-full text-gray-800"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="reg-address" className="block text-xs font-medium text-gray-600 mb-1">Shop Address</label>
                <div className="flex items-center gap-2 app-input px-3 py-2">
                  <MapPin className="w-4 h-4 text-gray-400 shrink-0" />
                  <input
                    id="reg-address"
                    type="text"
                    value={registerForm.address}
                    onChange={(e) => setRegisterForm((f) => ({ ...f, address: e.target.value }))}
                    placeholder="Shop #, Market Road, City"
                    className="bg-transparent text-sm outline-none w-full text-gray-800"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full primary-action py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                {loading ? 'Creating Store Account...' : 'Register Shop Owner'}
              </button>
            </form>
          )}
        </motion.div>
      </div>
    </div>
  );
}
