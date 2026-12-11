import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, RecaptchaVerifier, signInWithPhoneNumber } from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
};

let recaptchaVerifierInstance = null;

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey
    && firebaseConfig.authDomain
    && firebaseConfig.projectId
    && firebaseConfig.appId,
  );
}

export function formatPhoneE164(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
  return `+${digits}`;
}

function getFirebaseAuth() {
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase Web config is missing in client/.env.');
  }
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  return getAuth(app);
}

export function clearRecaptchaVerifier() {
  if (recaptchaVerifierInstance) {
    try {
      recaptchaVerifierInstance.clear();
    } catch {
      // Ignore cleanup errors
    }
    recaptchaVerifierInstance = null;
  }
}

export async function sendFirebasePhoneOtp(rawPhone, containerId = 'firebase-recaptcha-container') {
  const auth = getFirebaseAuth();
  clearRecaptchaVerifier();
  recaptchaVerifierInstance = new RecaptchaVerifier(auth, containerId, { size: 'invisible' });
  const phoneE164 = formatPhoneE164(rawPhone);
  return signInWithPhoneNumber(auth, phoneE164, recaptchaVerifierInstance);
}

export async function confirmFirebasePhoneOtp(confirmationResult, otpCode) {
  if (!confirmationResult) {
    throw new Error('Please request an OTP first.');
  }
  const credential = await confirmationResult.confirm(String(otpCode || '').trim());
  const idToken = await credential.user.getIdToken();
  return idToken;
}
