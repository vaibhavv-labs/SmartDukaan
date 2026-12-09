import { createContext, useContext, useReducer, useEffect } from 'react';
import { api } from '../services/api';

const AppContext = createContext(null);
const STORAGE_KEY = 'kiranamind_settings';

const defaultState = {
  language: 'en', // 'en', 'hi', or 'mr'
  sidebarOpen: true,
  shopName: 'Sharma General Store',
  ownerName: 'Rajesh Sharma',
  ownerPhone: '9876543210',
  address: 'Shop #4, Main Market, Delhi',
  upiId: 'rajesh.sharma@okhdfcbank',
  deadStockDays: 20,
  expiryWarningDays: 15,
  lowStockThreshold: 50,
  notifications: [],
};

function loadInitialState() {
  if (typeof window === 'undefined') return defaultState;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return defaultState;
    const parsed = JSON.parse(saved);
    return {
      ...defaultState,
      language: ['en', 'hi', 'mr'].includes(parsed.language) ? parsed.language : 'en',
      shopName: parsed.shopName || defaultState.shopName,
      ownerName: parsed.ownerName || defaultState.ownerName,
      ownerPhone: parsed.ownerPhone || defaultState.ownerPhone,
      address: parsed.address || defaultState.address,
      upiId: parsed.upiId || defaultState.upiId,
      deadStockDays: Number(parsed.deadStockDays ?? defaultState.deadStockDays),
      expiryWarningDays: Number(parsed.expiryWarningDays ?? defaultState.expiryWarningDays),
      lowStockThreshold: Number(parsed.lowStockThreshold ?? defaultState.lowStockThreshold),
    };
  } catch {
    return defaultState;
  }
}

function appReducer(state, action) {
  switch (action.type) {
    case 'SET_LANGUAGE':
      return { ...state, language: action.payload };
    case 'TOGGLE_SIDEBAR':
      return { ...state, sidebarOpen: !state.sidebarOpen };
    case 'SET_SIDEBAR':
      return { ...state, sidebarOpen: action.payload };
    case 'UPDATE_SETTINGS':
      return { ...state, ...action.payload };
    case 'ADD_NOTIFICATION':
      return { ...state, notifications: [action.payload, ...state.notifications] };
    case 'CLEAR_NOTIFICATIONS':
      return { ...state, notifications: [] };
    default:
      return state;
  }
}

export function AppProvider({ children }) {
  const [state, dispatch] = useReducer(appReducer, undefined, loadInitialState);

  /* Hydrate store profile from backend on startup */
  useEffect(() => {
    let active = true;
    api.getMe()
      .then((user) => {
        if (!active || !user) return;
        dispatch({
          type: 'UPDATE_SETTINGS',
          payload: {
            shopName: user.store_name || defaultState.shopName,
            ownerName: user.full_name || defaultState.ownerName,
            ownerPhone: user.phone || defaultState.ownerPhone,
            address: user.address || defaultState.address,
            upiId: user.upi_id || defaultState.upiId,
          },
        });
      })
      .catch(() => {
        // Offline mode uses cached localStorage / defaults
      });
    return () => { active = false; };
  }, []);

  /* This product uses one deliberate light theme for readability in a busy shop. */
  useEffect(() => {
    document.body.classList.remove('dark');
    document.documentElement.classList.remove('dark');
    document.documentElement.lang = state.language === 'mr' ? 'mr' : state.language;
  }, [state.language]);

  /* Persist UI & store preferences across reloads */
  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          language: state.language,
          shopName: state.shopName,
          ownerName: state.ownerName,
          ownerPhone: state.ownerPhone,
          address: state.address,
          upiId: state.upiId,
          deadStockDays: state.deadStockDays,
          expiryWarningDays: state.expiryWarningDays,
          lowStockThreshold: state.lowStockThreshold,
        }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    state.language,
    state.shopName,
    state.ownerName,
    state.ownerPhone,
    state.address,
    state.upiId,
    state.deadStockDays,
    state.expiryWarningDays,
    state.lowStockThreshold,
  ]);

  const value = { state, dispatch };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

// eslint-disable-next-line react/only-export-components
export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
}
