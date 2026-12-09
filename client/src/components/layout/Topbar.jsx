import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Menu, Bell, Search, User, X, ReceiptText } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import { pageTitle, t } from '../../utils/i18n';

export default function Topbar({ title, titleHi, titleMr }) {
  const { state, dispatch } = useApp();
  const { language, notifications } = state;
  const navigate = useNavigate();

  const [searchText, setSearchText] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [liveAlertCount, setLiveAlertCount] = useState(0);

  useEffect(() => {
    let active = true;
    api.getInsights()
      .then((list) => {
        if (active && Array.isArray(list)) {
          setLiveAlertCount(list.filter((i) => !i.action_taken).length);
        }
      })
      .catch(() => {
        // Keep 0 when backend unreachable
      });
    return () => { active = false; };
  }, [notifications.length]);

  const totalBadge = notifications.length + liveAlertCount;

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const q = searchText.trim();
    if (!q) return;
    navigate(`/inventory?search=${encodeURIComponent(q)}`);
  };

  return (
    <header className="sticky top-0 z-30 h-[72px] bg-[#fffdfa]/95 dark:bg-surface-dark/95 backdrop-blur-md border-b border-[#e8e3d9] dark:border-gray-800 flex items-center gap-4 px-4 lg:px-7">
      {/* Mobile menu toggle */}
      <button
        onClick={() => dispatch({ type: 'TOGGLE_SIDEBAR' })}
        className="lg:hidden p-2 rounded-lg hover:bg-[#f3f0e9] dark:hover:bg-gray-800 text-gray-500 cursor-pointer"
        aria-label="Open menu"
      >
        <Menu className="w-5 h-5" />
      </button>

      {/* Page title */}
      <div className="flex-1 min-w-0">
        <h1 className="text-[19px] font-extrabold tracking-[-0.03em] text-[#1e2926] truncate">
          {pageTitle(language, title, titleHi, titleMr)}
        </h1>
      </div>

      {/* Search bar (desktop) */}
      <form
        onSubmit={handleSearchSubmit}
        className="hidden md:flex items-center gap-2 app-input px-3 py-2.5 w-64 transition-colors"
      >
        <Search className="w-4 h-4 text-gray-400 shrink-0" />
        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder={t(language, 'searchProducts')}
          className="bg-transparent text-[13px] text-gray-700 dark:text-gray-200 placeholder:text-gray-400 outline-none w-full"
        />
        {searchText && (
          <button
            type="button"
            onClick={() => setSearchText('')}
            className="text-gray-400 hover:text-gray-600 cursor-pointer"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </form>

      <button
        onClick={() => navigate('/voice-billing')}
        className="hidden lg:flex items-center gap-2 primary-action px-3.5 py-2.5 rounded-xl text-[13px] font-bold cursor-pointer"
      >
        <ReceiptText className="w-4 h-4" />
        {t(language, 'newBill')}
      </button>

      {/* Notification bell */}
      <div className="relative">
        <button
          onClick={() => setNotifOpen((prev) => !prev)}
          className="relative p-2 rounded-xl hover:bg-[#f3f0e9] dark:hover:bg-gray-800 text-gray-500 transition-colors cursor-pointer"
          aria-label="Notifications"
        >
          <Bell className="w-5 h-5" />
          {totalBadge > 0 && (
            <span className="absolute -top-0.5 -right-0.5 w-4.5 h-4.5 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
              {totalBadge}
            </span>
          )}
        </button>

        {notifOpen && (
          <div className="absolute right-0 mt-3 w-80 bg-[#fffdfa] dark:bg-surface-dark border border-[#e8e3d9] dark:border-gray-800 rounded-2xl shadow-xl p-3 z-50">
            <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-[#e8e3d9] dark:border-gray-800">
              <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                {t(language, 'notifications')}
              </span>
              {notifications.length > 0 && (
                <button
                  onClick={() => dispatch({ type: 'CLEAR_NOTIFICATIONS' })}
                  className="text-[11px] text-primary-600 hover:underline cursor-pointer"
                >
                  {t(language, 'clear')}
                </button>
              )}
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
              {notifications.map((n, idx) => (
                <div key={idx} className="p-2.5 rounded-xl bg-[#f8f5ee] dark:bg-gray-800/60">
                  <p className="font-medium text-gray-800 dark:text-gray-200">{n.title}</p>
                  <p className="text-[10px] text-gray-400">{n.time}</p>
                </div>
              ))}
              {liveAlertCount > 0 && (
                <button
                  onClick={() => {
                    setNotifOpen(false);
                    navigate('/insights');
                  }}
                  className="w-full text-left p-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 font-medium cursor-pointer"
                >
                  {liveAlertCount} {t(language, 'insightsToReview')} →
                </button>
              )}
              {totalBadge === 0 && (
                <p className="text-center text-gray-400 py-4">
                  {t(language, 'noNotifications')}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* User avatar */}
      <button
        onClick={() => navigate('/settings')}
        className="w-9 h-9 rounded-xl gradient-primary flex items-center justify-center cursor-pointer shadow-[0_4px_10px_rgba(15,118,110,0.18)]"
        aria-label="Store settings"
      >
        <User className="w-4 h-4 text-white" />
      </button>
    </header>
  );
}
