import { createContext, useContext, useReducer, useEffect } from 'react';
import { api } from '../services/api';

const AppContext = createContext(null);
const STORAGE_KEY = 'kiranamind_settings';
const TOKEN_KEY = 'kiranamind_token';
const USER_KEY = 'kiranamind_user';
const LOGGED_OUT_KEY = 'kiranamind_logged_out';

const defaultState = {
  language: 'en', // 'en', 'hi', or 'mr'
  sidebarOpen: true,
  authToken: null,
  currentUser: null,
  shopName: '',
  ownerName: '',
  ownerPhone: '',
  address: '',
  upiId: '',
  gstin: '',
  deadStockDays: 20,
  expiryWarningDays: 15,
  lowStockThreshold: 50,
  notifications: [],
};

function persistAuth(token, user, explicitLogout = false) {
  if (typeof window === 'undefined') return;
  try {
    if (token && user) {
      window.localStorage.setItem(TOKEN_KEY, token);
      window.localStorage.setItem(USER_KEY, JSON.stringify(user));
      window.localStorage.removeItem(LOGGED_OUT_KEY);
    } else {
      window.localStorage.removeItem(TOKEN_KEY);
      window.localStorage.removeItem(USER_KEY);
      if (explicitLogout) {
        window.localStorage.setItem(LOGGED_OUT_KEY, '1');
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function loadInitialState() {
  if (typeof window === 'undefined') return defaultState;
  try {
    const token = window.localStorage.getItem(TOKEN_KEY);
    const savedUserRaw = window.localStorage.getItem(USER_KEY);
    const savedUser = savedUserRaw ? JSON.parse(savedUserRaw) : null;
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : {};
    const hasSession = Boolean(token && savedUser);
    return {
      ...defaultState,
      authToken: hasSession ? token : null,
      currentUser: hasSession ? savedUser : null,
      language: ['en', 'hi', 'mr'].includes(parsed.language) ? parsed.language : 'en',
      shopName: hasSession ? (savedUser.store_name ?? '') : '',
      ownerName: hasSession ? (savedUser.full_name ?? '') : '',
      ownerPhone: hasSession ? (savedUser.phone ?? '') : '',
      address: hasSession ? (savedUser.address ?? '') : '',
      upiId: hasSession ? (savedUser.upi_id ?? '') : '',
      gstin: hasSession ? (savedUser.gstin ?? '') : '',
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
    case 'LOGIN_SUCCESS': {
      const { access_token, user } = action.payload;
      persistAuth(access_token, user);
      return {
        ...state,
        authToken: access_token,
        currentUser: user,
        shopName: user?.store_name ?? '',
        ownerName: user?.full_name ?? '',
        ownerPhone: user?.phone ?? '',
        address: user?.address ?? '',
        upiId: user?.upi_id ?? '',
        gstin: user?.gstin ?? '',
        notifications: [],
      };
    }
    case 'LOGOUT':
      persistAuth(null, null, true);
      return {
        ...state,
        authToken: null,
        currentUser: null,
        shopName: '',
        ownerName: '',
        ownerPhone: '',
        address: '',
        upiId: '',
        gstin: '',
        notifications: [],
      };
    case 'SESSION_EXPIRED':
      // Unlike a deliberate logout, an expired token should let the user sign
      // in again normally and should not permanently suppress dev demo mode.
      persistAuth(null, null, false);
      try {
        window.localStorage.removeItem(LOGGED_OUT_KEY);
      } catch {
        // Ignore unavailable browser storage.
      }
      return {
        ...state,
        authToken: null,
        currentUser: null,
        shopName: '',
        ownerName: '',
        ownerPhone: '',
        address: '',
        upiId: '',
        gstin: '',
        notifications: [],
      };
    case 'UPDATE_SETTINGS': {
      const nextUser = state.currentUser
        ? {
          ...state.currentUser,
          store_name: action.payload.shopName ?? state.currentUser.store_name,
          full_name: action.payload.ownerName ?? state.currentUser.full_name,
          phone: action.payload.ownerPhone ?? state.currentUser.phone,
          address: action.payload.address ?? state.currentUser.address,
          upi_id: action.payload.upiId ?? state.currentUser.upi_id,
          gstin: action.payload.gstin ?? state.currentUser.gstin,
        }
        : null;
      if (state.authToken && nextUser) {
        persistAuth(state.authToken, nextUser);
      }
      return {
        ...state,
        ...action.payload,
        currentUser: nextUser,
      };
    }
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

  /* Hydrate authenticated user profile from backend on initial mount */
  useEffect(() => {
    const token = typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_KEY) : null;
    if (!token) return undefined;
    let active = true;
    api.getMe()
      .then((user) => {
        if (!active || !user) return;
        dispatch({
          type: 'LOGIN_SUCCESS',
          payload: { access_token: token, user },
        });
      })
      .catch((err) => {
        if (active && (err?.status === 401 || err?.status === 404)) {
          dispatch({ type: 'SESSION_EXPIRED' });
        }
      });
    return () => { active = false; };
  }, []);

  /* All authenticated API calls share this safe expired-session path. */
  useEffect(() => {
    const handleExpiredSession = () => dispatch({ type: 'SESSION_EXPIRED' });
    window.addEventListener('kiranamind:auth-expired', handleExpiredSession);
    return () => window.removeEventListener('kiranamind:auth-expired', handleExpiredSession);
  }, []);

  /* This product uses one deliberate light theme for readability in a busy shop. */
  useEffect(() => {
    document.body.classList.remove('dark');
    document.documentElement.classList.remove('dark');
    document.documentElement.lang = state.language === 'mr' ? 'mr' : state.language;
  }, [state.language]);

  /* Persist UI preferences across reloads */
  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          language: state.language,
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
