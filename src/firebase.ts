import { getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { FIREBASE_DEFAULTS } from './firebaseDefaults';

export interface CloudUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  providerIds: string[];
}

const ENV_KEYS = {
  apiKey: 'VITE_FIREBASE_API_KEY',
  authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
  projectId: 'VITE_FIREBASE_PROJECT_ID',
  storageBucket: 'VITE_FIREBASE_STORAGE_BUCKET',
  messagingSenderId: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
  appId: 'VITE_FIREBASE_APP_ID',
} as const;

type ConfigKey = keyof typeof ENV_KEYS;

function readConfig(): FirebaseOptions | null {
  const env = import.meta.env as Record<string, string | undefined>;
  const runtime =
    typeof window !== 'undefined' ? window.__LIMEE_CONFIG__?.firebase : undefined;
  const defaults = FIREBASE_DEFAULTS as Record<string, string | undefined>;
  const values: Partial<Record<ConfigKey, string>> = {};
  (Object.keys(ENV_KEYS) as ConfigKey[]).forEach((key) => {
    const value = (
      runtime?.[key] ||
      env[ENV_KEYS[key]] ||
      defaults[key] ||
      ''
    ).trim();
    if (value) values[key] = value;
  });
  if (
    !values.apiKey ||
    !values.authDomain ||
    !values.projectId ||
    !values.appId
  ) {
    return null;
  }
  return values as FirebaseOptions;
}

const firebaseConfig = readConfig();

export function isFirebaseConfigured(): boolean {
  return firebaseConfig !== null;
}

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

function getApp(): FirebaseApp | null {
  if (!firebaseConfig) return null;
  if (appInstance) return appInstance;
  const apps = getApps();
  appInstance =
    apps.find((app) => app.name === 'limee') ??
    apps.find(
      (app) =>
        app.name === '[DEFAULT]' &&
        app.options.projectId === firebaseConfig.projectId,
    ) ??
    (apps.some((app) => app.name === '[DEFAULT]')
      ? initializeApp(firebaseConfig, 'limee')
      : initializeApp(firebaseConfig));
  return appInstance;
}

function getCloudAuth(): Auth | null {
  if (authInstance) return authInstance;
  const app = getApp();
  if (!app) return null;
  authInstance = getAuth(app);
  return authInstance;
}

export function getCloudDb(): Firestore | null {
  if (dbInstance) return dbInstance;
  const app = getApp();
  if (!app) return null;
  dbInstance = getFirestore(app);
  return dbInstance;
}

function toCloudUser(
  user: Pick<User, 'uid' | 'email' | 'displayName' | 'providerData'> | null,
): CloudUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    providerIds: user.providerData.map((provider) => provider.providerId),
  };
}

export function subscribeAuth(
  listener: (user: CloudUser | null) => void,
): () => void {
  const auth = getCloudAuth();
  if (!auth) {
    listener(null);
    return () => undefined;
  }
  return onAuthStateChanged(auth, (user) => listener(toCloudUser(user)));
}

export async function signUpWithEmail(email: string, password: string): Promise<CloudUser> {
  const auth = getCloudAuth();
  if (!auth) throw new Error('firebase/not-configured');
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  return toCloudUser(credential.user) as CloudUser;
}

export async function signInWithEmail(email: string, password: string): Promise<CloudUser> {
  const auth = getCloudAuth();
  if (!auth) throw new Error('firebase/not-configured');
  const credential = await signInWithEmailAndPassword(auth, email, password);
  return toCloudUser(credential.user) as CloudUser;
}

function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export async function signInWithGoogle(): Promise<CloudUser> {
  const auth = getCloudAuth();
  if (!auth) throw new Error('firebase/not-configured');
  const credential = await signInWithPopup(auth, createGoogleProvider());
  return toCloudUser(credential.user) as CloudUser;
}

export async function prepareDeleteAccount(password?: string): Promise<void> {
  const auth = getCloudAuth();
  if (!auth) throw new Error('firebase/not-configured');
  const current = auth.currentUser;
  if (!current) throw new Error('auth/required');
  if (current.providerData.some((provider) => provider.providerId === 'google.com')) {
    await reauthenticateWithPopup(current, createGoogleProvider());
    return;
  }
  if (!current.email) throw new Error('auth/requires-recent-login');
  if (!password) throw new Error('auth/password-required');
  await reauthenticateWithCredential(
    current,
    EmailAuthProvider.credential(current.email, password),
  );
}

export async function deletePreparedAccount(): Promise<void> {
  const auth = getCloudAuth();
  if (!auth) throw new Error('firebase/not-configured');
  if (!auth.currentUser) throw new Error('auth/required');
  await deleteUser(auth.currentUser);
}

export async function signOutCloud(): Promise<void> {
  const auth = getCloudAuth();
  if (!auth) return;
  await signOut(auth);
}

export async function requestPasswordReset(email: string): Promise<void> {
  const auth = getCloudAuth();
  if (!auth) throw new Error('firebase/not-configured');
  await sendPasswordResetEmail(auth, email);
}

export function firebaseErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code.replace(/^auth\//, '');
  }
  return '';
}
