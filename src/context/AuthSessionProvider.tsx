/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Session, User as SupabaseAuthUser } from '@supabase/supabase-js';
import {
  ConversationalDiagnosticState,
  DiagnosticSessionRecord,
  NisabDiagnosticAnswers,
} from '../core/nisab';
import { onAuthStateChanged, User as FirebaseAuthUser } from 'firebase/auth';
import {
  AccountWorkspaceResponse,
  ApiClientError,
  AuthCapabilities,
  clearStoredGuestSessionToken,
  deleteAccountDiagnosticOnServer,
  EligibleGuestSessionSummary,
  fetchAuthConfig,
  fetchAuthenticatedWorkspace,
  fetchLocalEmailSessionOnServer,
  GuestTransferResponse,
  LocalEmailAuthResponse,
  loginLocalEmailOnServer,
  logoutOnServer,
  registerLocalEmailOnServer,
  requestForgotPasswordOtp,
  resetLocalPasswordOnServer,
  transferGuestSessionOnServer,
  UserAccountDiagnosticPayload,
  verifyForgotPasswordOtp,
  verifyLocalEmailOtpOnServer,
} from '../services/api';
import {
  getSupabaseClient,
  initSupabaseClient,
  translateSupabaseAuthErrorAr,
} from '../lib/supabaseClient';
import {
  getFirebaseAuthInstance,
  isFirebaseConfigValid,
  signInWithGoogleViaFirebase,
  signOutFirebaseIfActive,
  syncFirebaseUserProfileToFirestore,
  translateFirebaseAuthErrorAr,
} from '../lib/firebaseClient';

export interface NisabUserSession {
  id: string;
  isGuest: boolean;
  storeName: string;
  contact: string;
  createdAt: string;
  authProvider?: 'email' | 'google';
  emailVerified?: boolean;
}

export interface PendingEmailVerification {
  email: string;
  storeName?: string;
  mode: 'signup' | 'login';
  status: 'pending_email_verification';
  requestedAt: string;
}

export interface SavedDiagnosticEntry {
  entryId: string;
  userId: string;
  savedAt: string;
  storeName: string;
  sector: string;
  maturityScore: number | null;
  record: DiagnosticSessionRecord;
}

export interface GuestWorkspaceSnapshot {
  diagnostic?: DiagnosticSessionRecord | null;
  conversationalDiagnostic?: ConversationalDiagnosticState | null;
}

export type AuthLifecycleStatus =
  | 'guest'
  | 'pending_email_verification'
  | 'authenticated'
  | 'password_recovery';

export type ClaimModalReason = 'manual' | 'history_limit' | 'password_recovery';

export interface SaveDiagnosticHistoryResult {
  saved: boolean;
  requiresAuth: boolean;
  entry?: SavedDiagnosticEntry;
}

export interface AuthActionResult {
  ok: boolean;
  status?: 'authenticated' | 'pending_email_verification' | 'oauth_redirect' | 'recovery_sent';
  mode?: 'claimed' | 'recovered';
  externalUrl?: string;
  message?: string;
  error?: string;
}

export interface AuthSessionContextValue {
  user: NisabUserSession;
  authStatus: AuthLifecycleStatus;
  authCapabilities: AuthCapabilities;
  isAuthInitialized: boolean;
  authBannerError: string | null;
  clearAuthBannerError: () => void;
  diagnosticsHistory: SavedDiagnosticEntry[];
  activeHistoryEntryId: string | null;
  isClaimModalOpen: boolean;
  claimModalReason: ClaimModalReason;
  pendingDiagnosticToSave: DiagnosticSessionRecord | null;
  pendingEmailVerification: PendingEmailVerification | null;
  pendingGuestTransfer: EligibleGuestSessionSummary | null;
  workspaceRestoration: AccountWorkspaceResponse | null;
  clearWorkspaceRestoration: () => void;
  openClaimModal: (
    reason?: ClaimModalReason,
    pendingRecord?: DiagnosticSessionRecord | null
  ) => void;
  closeClaimModal: () => void;
  registerWithEmail: (input: {
    email: string;
    password: string;
    storeName?: string;
  }) => Promise<AuthActionResult>;
  loginWithEmail: (input: {
    email: string;
    password: string;
  }) => Promise<AuthActionResult>;
  resendEmailVerification: (email: string) => Promise<AuthActionResult>;
  verifyEmailCode: (input: {
    email: string;
    code: string;
    type: 'signup' | 'email' | 'recovery';
  }) => Promise<AuthActionResult>;
  refreshVerificationStatus: () => Promise<AuthActionResult>;
  cancelPendingEmailVerification: () => void;
  startGoogleOAuthLogin: () => Promise<AuthActionResult>;
  requestPasswordResetEmail: (email: string) => Promise<AuthActionResult>;
  updatePasswordAfterRecovery: (newPassword: string) => Promise<AuthActionResult>;
  transferPendingGuestData: (params?: {
    storeName?: string;
    fallbackDiagnostic?: DiagnosticSessionRecord | null;
  }) => Promise<GuestTransferResponse | null>;
  dismissPendingGuestTransfer: () => void;
  hydrateFromBootstrap: (params: {
    authenticatedUser?: AccountWorkspaceResponse['user'];
    accountDiagnostics?: UserAccountDiagnosticPayload[];
    eligibleGuestSession?: EligibleGuestSessionSummary;
  }) => void;
  saveDiagnosticToHistory: (
    record: DiagnosticSessionRecord,
    options?: { allowReplaceSingleGuestDuplicate?: boolean }
  ) => SaveDiagnosticHistoryResult;
  syncInitialDiagnosticIfEmpty: (record: DiagnosticSessionRecord | null) => void;
  deleteDiagnosticEntry: (entryId: string) => Promise<{ ok: boolean; error?: string }>;
  setActiveHistoryEntryId: (entryId: string | null) => void;
  exportBackupJson: () => { ok: boolean; fileName: string; exportedCount: number };
  enterGuestMode: () => void;
  logout: () => Promise<void>;
}

const GUEST_USER_STORAGE_KEY = 'nisab_guest_user_v1';
const GUEST_HISTORY_STORAGE_KEY = 'nisab_guest_diagnostics_v1';
const PENDING_EMAIL_VERIFICATION_KEY = 'nisab_pending_email_verification_v1';
const DISMISSED_GUEST_TRANSFER_KEY = 'nisab_dismissed_guest_transfer_v1';
const PENDING_VERIFICATION_TTL_MS = 30 * 60_000;

const DEFAULT_AUTH_CAPABILITIES: AuthCapabilities = {
  supabaseConfigured: Boolean(
    typeof import.meta !== 'undefined' &&
      import.meta.env?.VITE_SUPABASE_URL &&
      import.meta.env?.VITE_SUPABASE_ANON_KEY
  ),
  supabaseUrl:
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL
      ? String(import.meta.env.VITE_SUPABASE_URL)
      : null,
  supabaseAnonKey:
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY
      ? String(import.meta.env.VITE_SUPABASE_ANON_KEY)
      : null,
  firebaseConfigured: isFirebaseConfigValid(),
  localEmailAuthEnabled: true,
  emailDeliveryConfigured: false,
  googleOAuthEnabled: isFirebaseConfigValid(),
  emailConfirmRequired: false,
  checkedLiveSettings: false,
};

function generateGuestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `guest_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `diag_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `diag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function validateEmailAddress(rawEmail: string): {
  ok: boolean;
  email: string;
  error?: string;
} {
  const trimmed = rawEmail.trim().toLowerCase();
  if (!trimmed) {
    return { ok: false, email: '', error: 'يرجى إدخال البريد الإلكتروني.' };
  }
  if (trimmed.length > 160) {
    return {
      ok: false,
      email: trimmed,
      error: 'البريد الإلكتروني طويل جداً — يرجى إدخال بريد لا يتجاوز 160 حرفاً.',
    };
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailRegex.test(trimmed)) {
    return {
      ok: false,
      email: trimmed,
      error: 'صيغة البريد الإلكتروني غير صحيحة (مثال: name@store.com).',
    };
  }
  return { ok: true, email: trimmed };
}

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function safeRemoveKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function createFreshGuestUser(): NisabUserSession {
  return {
    id: generateGuestId(),
    isGuest: true,
    storeName: '',
    contact: '',
    createdAt: new Date().toISOString(),
  };
}

function loadOrCreateGuestUser(): NisabUserSession {
  const stored = safeReadJson<unknown>(GUEST_USER_STORAGE_KEY, null);
  if (stored && typeof stored === 'object') {
    const obj = stored as Record<string, unknown>;
    if (
      typeof obj.id === 'string' &&
      obj.id.startsWith('guest_') &&
      typeof obj.createdAt === 'string'
    ) {
      return {
        id: obj.id,
        isGuest: true,
        storeName: typeof obj.storeName === 'string' ? obj.storeName : '',
        contact: '',
        createdAt: obj.createdAt,
      };
    }
  }
  const fresh = createFreshGuestUser();
  safeWriteJson(GUEST_USER_STORAGE_KEY, fresh);
  return fresh;
}

function readGuestHistoryMap(): Record<string, SavedDiagnosticEntry[]> {
  const raw = safeReadJson<unknown>(GUEST_HISTORY_STORAGE_KEY, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as Record<string, SavedDiagnosticEntry[]>;
}

function writeGuestHistoryMap(map: Record<string, SavedDiagnosticEntry[]>): void {
  safeWriteJson(GUEST_HISTORY_STORAGE_KEY, map);
}

function loadGuestDiagnostics(guestId: string): SavedDiagnosticEntry[] {
  const map = readGuestHistoryMap();
  return map[guestId] ?? [];
}

function persistGuestDiagnostics(guestId: string, entries: SavedDiagnosticEntry[]): void {
  const map = readGuestHistoryMap();
  map[guestId] = entries;
  writeGuestHistoryMap(map);
}

function readPendingVerification(): PendingEmailVerification | null {
  if (typeof window === 'undefined') return null;
  const raw = safeReadJson<unknown>(PENDING_EMAIL_VERIFICATION_KEY, null);
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.email !== 'string' ||
    obj.status !== 'pending_email_verification' ||
    typeof obj.requestedAt !== 'string'
  ) {
    return null;
  }
  const ageMs = Date.now() - Date.parse(obj.requestedAt);
  if (!Number.isFinite(ageMs) || ageMs > PENDING_VERIFICATION_TTL_MS) {
    safeRemoveKey(PENDING_EMAIL_VERIFICATION_KEY);
    return null;
  }
  return {
    email: obj.email,
    storeName: typeof obj.storeName === 'string' ? obj.storeName : undefined,
    mode: obj.mode === 'login' ? 'login' : 'signup',
    status: 'pending_email_verification',
    requestedAt: obj.requestedAt,
  };
}

function writePendingVerification(pending: PendingEmailVerification | null): void {
  if (!pending) {
    safeRemoveKey(PENDING_EMAIL_VERIFICATION_KEY);
  } else {
    safeWriteJson(PENDING_EMAIL_VERIFICATION_KEY, pending);
  }
}

function isSampleOrDemoAnswers(answers?: NisabDiagnosticAnswers | null): boolean {
  if (!answers) return false;
  const storeName = answers.q1BusinessProfile?.storeName?.trim() ?? '';
  const unitName = answers.q3CogsPricing?.unitExample?.productNameAr?.trim() ?? '';
  return (
    storeName === 'متجر رواد للعناية والهدايا (نموذج تجريبي)' ||
    storeName === 'براند عبايات (حالة دراسية تجريبية)' ||
    storeName.includes('(نموذج تجريبي)') ||
    storeName.includes('(حالة دراسية تجريبية)') ||
    unitName === 'عباية (مثال تشخيصي)'
  );
}

function buildDiagnosticEntry(
  userId: string,
  record: DiagnosticSessionRecord
): SavedDiagnosticEntry {
  const evalResult = record.analysis.evaluationResult;
  const maturityScore =
    evalResult && evalResult.evaluationStatus !== 'insufficient_data'
      ? evalResult.finalScore
      : record.analysis.financialSnapshot.hasSufficientFinancialData
        ? record.analysis.maturityScore.totalScore
        : null;

  return {
    entryId: generateEntryId(),
    userId,
    savedAt: record.updatedAt || new Date().toISOString(),
    storeName: record.answers.q1BusinessProfile.storeName?.trim() || 'متجرك الإلكتروني',
    sector: record.answers.q1BusinessProfile.sector,
    maturityScore,
    record: structuredClone(record),
  };
}

function mapAccountDiagnosticsToEntries(
  userId: string,
  list: UserAccountDiagnosticPayload[]
): SavedDiagnosticEntry[] {
  return list.map((item) => ({
    entryId: item.id,
    userId,
    savedAt: item.savedAt,
    storeName: item.storeName,
    sector: item.sector,
    maturityScore: item.maturityScore,
    record: item.record,
  }));
}

function getDiagnosticSignature(record: DiagnosticSessionRecord): string {
  return JSON.stringify({
    updatedAt: record.updatedAt,
    answers: record.answers,
  });
}

function deriveStoreNameFromEmail(email: string): string {
  const localPart = email.split('@')[0]?.trim() ?? '';
  if (!localPart) return 'متجري';
  return localPart.slice(0, 40);
}

function resolveSupabaseProvider(supaUser: SupabaseAuthUser): 'email' | 'google' {
  const provider =
    supaUser.app_metadata?.provider ||
    supaUser.identities?.[0]?.provider ||
    'email';
  return provider === 'google' ? 'google' : 'email';
}

function resolveSupabaseStoreName(supaUser: SupabaseAuthUser): string {
  const meta = (supaUser.user_metadata ?? {}) as Record<string, unknown>;
  const raw =
    (typeof meta.store_name === 'string' && meta.store_name.trim()) ||
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    '';
  if (raw) return raw.slice(0, 80);
  return supaUser.email ? deriveStoreNameFromEmail(supaUser.email) : 'متجري';
}

const AuthSessionContext = createContext<AuthSessionContextValue | null>(null);

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const [guestUser, setGuestUser] = useState<NisabUserSession>(() => loadOrCreateGuestUser());
  const [user, setUser] = useState<NisabUserSession>(() => loadOrCreateGuestUser());
  const [authStatus, setAuthStatus] = useState<AuthLifecycleStatus>('guest');
  const [authCapabilities, setAuthCapabilities] =
    useState<AuthCapabilities>(DEFAULT_AUTH_CAPABILITIES);
  const [isAuthInitialized, setIsAuthInitialized] = useState<boolean>(false);
  const [authBannerError, setAuthBannerError] = useState<string | null>(null);

  const [diagnosticsHistory, setDiagnosticsHistory] = useState<SavedDiagnosticEntry[]>(() =>
    loadGuestDiagnostics(loadOrCreateGuestUser().id)
  );
  const [activeHistoryEntryId, setActiveHistoryEntryId] = useState<string | null>(() => {
    const initial = loadGuestDiagnostics(loadOrCreateGuestUser().id);
    return initial[0]?.entryId ?? null;
  });

  const [isClaimModalOpen, setIsClaimModalOpen] = useState<boolean>(false);
  const [claimModalReason, setClaimModalReason] = useState<ClaimModalReason>('manual');
  const [pendingDiagnosticToSave, setPendingDiagnosticToSave] =
    useState<DiagnosticSessionRecord | null>(null);
  const [pendingEmailVerification, setPendingEmailVerification] =
    useState<PendingEmailVerification | null>(() => readPendingVerification());
  const [pendingGuestTransfer, setPendingGuestTransfer] =
    useState<EligibleGuestSessionSummary | null>(null);
  const [workspaceRestoration, setWorkspaceRestoration] =
    useState<AccountWorkspaceResponse | null>(null);

  const guestUserRef = useRef(guestUser);
  guestUserRef.current = guestUser;
  const userRef = useRef(user);
  userRef.current = user;
  const pendingDiagnosticRef = useRef(pendingDiagnosticToSave);
  pendingDiagnosticRef.current = pendingDiagnosticToSave;

  const pendingRecoveryRef = useRef<{
    email: string;
    code: string;
    recoveryGrantToken?: string;
  } | null>(null);

  const clearAuthBannerError = useCallback(() => setAuthBannerError(null), []);
  const clearWorkspaceRestoration = useCallback(() => setWorkspaceRestoration(null), []);

  const applyAuthenticatedAuthResponse = useCallback(
    (res: LocalEmailAuthResponse) => {
      if (!res.user) return;
      const mappedUser: NisabUserSession = {
        id: res.user.id,
        isGuest: false,
        storeName: res.user.storeName || deriveStoreNameFromEmail(res.user.email),
        contact: res.user.email,
        createdAt: res.user.createdAt ?? new Date().toISOString(),
        authProvider: res.user.authProvider,
        emailVerified: res.user.emailVerified,
      };
      const mappedHistory = mapAccountDiagnosticsToEntries(
        mappedUser.id,
        res.diagnostics ?? []
      );

      writePendingVerification(null);
      setPendingEmailVerification(null);
      setUser(mappedUser);
      setDiagnosticsHistory(mappedHistory);
      setActiveHistoryEntryId(
        res.activeDiagnosticId ?? mappedHistory[0]?.entryId ?? null
      );

      if (res.sessionId) {
        setWorkspaceRestoration({
          sessionId: res.sessionId,
          sessionToken: res.sessionToken,
          user: res.user,
          diagnostics: res.diagnostics ?? [],
          activeDiagnosticId: res.activeDiagnosticId ?? null,
          diagnosticDraft: res.diagnosticDraft ?? null,
          conversationalDiagnostic: res.conversationalDiagnostic ?? null,
          financialPeriods: res.financialPeriods ?? [],
          chatMessages: res.chatMessages ?? [],
          completedDays: res.completedDays ?? [],
        });
      }

      const dismissedId = safeReadJson<string | null>(DISMISSED_GUEST_TRANSFER_KEY, null);
      if (
        res.eligibleGuestSession?.eligible &&
        res.eligibleGuestSession.sessionId !== dismissedId
      ) {
        setPendingGuestTransfer(res.eligibleGuestSession);
      } else {
        setPendingGuestTransfer(null);
      }

      setAuthStatus('authenticated');
      setIsClaimModalOpen(false);
      setPendingDiagnosticToSave(null);
    },
    []
  );

  const syncVerifiedFirebaseUser = useCallback(
    async (fbUser: FirebaseAuthUser | null) => {
      if (!fbUser) {
        return;
      }
      const email = fbUser.email?.trim().toLowerCase() ?? '';
      if (!email || !fbUser.emailVerified) {
        return;
      }

      writePendingVerification(null);
      setPendingEmailVerification(null);

      try {
        // Ensure ID token is ready before calling workspace endpoint
        await fbUser.getIdToken();
        const workspace = await fetchAuthenticatedWorkspace();
        const mappedUser: NisabUserSession = {
          id: workspace.user.id,
          isGuest: false,
          storeName:
            workspace.user.storeName ||
            fbUser.displayName?.trim() ||
            deriveStoreNameFromEmail(workspace.user.email || email),
          contact: workspace.user.email || email,
          createdAt:
            workspace.user.createdAt ??
            fbUser.metadata.creationTime ??
            new Date().toISOString(),
          authProvider: 'google',
          emailVerified: true,
        };
        const mappedHistory = mapAccountDiagnosticsToEntries(mappedUser.id, workspace.diagnostics);

        setUser(mappedUser);
        setDiagnosticsHistory(mappedHistory);
        setActiveHistoryEntryId(
          workspace.activeDiagnosticId ?? mappedHistory[0]?.entryId ?? null
        );
        setWorkspaceRestoration(workspace);

        const dismissedSessionId = safeReadJson<string | null>(
          DISMISSED_GUEST_TRANSFER_KEY,
          null
        );
        if (
          workspace.eligibleGuestSession?.eligible &&
          workspace.eligibleGuestSession.sessionId !== dismissedSessionId
        ) {
          setPendingGuestTransfer(workspace.eligibleGuestSession);
        } else {
          setPendingGuestTransfer(null);
        }

        setAuthStatus('authenticated');
        void syncFirebaseUserProfileToFirestore({
          firebaseUser: fbUser,
          storeName: mappedUser.storeName,
        }).catch(() => {
          // Non-blocking Firestore mirror
        });
      } catch (err) {
        const mappedUser: NisabUserSession = {
          id: fbUser.uid,
          isGuest: false,
          storeName: fbUser.displayName?.trim() || deriveStoreNameFromEmail(email),
          contact: email,
          createdAt: fbUser.metadata.creationTime ?? new Date().toISOString(),
          authProvider: 'google',
          emailVerified: true,
        };
        setUser(mappedUser);
        setDiagnosticsHistory([]);
        setActiveHistoryEntryId(null);
        setAuthStatus('authenticated');
        if (err instanceof Error) {
          console.warn('[Al-Nisab Firebase Workspace Sync]:', err.message);
        }
      }
    },
    []
  );

  const syncVerifiedSupabaseSession = useCallback(
    async (session: Session | null, options?: { fromPasswordRecovery?: boolean }) => {
      if (!session?.user) {
        const currentGuest = guestUserRef.current;
        const guestList = loadGuestDiagnostics(currentGuest.id);
        setUser(currentGuest);
        setAuthStatus(readPendingVerification() ? 'pending_email_verification' : 'guest');
        setDiagnosticsHistory(guestList);
        setActiveHistoryEntryId(guestList[0]?.entryId ?? null);
        setPendingGuestTransfer(null);
        return;
      }

      const supaUser = session.user;
      const email = supaUser.email?.trim().toLowerCase() ?? '';
      const isConfirmed = Boolean(supaUser.email_confirmed_at);

      if (!isConfirmed) {
        const pending: PendingEmailVerification = {
          email,
          storeName: resolveSupabaseStoreName(supaUser),
          mode: 'signup',
          status: 'pending_email_verification',
          requestedAt: new Date().toISOString(),
        };
        writePendingVerification(pending);
        setPendingEmailVerification(pending);
        setAuthStatus('pending_email_verification');
        const currentGuest = guestUserRef.current;
        setUser(currentGuest);
        const guestList = loadGuestDiagnostics(currentGuest.id);
        setDiagnosticsHistory(guestList);
        return;
      }

      writePendingVerification(null);
      setPendingEmailVerification(null);

      try {
        const workspace = await fetchAuthenticatedWorkspace();
        const mappedUser: NisabUserSession = {
          id: workspace.user.id,
          isGuest: false,
          storeName:
            workspace.user.storeName ||
            resolveSupabaseStoreName(supaUser) ||
            deriveStoreNameFromEmail(workspace.user.email),
          contact: workspace.user.email || email,
          createdAt: workspace.user.createdAt ?? supaUser.created_at ?? new Date().toISOString(),
          authProvider: workspace.user.authProvider,
          emailVerified: true,
        };
        const mappedHistory = mapAccountDiagnosticsToEntries(mappedUser.id, workspace.diagnostics);

        setUser(mappedUser);
        setDiagnosticsHistory(mappedHistory);
        setActiveHistoryEntryId(
          workspace.activeDiagnosticId ?? mappedHistory[0]?.entryId ?? null
        );
        setWorkspaceRestoration(workspace);

        const dismissedSessionId = safeReadJson<string | null>(
          DISMISSED_GUEST_TRANSFER_KEY,
          null
        );
        if (
          workspace.eligibleGuestSession?.eligible &&
          workspace.eligibleGuestSession.sessionId !== dismissedSessionId
        ) {
          setPendingGuestTransfer(workspace.eligibleGuestSession);
        } else {
          setPendingGuestTransfer(null);
        }

        if (options?.fromPasswordRecovery) {
          setAuthStatus('password_recovery');
          setClaimModalReason('password_recovery');
          setIsClaimModalOpen(true);
        } else {
          setAuthStatus('authenticated');
        }
      } catch (err) {
        // Fallback if backend temporarily unreachable while Supabase JWT is valid
        const mappedUser: NisabUserSession = {
          id: supaUser.id,
          isGuest: false,
          storeName: resolveSupabaseStoreName(supaUser),
          contact: email,
          createdAt: supaUser.created_at ?? new Date().toISOString(),
          authProvider: resolveSupabaseProvider(supaUser),
          emailVerified: true,
        };
        setUser(mappedUser);
        setDiagnosticsHistory([]);
        setActiveHistoryEntryId(null);
        setAuthStatus(options?.fromPasswordRecovery ? 'password_recovery' : 'authenticated');
        if (err instanceof Error) {
          console.warn('[Al-Nisab Auth Workspace Sync]:', err.message);
        }
      }
    },
    []
  );

  // Cleanly inspect URL OAuth/recovery errors and bootstrap Auth listeners (Supabase + Firebase + Local Email)
  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | null = null;
    let firebaseUnsubscribe: (() => void) | null = null;

    const init = async () => {
      // Check for OAuth/Email error query or hash params
      if (typeof window !== 'undefined') {
        const searchParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const errDesc =
          searchParams.get('error_description') ||
          hashParams.get('error_description') ||
          searchParams.get('error') ||
          hashParams.get('error');

        if (errDesc) {
          setAuthBannerError(translateSupabaseAuthErrorAr(decodeURIComponent(errDesc)));
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }

      try {
        const caps = await fetchAuthConfig();
        if (!active) return;
        setAuthCapabilities(caps);
        if (caps.supabaseUrl && caps.supabaseAnonKey) {
          initSupabaseClient({
            supabaseUrl: caps.supabaseUrl,
            supabaseAnonKey: caps.supabaseAnonKey,
          });
        }
      } catch {
        // Keep env defaults if /api/auth/config fails transiently
      }

      const supabase = getSupabaseClient();
      if (supabase) {
        const hashHasRecovery =
          typeof window !== 'undefined' &&
          (window.location.hash.includes('type=recovery') ||
            window.location.search.includes('type=recovery'));

        const authListener = supabase.auth.onAuthStateChange((event, session) => {
          if (!active) return;
          if (event === 'PASSWORD_RECOVERY') {
            void syncVerifiedSupabaseSession(session, { fromPasswordRecovery: true });
            return;
          }
          if (event === 'SIGNED_OUT') {
            void syncVerifiedSupabaseSession(null);
            return;
          }
          if (
            event === 'INITIAL_SESSION' ||
            event === 'SIGNED_IN' ||
            event === 'TOKEN_REFRESHED' ||
            event === 'USER_UPDATED'
          ) {
            void syncVerifiedSupabaseSession(session, {
              fromPasswordRecovery: hashHasRecovery && event === 'SIGNED_IN',
            });
          }
        });
        subscription = authListener.data.subscription;

        const { data } = await supabase.auth.getSession();
        if (active && data.session) {
          await syncVerifiedSupabaseSession(data.session, {
            fromPasswordRecovery: hashHasRecovery,
          });
        }

        if (
          typeof window !== 'undefined' &&
          (window.location.search.includes('code=') ||
            window.location.hash.includes('access_token=') ||
            window.location.hash.includes('type='))
        ) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }

      const fbAuth = getFirebaseAuthInstance();
      if (fbAuth) {
        await fbAuth.authStateReady();
        if (!active) return;

        if (fbAuth.currentUser) {
          await syncVerifiedFirebaseUser(fbAuth.currentUser);
        }

        firebaseUnsubscribe = onAuthStateChanged(fbAuth, (fbUser) => {
          if (!active) return;
          if (fbUser && fbUser.emailVerified) {
            void syncVerifiedFirebaseUser(fbUser);
          }
        });
      }

      // Restore server-backed Email/Password session from HttpOnly cookie if active
      if (!supabase && !fbAuth?.currentUser) {
        try {
          const emailSess = await fetchLocalEmailSessionOnServer();
          if (active && emailSess.authenticated && emailSess.bearerToken) {
            const workspace = await fetchAuthenticatedWorkspace();
            if (active) {
              applyAuthenticatedAuthResponse({
                status: 'authenticated',
                bearerToken: emailSess.bearerToken,
                ...workspace,
              });
            }
          }
        } catch {
          // Stay cleanly in guest mode
        }
      }

      if (active) {
        setIsAuthInitialized(true);
      }
    };

    void init();

    return () => {
      active = false;
      subscription?.unsubscribe();
      firebaseUnsubscribe?.();
    };
  }, [applyAuthenticatedAuthResponse, syncVerifiedFirebaseUser, syncVerifiedSupabaseSession]);

  const openClaimModal = useCallback(
    (
      reason: ClaimModalReason = 'manual',
      pendingRecord: DiagnosticSessionRecord | null = null
    ) => {
      setClaimModalReason(reason);
      if (pendingRecord !== undefined) {
        setPendingDiagnosticToSave(pendingRecord);
      }
      setIsClaimModalOpen(true);
    },
    []
  );

  const closeClaimModal = useCallback(() => {
    setIsClaimModalOpen(false);
    setPendingDiagnosticToSave(null);
  }, []);

  const hydrateFromBootstrap = useCallback(
    (params: {
      authenticatedUser?: AccountWorkspaceResponse['user'];
      accountDiagnostics?: UserAccountDiagnosticPayload[];
      eligibleGuestSession?: EligibleGuestSessionSummary;
    }) => {
      if (!params.authenticatedUser) return;
      const u = params.authenticatedUser;
      const mappedUser: NisabUserSession = {
        id: u.id,
        isGuest: false,
        storeName: u.storeName || deriveStoreNameFromEmail(u.email),
        contact: u.email,
        createdAt: u.createdAt ?? new Date().toISOString(),
        authProvider: u.authProvider,
        emailVerified: u.emailVerified,
      };
      const mappedHistory = mapAccountDiagnosticsToEntries(
        mappedUser.id,
        params.accountDiagnostics ?? []
      );
      setUser(mappedUser);
      setAuthStatus('authenticated');
      setDiagnosticsHistory(mappedHistory);
      setActiveHistoryEntryId(mappedHistory[0]?.entryId ?? null);

      const dismissedId = safeReadJson<string | null>(DISMISSED_GUEST_TRANSFER_KEY, null);
      if (
        params.eligibleGuestSession?.eligible &&
        params.eligibleGuestSession.sessionId !== dismissedId
      ) {
        setPendingGuestTransfer(params.eligibleGuestSession);
      }
    },
    []
  );

  const registerWithEmail = useCallback(
    async (input: {
      email: string;
      password: string;
      storeName?: string;
    }): Promise<AuthActionResult> => {
      const emailCheck = validateEmailAddress(input.email);
      if (!emailCheck.ok) {
        return { ok: false, error: emailCheck.error };
      }
      if (!input.password || input.password.length < 6) {
        return {
          ok: false,
          error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.',
        };
      }

      const supabase = getSupabaseClient();
      if (!supabase) {
        try {
          const res = await registerLocalEmailOnServer({
            email: emailCheck.email,
            password: input.password,
            storeName: input.storeName?.trim() || undefined,
          });
          if (res.status === 'pending_email_verification') {
            const pending: PendingEmailVerification = {
              email: emailCheck.email,
              storeName: input.storeName?.trim() || undefined,
              mode: 'signup',
              status: 'pending_email_verification',
              requestedAt: new Date().toISOString(),
            };
            writePendingVerification(pending);
            setPendingEmailVerification(pending);
            setAuthStatus('pending_email_verification');
            return {
              ok: true,
              status: 'pending_email_verification',
              message:
                res.message ??
                `تم إرسال رسالة التحقق إلى ${emailCheck.email}. تبقى بيانات الضيف محفوظة حتى تؤكد بريدك.`,
            };
          }
          applyAuthenticatedAuthResponse(res);
          return {
            ok: true,
            status: 'authenticated',
            mode: 'claimed',
          };
        } catch (err) {
          return {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'تعذر إنشاء الحساب حالياً.',
          };
        }
      }

      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;

      const { data, error } = await supabase.auth.signUp({
        email: emailCheck.email,
        password: input.password,
        options: {
          ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
          ...(input.storeName?.trim()
            ? { data: { store_name: input.storeName.trim() } }
            : {}),
        },
      });

      if (error) {
        return { ok: false, error: translateSupabaseAuthErrorAr(error) };
      }

      // Supabase returns identities: [] when email already exists (with confirmation enabled)
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return {
          ok: false,
          error:
            'هذا البريد الإلكتروني مسجل بالفعل. سجّل دخولك بكلمة المرور أو استخدم "هل نسيت كلمة المرور؟".',
        };
      }

      const confirmed = Boolean(data.user?.email_confirmed_at);
      if (!data.session || !confirmed) {
        const pending: PendingEmailVerification = {
          email: emailCheck.email,
          storeName: input.storeName?.trim() || undefined,
          mode: 'signup',
          status: 'pending_email_verification',
          requestedAt: new Date().toISOString(),
        };
        writePendingVerification(pending);
        setPendingEmailVerification(pending);
        setAuthStatus('pending_email_verification');
        return {
          ok: true,
          status: 'pending_email_verification',
          message: `تم إرسال رسالة التحقق إلى ${emailCheck.email}. تبقى بيانات الضيف محفوظة حتى تؤكد بريدك.`,
        };
      }

      await syncVerifiedSupabaseSession(data.session);
      // After verified ownership, attempt explicit transfer if unclaimed guest progress exists
      try {
        const transferRes = await transferGuestSessionOnServer({
          storeName: input.storeName?.trim(),
          fallbackDiagnostic: pendingDiagnosticRef.current,
        });
        setWorkspaceRestoration(transferRes);
        setDiagnosticsHistory(
          mapAccountDiagnosticsToEntries(transferRes.user.id, transferRes.diagnostics)
        );
        setPendingGuestTransfer(null);
      } catch {
        // Non-fatal: user can still transfer manually via pendingGuestTransfer banner
      }

      setIsClaimModalOpen(false);
      setPendingDiagnosticToSave(null);
      return {
        ok: true,
        status: 'authenticated',
        mode: 'claimed',
      };
    },
    [applyAuthenticatedAuthResponse, syncVerifiedSupabaseSession]
  );

  const loginWithEmail = useCallback(
    async (input: { email: string; password: string }): Promise<AuthActionResult> => {
      const emailCheck = validateEmailAddress(input.email);
      if (!emailCheck.ok) {
        return { ok: false, error: emailCheck.error };
      }
      if (!input.password || !input.password.trim()) {
        return { ok: false, error: 'كلمة المرور مطلوبة لتسجيل الدخول.' };
      }

      const supabase = getSupabaseClient();
      if (!supabase) {
        try {
          const res = await loginLocalEmailOnServer({
            email: emailCheck.email,
            password: input.password,
          });
          applyAuthenticatedAuthResponse(res);
          return {
            ok: true,
            status: 'authenticated',
            mode: 'recovered',
          };
        } catch (err) {
          if (err instanceof ApiClientError && err.errorCode === 'EMAIL_NOT_VERIFIED') {
            const pending: PendingEmailVerification = {
              email: emailCheck.email,
              mode: 'login',
              status: 'pending_email_verification',
              requestedAt: new Date().toISOString(),
            };
            writePendingVerification(pending);
            setPendingEmailVerification(pending);
            setAuthStatus('pending_email_verification');
            return {
              ok: false,
              status: 'pending_email_verification',
              error: err.message,
            };
          }
          return {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'تعذر إتمام تسجيل الدخول حالياً.',
          };
        }
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailCheck.email,
        password: input.password,
      });

      if (error) {
        const msgLower = error.message.toLowerCase();
        if (msgLower.includes('email not confirmed')) {
          const pending: PendingEmailVerification = {
            email: emailCheck.email,
            mode: 'login',
            status: 'pending_email_verification',
            requestedAt: new Date().toISOString(),
          };
          writePendingVerification(pending);
          setPendingEmailVerification(pending);
          setAuthStatus('pending_email_verification');
          return {
            ok: false,
            status: 'pending_email_verification',
            error:
              'الحساب بانتظار تأكيد البريد الإلكتروني. أدخل رمز التحقق أو اضغط الرابط المرسل لبريدك — بيانات الضيف محفوظة.',
          };
        }
        return { ok: false, error: translateSupabaseAuthErrorAr(error) };
      }

      if (!data.session?.user?.email_confirmed_at) {
        const pending: PendingEmailVerification = {
          email: emailCheck.email,
          mode: 'login',
          status: 'pending_email_verification',
          requestedAt: new Date().toISOString(),
        };
        writePendingVerification(pending);
        setPendingEmailVerification(pending);
        setAuthStatus('pending_email_verification');
        return {
          ok: false,
          status: 'pending_email_verification',
          error: 'يرجى تأكيد البريد الإلكتروني أولاً قبل تفعيل الحساب.',
        };
      }

      await syncVerifiedSupabaseSession(data.session);
      setIsClaimModalOpen(false);
      setPendingDiagnosticToSave(null);
      return {
        ok: true,
        status: 'authenticated',
        mode: 'recovered',
      };
    },
    [applyAuthenticatedAuthResponse, syncVerifiedSupabaseSession]
  );

  const resendEmailVerification = useCallback(
    async (rawEmail: string): Promise<AuthActionResult> => {
      const emailCheck = validateEmailAddress(rawEmail);
      if (!emailCheck.ok) {
        return { ok: false, error: emailCheck.error };
      }
      const supabase = getSupabaseClient();
      if (!supabase) {
        try {
          await requestForgotPasswordOtp(emailCheck.email, 'email_verify');
          return {
            ok: true,
            message: `تمت إعادة إرسال رمز التأكيد إلى ${emailCheck.email}. تحقق من البريد الوارد أو مجلد Spam.`,
          };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'تعذر إعادة إرسال رمز التحقق.',
          };
        }
      }

      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;

      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: emailCheck.email,
        options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
      });

      if (error) {
        return { ok: false, error: translateSupabaseAuthErrorAr(error) };
      }

      return {
        ok: true,
        message: `تمت إعادة إرسال رسالة التأكيد إلى ${emailCheck.email}. تحقق من البريد الوارد أو مجلد الرسائل غير المرغوب فيها (Spam).`,
      };
    },
    []
  );

  const verifyEmailCode = useCallback(
    async (input: {
      email: string;
      code: string;
      type: 'signup' | 'email' | 'recovery';
    }): Promise<AuthActionResult> => {
      const emailCheck = validateEmailAddress(input.email);
      if (!emailCheck.ok) {
        return { ok: false, error: emailCheck.error };
      }
      const token = input.code.trim();
      if (!token) {
        return { ok: false, error: 'يرجى إدخال رمز التحقق المرسل لبريدك.' };
      }

      const supabase = getSupabaseClient();
      if (!supabase) {
        try {
          if (input.type === 'recovery') {
            const verified = await verifyForgotPasswordOtp({
              email: emailCheck.email,
              code: token,
            });
            pendingRecoveryRef.current = {
              email: emailCheck.email,
              code: token,
              recoveryGrantToken: verified.recoveryGrantToken,
            };
            setAuthStatus('password_recovery');
            return {
              ok: true,
              status: 'authenticated',
              message: 'تم التحقق من الرمز. أدخل كلمة المرور الجديدة الآن.',
            };
          }

          const res = await verifyLocalEmailOtpOnServer({
            email: emailCheck.email,
            code: token,
          });
          applyAuthenticatedAuthResponse(res);
          return { ok: true, status: 'authenticated', mode: 'claimed' };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'رمز التحقق غير صحيح أو منتهي الصلاحية.',
          };
        }
      }

      const { data, error } = await supabase.auth.verifyOtp({
        email: emailCheck.email,
        token,
        type: input.type,
      });

      if (error) {
        return { ok: false, error: translateSupabaseAuthErrorAr(error) };
      }

      if (input.type === 'recovery' && data.session) {
        setAuthStatus('password_recovery');
        return {
          ok: true,
          status: 'authenticated',
          message: 'تم التحقق من الرمز. أدخل كلمة المرور الجديدة الآن.',
        };
      }

      if (data.session) {
        await syncVerifiedSupabaseSession(data.session);
        setIsClaimModalOpen(false);
        return { ok: true, status: 'authenticated', mode: 'claimed' };
      }

      return {
        ok: false,
        error: 'تعذر تأكيد الجلسة. حاول تحديث الحالة أو الضغط على رابط التفعيل في البريد.',
      };
    },
    [applyAuthenticatedAuthResponse, syncVerifiedSupabaseSession]
  );

  const refreshVerificationStatus = useCallback(async (): Promise<AuthActionResult> => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        error: 'أدخل رمز التحقق المرسل لبريدك أو سجّل الدخول مباشرة.',
      };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const activeSession = sessionData.session;
    if (!activeSession) {
      return {
        ok: false,
        error:
          'لم يُفعّل الحساب بعد. افتح رابط التأكيد من بريدك الإلكتروني أولاً أو سجّل الدخول بعد التفعيل.',
      };
    }

    const { data: refreshed, error } = await supabase.auth.refreshSession();
    const targetSession = refreshed.session ?? activeSession;
    if (error && !targetSession.user?.email_confirmed_at) {
      return { ok: false, error: translateSupabaseAuthErrorAr(error) };
    }

    if (!targetSession.user?.email_confirmed_at) {
      return {
        ok: false,
        error: 'البريد لم يُؤكّد بعد. اضغط رابط التأكيد في رسالتك ثم أعد المحاولة.',
      };
    }

    await syncVerifiedSupabaseSession(targetSession);
    setIsClaimModalOpen(false);
    return { ok: true, status: 'authenticated', mode: 'claimed' };
  }, [syncVerifiedSupabaseSession]);

  const cancelPendingEmailVerification = useCallback(() => {
    writePendingVerification(null);
    setPendingEmailVerification(null);
    if (userRef.current.isGuest) {
      setAuthStatus('guest');
    }
  }, []);

  const startGoogleOAuthLogin = useCallback(async (): Promise<AuthActionResult> => {
    const supabase = getSupabaseClient();
    if (supabase && authCapabilities.supabaseConfigured && authCapabilities.googleOAuthEnabled) {
      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;
      const isInsideIframe =
        typeof window !== 'undefined' && window.self !== window.top;

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          ...(redirectTo ? { redirectTo } : {}),
          queryParams: {
            prompt: 'select_account',
          },
          skipBrowserRedirect: isInsideIframe,
        },
      });

      if (error) {
        return { ok: false, error: translateSupabaseAuthErrorAr(error) };
      }

      if (isInsideIframe && data?.url) {
        return {
          ok: true,
          status: 'oauth_redirect',
          externalUrl: data.url,
          message: 'افتح رابط Google في نافذة جديدة ثم ارجع واضغط تحديث الحالة.',
        };
      }

      return {
        ok: true,
        status: 'oauth_redirect',
      };
    }

    if (isFirebaseConfigValid()) {
      try {
        const { user: fbUser } = await signInWithGoogleViaFirebase();
        await syncVerifiedFirebaseUser(fbUser);
        setIsClaimModalOpen(false);
        return {
          ok: true,
          status: 'authenticated',
          mode: 'recovered',
        };
      } catch (err) {
        return {
          ok: false,
          error: translateFirebaseAuthErrorAr(err),
        };
      }
    }

    return {
      ok: false,
      error: 'تسجيل الدخول بحساب Google غير مهيأ حالياً. يمكنك تسجيل الدخول بالبريد وكلمة المرور أو المتابعة كضيف.',
    };
  }, [
    authCapabilities.googleOAuthEnabled,
    authCapabilities.supabaseConfigured,
    syncVerifiedFirebaseUser,
  ]);

  const requestPasswordResetEmail = useCallback(
    async (rawEmail: string): Promise<AuthActionResult> => {
      const emailCheck = validateEmailAddress(rawEmail);
      if (!emailCheck.ok) {
        return { ok: false, error: emailCheck.error };
      }

      const supabase = getSupabaseClient();
      if (!supabase) {
        if (!authCapabilities.emailDeliveryConfigured) {
          return {
            ok: false,
            error:
              'إرسال رمز الاستعادة بالبريد غير مفعّل في إعدادات الخادم بعد. يمكنك المتابعة بحساب Google مباشرة أو إنشاء حساب جديد.',
          };
        }
        try {
          await requestForgotPasswordOtp(emailCheck.email, 'forgot_password');
          pendingRecoveryRef.current = { email: emailCheck.email, code: '' };
          return {
            ok: true,
            status: 'recovery_sent',
            message: `تم إرسال رمز استعادة كلمة المرور إلى ${emailCheck.email}. تحقق من بريدك الوارد أو مجلد Spam ثم أدخل الرمز أدناه.`,
          };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'تعذر إرسال رمز استعادة كلمة المرور.',
          };
        }
      }

      const redirectTo =
        typeof window !== 'undefined' ? window.location.origin : undefined;

      const { error } = await supabase.auth.resetPasswordForEmail(emailCheck.email, {
        ...(redirectTo ? { redirectTo } : {}),
      });

      if (error) {
        return { ok: false, error: translateSupabaseAuthErrorAr(error) };
      }

      return {
        ok: true,
        status: 'recovery_sent',
        message: `تم إرسال رابط استعادة كلمة المرور إلى ${emailCheck.email}. افتح بريدك (وتحقق من مجلد Spam) لمتابعة تعيين كلمة مرور جديدة.`,
      };
    },
    [authCapabilities.emailDeliveryConfigured]
  );

  const updatePasswordAfterRecovery = useCallback(
    async (newPassword: string): Promise<AuthActionResult> => {
      if (!newPassword || newPassword.length < 6) {
        return {
          ok: false,
          error: 'يجب أن تتكون كلمة المرور الجديدة من 6 أحرف على الأقل.',
        };
      }

      const supabase = getSupabaseClient();
      if (!supabase) {
        const pending = pendingRecoveryRef.current;
        if (!pending || (!pending.code && !pending.recoveryGrantToken)) {
          return {
            ok: false,
            error: 'انتهت جلسة الاستعادة. اطلب رمز استعادة جديداً أولاً.',
          };
        }
        try {
          const res = await resetLocalPasswordOnServer({
            email: pending.email,
            code: pending.code || undefined,
            recoveryGrantToken: pending.recoveryGrantToken,
            newPassword,
          });
          pendingRecoveryRef.current = null;
          applyAuthenticatedAuthResponse(res);
          return {
            ok: true,
            status: 'authenticated',
            message: 'تم تحديث كلمة المرور وتسجيل دخولك بنجاح.',
          };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'تعذر تحديث كلمة المرور.',
          };
        }
      }

      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        return { ok: false, error: translateSupabaseAuthErrorAr(error) };
      }

      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        await syncVerifiedSupabaseSession(sessionData.session);
      } else if (data.user) {
        setAuthStatus('authenticated');
      }

      setIsClaimModalOpen(false);
      return {
        ok: true,
        status: 'authenticated',
        message: 'تم تحديث كلمة المرور وتسجيل دخولك بنجاح.',
      };
    },
    [applyAuthenticatedAuthResponse, syncVerifiedSupabaseSession]
  );

  const transferPendingGuestData = useCallback(
    async (params?: {
      storeName?: string;
      fallbackDiagnostic?: DiagnosticSessionRecord | null;
    }): Promise<GuestTransferResponse | null> => {
      const response = await transferGuestSessionOnServer({
        storeName: params?.storeName,
        fallbackDiagnostic:
          params?.fallbackDiagnostic ??
          pendingDiagnosticRef.current ??
          loadGuestDiagnostics(guestUserRef.current.id)[0]?.record ??
          null,
      });

      const currentGuestId = guestUserRef.current.id;
      const map = readGuestHistoryMap();
      if (map[currentGuestId]) {
        delete map[currentGuestId];
        writeGuestHistoryMap(map);
      }
      safeRemoveKey(DISMISSED_GUEST_TRANSFER_KEY);

      setPendingGuestTransfer(null);
      setPendingDiagnosticToSave(null);
      setWorkspaceRestoration(response);

      const mappedHistory = mapAccountDiagnosticsToEntries(
        response.user.id,
        response.diagnostics
      );
      setDiagnosticsHistory(mappedHistory);
      setActiveHistoryEntryId(response.activeDiagnosticId ?? mappedHistory[0]?.entryId ?? null);
      setUser((prev) => ({
        ...prev,
        storeName: response.user.storeName || prev.storeName,
      }));

      return response;
    },
    []
  );

  const dismissPendingGuestTransfer = useCallback(() => {
    if (pendingGuestTransfer?.sessionId) {
      safeWriteJson(DISMISSED_GUEST_TRANSFER_KEY, pendingGuestTransfer.sessionId);
    }
    clearStoredGuestSessionToken();
    setPendingGuestTransfer(null);
  }, [pendingGuestTransfer?.sessionId]);

  const syncInitialDiagnosticIfEmpty = useCallback(
    (record: DiagnosticSessionRecord | null) => {
      if (!record || isSampleOrDemoAnswers(record.answers)) return;
      setDiagnosticsHistory((prev) => {
        if (prev.length > 0) return prev;
        const currentUser = userRef.current;
        const entry = buildDiagnosticEntry(currentUser.id, record);
        const next = [entry];
        if (currentUser.isGuest) {
          persistGuestDiagnostics(currentUser.id, next);
        }
        setActiveHistoryEntryId(entry.entryId);
        return next;
      });
    },
    []
  );

  const saveDiagnosticToHistory = useCallback(
    (
      record: DiagnosticSessionRecord,
      options: { allowReplaceSingleGuestDuplicate?: boolean } = {}
    ): SaveDiagnosticHistoryResult => {
      if (isSampleOrDemoAnswers(record.answers)) {
        return { saved: false, requiresAuth: false };
      }

      const currentUser = userRef.current;
      const incomingSig = getDiagnosticSignature(record);
      const duplicateIndex = diagnosticsHistory.findIndex(
        (item) => getDiagnosticSignature(item.record) === incomingSig
      );

      if (duplicateIndex !== -1 && options.allowReplaceSingleGuestDuplicate !== false) {
        const updatedEntry: SavedDiagnosticEntry = {
          ...diagnosticsHistory[duplicateIndex],
          savedAt: new Date().toISOString(),
          storeName: record.answers.q1BusinessProfile.storeName?.trim() || 'متجرك الإلكتروني',
          record: structuredClone(record),
        };
        const next = [...diagnosticsHistory];
        next[duplicateIndex] = updatedEntry;
        setDiagnosticsHistory(next);
        setActiveHistoryEntryId(updatedEntry.entryId);
        if (currentUser.isGuest) {
          persistGuestDiagnostics(currentUser.id, next);
        }
        return { saved: true, requiresAuth: false, entry: updatedEntry };
      }

      if (currentUser.isGuest && diagnosticsHistory.length >= 1) {
        setPendingDiagnosticToSave(structuredClone(record));
        setClaimModalReason('history_limit');
        setIsClaimModalOpen(true);
        return { saved: false, requiresAuth: true };
      }

      const entry = buildDiagnosticEntry(currentUser.id, record);
      const next = [entry, ...diagnosticsHistory];
      setDiagnosticsHistory(next);
      setActiveHistoryEntryId(entry.entryId);
      if (currentUser.isGuest) {
        persistGuestDiagnostics(currentUser.id, next);
      }
      return { saved: true, requiresAuth: false, entry };
    },
    [diagnosticsHistory]
  );

  const deleteDiagnosticEntry = useCallback(
    async (entryId: string): Promise<{ ok: boolean; error?: string }> => {
      const currentUser = userRef.current;
      if (currentUser.isGuest) {
        const next = diagnosticsHistory.filter((d) => d.entryId !== entryId);
        setDiagnosticsHistory(next);
        persistGuestDiagnostics(currentUser.id, next);
        if (activeHistoryEntryId === entryId) {
          setActiveHistoryEntryId(next[0]?.entryId ?? null);
        }
        return { ok: true };
      }

      try {
        const res = await deleteAccountDiagnosticOnServer(entryId);
        const mapped = mapAccountDiagnosticsToEntries(currentUser.id, res.diagnostics);
        setDiagnosticsHistory(mapped);
        if (activeHistoryEntryId === entryId) {
          setActiveHistoryEntryId(res.activeDiagnosticId ?? mapped[0]?.entryId ?? null);
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'تعذر حذف التقرير من حسابك.',
        };
      }
    },
    [activeHistoryEntryId, diagnosticsHistory]
  );

  const exportBackupJson = useCallback(() => {
    const currentUser = userRef.current;
    const backupPayload = {
      app: 'نِصاب | Al-Nisab AI',
      schemaVersion: 'nisab_backup_v2',
      exportedAt: new Date().toISOString(),
      user: currentUser,
      diagnosticsCount: diagnosticsHistory.length,
      diagnostics: diagnosticsHistory,
    };

    const jsonString = JSON.stringify(backupPayload, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const safeStore = (currentUser.storeName || 'nisab-store')
      .replace(/[^\w\u0600-\u06FF-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    const fileName = `nisab-backup-${safeStore || 'store'}-${dateStamp}.json`;

    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    return {
      ok: true,
      fileName,
      exportedCount: diagnosticsHistory.length,
    };
  }, [diagnosticsHistory]);

  const logout = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Continue local/server teardown cleanly
      }
    }

    try {
      await signOutFirebaseIfActive();
    } catch {
      // Continue teardown cleanly
    }

    try {
      await logoutOnServer();
    } catch {
      // Server reset fallback handled by client token clear
    }

    const freshGuest = createFreshGuestUser();
    safeWriteJson(GUEST_USER_STORAGE_KEY, freshGuest);
    writePendingVerification(null);
    safeRemoveKey(DISMISSED_GUEST_TRANSFER_KEY);

    setGuestUser(freshGuest);
    setUser(freshGuest);
    setAuthStatus('guest');
    setPendingEmailVerification(null);
    setPendingGuestTransfer(null);
    setWorkspaceRestoration(null);
    setDiagnosticsHistory([]);
    setActiveHistoryEntryId(null);
    setPendingDiagnosticToSave(null);
    setIsClaimModalOpen(false);
  }, []);

  const enterGuestMode = useCallback(() => {
    writePendingVerification(null);
    setPendingEmailVerification(null);
    setIsClaimModalOpen(false);
    setPendingDiagnosticToSave(null);
    if (userRef.current.isGuest) {
      setAuthStatus('guest');
      return;
    }
    void logout();
  }, [logout]);

  const value = useMemo<AuthSessionContextValue>(
    () => ({
      user,
      authStatus,
      authCapabilities,
      isAuthInitialized,
      authBannerError,
      clearAuthBannerError,
      diagnosticsHistory,
      activeHistoryEntryId,
      isClaimModalOpen,
      claimModalReason,
      pendingDiagnosticToSave,
      pendingEmailVerification,
      pendingGuestTransfer,
      workspaceRestoration,
      clearWorkspaceRestoration,
      openClaimModal,
      closeClaimModal,
      registerWithEmail,
      loginWithEmail,
      resendEmailVerification,
      verifyEmailCode,
      refreshVerificationStatus,
      cancelPendingEmailVerification,
      startGoogleOAuthLogin,
      requestPasswordResetEmail,
      updatePasswordAfterRecovery,
      transferPendingGuestData,
      dismissPendingGuestTransfer,
      hydrateFromBootstrap,
      saveDiagnosticToHistory,
      syncInitialDiagnosticIfEmpty,
      deleteDiagnosticEntry,
      setActiveHistoryEntryId,
      exportBackupJson,
      enterGuestMode,
      logout,
    }),
    [
      user,
      authStatus,
      authCapabilities,
      isAuthInitialized,
      authBannerError,
      clearAuthBannerError,
      diagnosticsHistory,
      activeHistoryEntryId,
      isClaimModalOpen,
      claimModalReason,
      pendingDiagnosticToSave,
      pendingEmailVerification,
      pendingGuestTransfer,
      workspaceRestoration,
      clearWorkspaceRestoration,
      openClaimModal,
      closeClaimModal,
      registerWithEmail,
      loginWithEmail,
      resendEmailVerification,
      verifyEmailCode,
      refreshVerificationStatus,
      cancelPendingEmailVerification,
      startGoogleOAuthLogin,
      requestPasswordResetEmail,
      updatePasswordAfterRecovery,
      transferPendingGuestData,
      dismissPendingGuestTransfer,
      hydrateFromBootstrap,
      saveDiagnosticToHistory,
      syncInitialDiagnosticIfEmpty,
      deleteDiagnosticEntry,
      exportBackupJson,
      enterGuestMode,
      logout,
    ]
  );

  return <AuthSessionContext.Provider value={value}>{children}</AuthSessionContext.Provider>;
}

export function useAuthSession(): AuthSessionContextValue {
  const ctx = useContext(AuthSessionContext);
  if (!ctx) {
    throw new Error('useAuthSession must be used within an AuthSessionProvider');
  }
  return ctx;
}
