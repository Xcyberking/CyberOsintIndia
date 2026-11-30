import { getApp, getApps, initializeApp } from "firebase/app";
import { browserLocalPersistence, getAuth, indexedDBLocalPersistence, setPersistence } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export function firebaseConfigured() {
  return Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);
}

export const firebaseApp = firebaseConfigured()
  ? (getApps().length ? getApp() : initializeApp(config))
  : null;
export const firebaseAuth = firebaseApp ? getAuth(firebaseApp) : null;

// Stay signed in until the person presses Logout. Never fall back to session-only storage:
// IndexedDB first, then localStorage if IndexedDB is blocked (some in-app browsers).
if (firebaseAuth && typeof window !== "undefined") {
  setPersistence(firebaseAuth, indexedDBLocalPersistence)
    .catch(() => setPersistence(firebaseAuth, browserLocalPersistence))
    .catch(() => {});
}

export const firestore = firebaseApp ? getFirestore(firebaseApp) : null;
export const firebaseStorage = firebaseApp && config.storageBucket ? getStorage(firebaseApp) : null;
