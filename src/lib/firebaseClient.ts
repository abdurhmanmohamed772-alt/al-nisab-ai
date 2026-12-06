/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  Firestore,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let connectionTested = false;

export function isFirebaseConfigValid(): boolean {
  const projectId = String((firebaseConfig as { projectId?: unknown })?.projectId ?? '').trim();
  const apiKey = String((firebaseConfig as { apiKey?: unknown })?.apiKey ?? '').trim();
  return Boolean(projectId && apiKey && projectId !== 'remixed-project-id');
}

function ensureFirebaseInitialized(): { app: FirebaseApp; auth: Auth; db: Firestore } | null {
  if (!isFirebaseConfigValid()) return null;

  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
    const firestoreDatabaseId = String(
      (firebaseConfig as { firestoreDatabaseId?: unknown })?.firestoreDatabaseId ?? ''
    ).trim();
    const isBrowser = typeof window !== 'undefined';

    try {
      cachedDb = firestoreDatabaseId
        ? initializeFirestore(
            cachedApp,
            isBrowser ? { experimentalForceLongPolling: true } : {},
            firestoreDatabaseId
          )
        : initializeFirestore(
            cachedApp,
            isBrowser ? { experimentalForceLongPolling: true } : {}
          );
    } catch {
      cachedDb = firestoreDatabaseId
        ? getFirestore(cachedApp, firestoreDatabaseId)
        : getFirestore(cachedApp);
    }

    cachedAuth = getAuth(cachedApp);
  }

  if (cachedDb && !connectionTested) {
    connectionTested = true;
    if (typeof navigator !== 'undefined' && navigator.onLine === false && typeof window !== 'undefined') {
      const dbRef = cachedDb;
      window.addEventListener(
        'online',
        () => {
          void testFirestoreConnection(dbRef);
        },
        { once: true }
      );
    } else {
      void testFirestoreConnection(cachedDb);
    }
  }

  if (!cachedApp || !cachedAuth || !cachedDb) return null;
  return { app: cachedApp, auth: cachedAuth, db: cachedDb };
}

async function testFirestoreConnection(dbInstance: Firestore): Promise<void> {
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function getFirebaseAuthInstance(): Auth | null {
  return ensureFirebaseInitialized()?.auth ?? null;
}

export function getFirebaseFirestoreInstance(): Firestore | null {
  return ensureFirebaseInitialized()?.db ?? null;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const authInstance = cachedAuth;
  const currentUser = authInstance?.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function getValidFirebaseIdToken(): Promise<string | null> {
  const authInstance = getFirebaseAuthInstance();
  const currentUser = authInstance?.currentUser;
  if (!currentUser) return null;
  try {
    return await currentUser.getIdToken();
  } catch {
    return null;
  }
}

export function translateFirebaseAuthErrorAr(rawError: unknown): string {
  const code =
    typeof rawError === 'object' &&
    rawError !== null &&
    'code' in rawError &&
    typeof (rawError as { code?: unknown }).code === 'string'
      ? (rawError as { code: string }).code
      : '';
  const message =
    rawError instanceof Error
      ? rawError.message
      : typeof rawError === 'object' &&
          rawError !== null &&
          'message' in rawError &&
          typeof (rawError as { message?: unknown }).message === 'string'
        ? (rawError as { message: string }).message
        : String(rawError ?? '');

  const combined = `${code} ${message}`.toLowerCase();

  if (combined.includes('popup-closed-by-user')) {
    return 'تم إغلاق نافذة تسجيل الدخول بحساب Google قبل إتمام العملية.';
  }
  if (combined.includes('popup-blocked')) {
    return 'المتصفح حجب النافذة المنبثقة لتسجيل الدخول. اسمح بالنوافذ المنبثقة ثم حاول مجدداً.';
  }
  if (combined.includes('cancelled-popup-request')) {
    return 'تم إلغاء طلب تسجيل الدخول السابق. يرجى المحاولة مرة أخرى.';
  }
  if (combined.includes('operation-not-allowed')) {
    return 'تسجيل الدخول بحساب Google غير مفعّل حالياً في إعدادات Firebase Authentication.';
  }
  if (combined.includes('unauthorized-domain')) {
    return 'النطاق الحالي غير مضاف في النطاقات المصرح بها (Authorized domains) في Firebase.';
  }
  if (combined.includes('network-request-failed')) {
    return 'تعذر الاتصال بخدمة المصادقة. تحقق من اتصال الإنترنت ثم أعد المحاولة.';
  }
  if (combined.includes('too-many-requests')) {
    return 'تم إرسال عدة محاولات متتالية. يرجى الانتظار قليلاً ثم المحاولة مجدداً.';
  }
  if (combined.includes('user-disabled')) {
    return 'تم تعطيل هذا الحساب مؤقتاً.';
  }

  return message.trim()
    ? `تعذر إتمام تسجيل الدخول بحساب Google: ${message}`
    : 'حدث خطأ أثناء تسجيل الدخول بحساب Google. بيانات جلستك محفوظة بأمان.';
}

export async function signInWithGoogleViaFirebase(): Promise<{
  user: FirebaseUser;
  idToken: string;
}> {
  const authInstance = getFirebaseAuthInstance();
  if (!authInstance) {
    throw new Error('Firebase Auth is not initialized.');
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
  });

  const cred = await signInWithPopup(authInstance, provider);
  const idToken = await cred.user.getIdToken();
  return { user: cred.user, idToken };
}

export async function signOutFirebaseIfActive(): Promise<void> {
  const authInstance = getFirebaseAuthInstance();
  if (!authInstance?.currentUser) return;
  await signOut(authInstance);
}

export async function syncFirebaseUserProfileToFirestore(params: {
  firebaseUser: FirebaseUser;
  storeName?: string;
}): Promise<void> {
  const { firebaseUser, storeName } = params;
  if (!firebaseUser.emailVerified || !firebaseUser.email) return;

  const dbInstance = getFirebaseFirestoreInstance();
  if (!dbInstance) return;

  const profilePath = `users/${firebaseUser.uid}/private/info`;
  const profileRef = doc(dbInstance, 'users', firebaseUser.uid, 'private', 'info');
  const resolvedStoreName = (
    storeName?.trim() ||
    firebaseUser.displayName?.trim() ||
    firebaseUser.email.split('@')[0] ||
    'متجري'
  ).slice(0, 120);

  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      await setDoc(profileRef, {
        uid: firebaseUser.uid,
        email: firebaseUser.email.trim().toLowerCase().slice(0, 160),
        storeName: resolvedStoreName,
        authProvider: 'google',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const existingData = snap.data() as {
      storeName?: string;
      email?: string;
    };
    const nextEmail = firebaseUser.email.trim().toLowerCase().slice(0, 160);
    if (existingData.storeName !== resolvedStoreName || existingData.email !== nextEmail) {
      await updateDoc(profileRef, {
        email: nextEmail,
        storeName: existingData.storeName?.trim() ? existingData.storeName : resolvedStoreName,
        authProvider: 'google',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}
