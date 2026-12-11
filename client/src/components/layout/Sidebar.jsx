import { useState, useRef, useEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard, Package, ShoppingCart, BookOpen, Brain,
  Mic, ScanLine, Receipt, ReceiptText, Settings, X, ChevronLeft,
  ChevronDown, Check, Globe, Store, LogOut, WalletCards, BadgeCheck,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { NAV_ITEMS } from '../../utils/constants';

const iconMap = {
  LayoutDashboard, Package, ShoppingCart, BookOpen, Brain,
  Mic, ScanLine, Receipt, ReceiptText, Settings, WalletCards, BadgeCheck,
};

const LANGUAGE_OPTIONS = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'mr', label: 'मराठी' },
];

export default function Sidebar() {
  const { state, dispatch } = useApp();
  const { sidebarOpen, language } = state;
  const location = useLocation();
  const navigate = useNavigate();
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef(null);

  const toggle = () => dispatch({ type: 'TOGGLE_SIDEBAR' });

  const handleLogout = () => {
    dispatch({ type: 'LOGOUT' });
    navigate('/login', { replace: true });
  };

  useEffect(() => {
    if (!langMenuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (langMenuRef.current && !langMenuRef.current.contains(event.target)) {
        setLangMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setLangMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [langMenuOpen]);

  const activeLanguage = LANGUAGE_OPTIONS.find((opt) => opt.code === language) || LANGUAGE_OPTIONS[0];

  return (
    <>
      {/* Mobile overlay */}
      <AnimatePresence>
        {sidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/40 z-40 lg:hidden"
            onClick={toggle}
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <aside
        className={`
          fixed top-0 left-0 z-50 h-full flex flex-col
          bg-[#fffdfa] dark:bg-surface-dark border-r border-[#e8e3d9] dark:border-gray-800
          transition-all duration-300 ease-in-out
          ${sidebarOpen ? 'w-64' : 'w-[72px]'}
          lg:relative
          ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
        `}
      >
        {/* Header / Logo */}
        <div className="flex items-center gap-3 px-4 h-20 border-b border-[#e8e3d9] dark:border-gray-800 shrink-0">
          <div className="w-10 h-10 rounded-[14px] gradient-primary flex items-center justify-center shrink-0 shadow-[0_5px_12px_rgba(15,118,110,0.2)]">
            <Store className="w-5 h-5 text-white" />
          </div>
          {sidebarOpen && (
            <motion.div
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              className="flex flex-col min-w-0"
            >
              <span className="text-[15px] font-extrabold tracking-[-0.03em] text-[#1e2926] truncate">
                SmartDukaan
              </span>
            </motion.div>
          )}
          {/* Collapse button (desktop) */}
          <button
            onClick={toggle}
            className="ml-auto p-1.5 rounded-lg hover:bg-[#f3f0e9] dark:hover:bg-surface-dark-hover text-gray-400 hidden lg:flex cursor-pointer"
            aria-label="Toggle sidebar"
          >
            <ChevronLeft className={`w-4 h-4 transition-transform ${!sidebarOpen ? 'rotate-180' : ''}`} />
          </button>
          {/* Close button (mobile) */}
          <button
            onClick={toggle}
            className="ml-auto p-1.5 rounded-lg hover:bg-[#f3f0e9] dark:hover:bg-surface-dark-hover text-gray-400 lg:hidden cursor-pointer"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            if (item.type === 'divider') {
              return sidebarOpen ? (
                <div key={item.key} className="pt-4 pb-1 px-3">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-gray-400 dark:text-gray-600">
                    {language === 'mr' ? (item.labelMr || item.label) : language === 'hi' ? item.labelHi : item.label}
                  </span>
                </div>
              ) : (
                <div key={item.key} className="pt-3 pb-1 flex justify-center">
                  <div className="w-6 h-px bg-[#e4ddd2] dark:bg-gray-700" />
                </div>
              );
            }

            const Icon = iconMap[item.icon];
            const isActive = location.pathname === item.path;

            return (
              <NavLink
                key={item.key}
                to={item.path}
                className={`
                  group flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-semibold
                  transition-all duration-200
                  ${isActive
                    ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-200 shadow-[inset_3px_0_0_#0f766e]'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-[#f5f1e9] dark:hover:bg-gray-800/50 hover:text-gray-900 dark:hover:text-gray-200'
                  }
                  ${!sidebarOpen ? 'justify-center' : ''}
                `}
                title={language === 'mr' ? (item.labelMr || item.label) : language === 'hi' ? item.labelHi : item.label}
              >
                {Icon && (
                  <Icon
                    className={`w-5 h-5 shrink-0 transition-colors ${
                      isActive ? 'text-primary-500' : 'text-gray-400 dark:text-gray-500 group-hover:text-primary-500 dark:group-hover:text-gray-300'
                    }`}
                  />
                )}
                {sidebarOpen && (
                  <span className="truncate">
                    {language === 'mr' ? (item.labelMr || item.label) : language === 'hi' ? item.labelHi : item.label}
                  </span>
                )}
                {isActive && sidebarOpen && (
                  <div className="ml-auto w-1.5 h-1.5 rounded-full bg-accent-500" />
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom controls */}
        <div ref={langMenuRef} className="relative px-3 py-3 border-t border-[#e8e3d9] dark:border-gray-800 shrink-0">
          {langMenuOpen && (
            <div
              role="menu"
              aria-label="Select language"
              className={`absolute bottom-full mb-2 bg-[#fffdfa] dark:bg-surface-dark border border-[#e8e3d9] dark:border-gray-700 rounded-xl shadow-xl p-1.5 z-50 ${
                sidebarOpen ? 'left-3 right-3' : 'left-3 w-40'
              }`}
            >
              {LANGUAGE_OPTIONS.map((opt) => {
                const selected = opt.code === language;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      dispatch({ type: 'SET_LANGUAGE', payload: opt.code });
                      setLangMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      selected
                        ? 'bg-primary-50 text-primary-700 font-semibold'
                        : 'text-gray-700 hover:bg-[#f5f1e9]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check className="w-4 h-4 text-primary-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={() => setLangMenuOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={langMenuOpen}
            aria-label="Choose language"
            title={activeLanguage.label}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-gray-700 hover:bg-[#f5f1e9] transition-colors cursor-pointer ${
              !sidebarOpen ? 'justify-center' : ''
            }`}
          >
            <Globe className="w-4.5 h-4.5 text-primary-600 shrink-0" />
            {sidebarOpen && (
              <>
                <span className="flex-1 text-left font-semibold truncate">{activeLanguage.label}</span>
                <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${langMenuOpen ? 'rotate-180' : ''}`} />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Logout"
            title="Logout"
            className={`mt-1 w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer ${
              !sidebarOpen ? 'justify-center' : ''
            }`}
          >
            <LogOut className="w-4.5 h-4.5 shrink-0" />
            {sidebarOpen && <span className="truncate">Logout</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
