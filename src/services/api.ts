/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AiDiagnosticFinding,
  AiStructuredDiagnosticInterpretation,
  ClarificationResolutionInput,
  ConversationalDiagnosticStage,
  ConversationalDiagnosticState,
  DataIntegrityReport,
  DiagnosticSessionRecord,
  FinancialAnalysisReport,
  FinancialPeriodInput,
  NisabDiagnosticAnswers,
  ResolvedClarificationRecord,
  SmartImportExtractedData,
  UnitEconomicsInput,
  WizardStepAiAnalysisResult,
} from '../core/nisab';
import { getValidSupabaseAccessToken } from '../lib/supabaseClient';
import { getValidFirebaseIdToken } from '../lib/firebaseClient';
import {
  clearInMemoryAccountBearerToken,
  getInMemoryAccountBearerToken,
  setInMemoryAccountBearerToken,
} from '../lib/authTokenStore';

async function getActiveAuthBearerToken(): Promise<string | null> {
  const localToken = getInMemoryAccountBearerToken();
  if (localToken) return localToken;

  const fbToken = await getValidFirebaseIdToken();
  if (fbToken) return fbToken;

  return getValidSupabaseAccessToken();
}

const SESSION_TOKEN_STORAGE_KEY = 'nisab_session_token_v1';
const GUEST_SESSION_TOKEN_STORAGE_KEY = 'nisab_guest_session_token_v1';

export interface BackendStoreRecord {
  storeId: string;
  sessionId: string;
  storeName: string;
  sector: string;
  primaryChannel: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatSourceLink {
  title: string;
  url: string;
}

export interface BackendChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  sources?: ChatSourceLink[];
  toolsUsed?: string[];
  followUpQuestions?: string[];
  detectedFindings?: AiDiagnosticFinding[];
  missingInformationAr?: string[];
  preliminaryObservationsAr?: string[];
  diagnosticStage?: ConversationalDiagnosticStage;
  isDiagnosticComplete?: boolean;
  clientRequestId?: string;
  createdAt: string;
}

export interface DiagnosticDraftPayload {
  stepIndex: number;
  answers: NisabDiagnosticAnswers;
  updatedAt: string;
}

export interface AuthCapabilities {
  supabaseConfigured: boolean;
  supabaseAdminConfigured?: boolean;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  firebaseConfigured?: boolean;
  localEmailAuthEnabled?: boolean;
  emailDeliveryConfigured?: boolean;
  googleOAuthEnabled: boolean;
  emailConfirmRequired: boolean;
  checkedLiveSettings: boolean;
  settingsError?: string;
}

export interface AuthenticatedUserPayload {
  id: string;
  email: string;
  storeName: string;
  authProvider: 'email' | 'google';
  emailVerified: boolean;
  createdAt?: string;
}

export interface UserAccountDiagnosticPayload {
  id: string;
  sourceSessionId?: string;
  savedAt: string;
  storeName: string;
  sector: string;
  maturityScore: number | null;
  record: DiagnosticSessionRecord;
}

export interface EligibleGuestSessionSummary {
  sessionId: string;
  eligible: boolean;
  hasDiagnostic: boolean;
  diagnosticsCount: number;
  messagesCount: number;
  hasDraft: boolean;
  storeName: string;
}

export interface SessionBootstrapResponse {
  sessionId: string;
  sessionToken?: string;
  authenticatedUser?: AuthenticatedUserPayload;
  store: BackendStoreRecord | null;
  diagnostic: DiagnosticSessionRecord | null;
  diagnosticDraft?: DiagnosticDraftPayload | null;
  diagnosticHistoryCount?: number;
  accountDiagnostics?: UserAccountDiagnosticPayload[];
  conversationalDiagnostic?: ConversationalDiagnosticState;
  financialPeriods?: FinancialPeriodInput[];
  chatMessages: BackendChatMessage[];
  completedDays: number[];
  eligibleGuestSession?: EligibleGuestSessionSummary;
}

export interface AccountWorkspaceResponse {
  sessionId: string;
  sessionToken?: string;
  user: AuthenticatedUserPayload;
  diagnostics: UserAccountDiagnosticPayload[];
  activeDiagnosticId: string | null;
  diagnosticDraft: DiagnosticDraftPayload | null;
  conversationalDiagnostic: ConversationalDiagnosticState | null;
  financialPeriods: FinancialPeriodInput[];
  chatMessages: BackendChatMessage[];
  completedDays: number[];
  eligibleGuestSession?: EligibleGuestSessionSummary;
}

export interface GuestTransferResponse extends AccountWorkspaceResponse {
  transferred: boolean;
  transferredDiagnosticsCount: number;
  transferredMessagesCount: number;
}

export class ApiClientError extends Error {
  readonly status?: number;
  readonly errorCode?: string;
  readonly retryable: boolean;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    options: {
      status?: number;
      errorCode?: string;
      retryable?: boolean;
      retryAfterSeconds?: number;
    } = {}
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = options.status;
    this.errorCode = options.errorCode;
    this.retryable = options.retryable ?? false;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

function parseRetryAfterHeaderSeconds(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const trimmed = headerVal.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (Number.isFinite(secs) && secs > 0) return Math.min(secs, 300);
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const diff = Math.ceil((parsedDate - Date.now()) / 1000);
    if (diff > 0) return Math.min(diff, 300);
  }
  return undefined;
}

function getStoredToken(): string | null {
  try {
    return localStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveStoredToken(token: string): void {
  try {
    localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors
  }
}

function clearStoredToken(): void {
  try {
    localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

export function getStoredGuestSessionToken(): string | null {
  try {
    return localStorage.getItem(GUEST_SESSION_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveStoredGuestSessionToken(token: string): void {
  try {
    if (token.trim()) {
      localStorage.setItem(GUEST_SESSION_TOKEN_STORAGE_KEY, token.trim());
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function clearStoredGuestSessionToken(): void {
  try {
    localStorage.removeItem(GUEST_SESSION_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

export function resetClientSessionToken(includeGuestToken = false): void {
  clearStoredToken();
  if (includeGuestToken) {
    clearStoredGuestSessionToken();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

let inFlightSessionRefresh: Promise<SessionBootstrapResponse> | null = null;

async function refreshSessionCleanly(): Promise<SessionBootstrapResponse> {
  if (!inFlightSessionRefresh) {
    inFlightSessionRefresh = (async () => {
      clearStoredToken();
      return bootstrapSession();
    })().finally(() => {
      inFlightSessionRefresh = null;
    });
  }
  return inFlightSessionRefresh;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  config: {
    allowSessionRetry?: boolean;
    maxNetworkRetries?: number;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isUserActionPost = method === 'POST' && url !== '/api/session';
  const {
    allowSessionRetry = url !== '/api/session',
    maxNetworkRetries = isUserActionPost ? 0 : 1,
    timeoutMs = url.startsWith('/api/chat') || url.startsWith('/api/smart-import') ? 50_000 : 15_000,
  } = config;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxNetworkRetries; attempt++) {
    const token = getStoredToken();
    const bearerToken = await getActiveAuthBearerToken();
    const headers = new Headers(options.headers);
    headers.set('Content-Type', 'application/json');
    if (token) {
      headers.set('X-Nisab-Session', token);
    }
    if (bearerToken) {
      headers.set('Authorization', `Bearer ${bearerToken}`);
    }

    try {
      const res = await fetchWithTimeout(
        url,
        {
          ...options,
          headers,
          credentials: 'include',
        },
        timeoutMs
      );

      // Transparent guest session recovery only when not explicitly denied account auth
      if (res.status === 401 && allowSessionRetry && !bearerToken) {
        await refreshSessionCleanly();
        return apiRequest<T>(url, options, {
          allowSessionRetry: false,
          maxNetworkRetries,
          timeoutMs,
        });
      }

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        if ([502, 503, 504].includes(res.status) && attempt < maxNetworkRetries) {
          await sleep(800 * (attempt + 1));
          continue;
        }
        throw new ApiClientError(
          'تعذر الوصول إلى خادم التحليل حالياً. تأكد من تشغيل الخدمة ثم أعد المحاولة.',
          {
            status: res.status,
            errorCode: 'SERVICE_UNAVAILABLE',
            retryable: true,
          }
        );
      }

      const data = await res.json();

      if (data && typeof data.sessionToken === 'string' && data.sessionToken.trim()) {
        saveStoredToken(data.sessionToken);
        if (!bearerToken && !data.authenticatedUser && !data.user) {
          saveStoredGuestSessionToken(data.sessionToken);
        }
      }

      if (!res.ok) {
        if ([502, 503, 504].includes(res.status) && attempt < maxNetworkRetries) {
          await sleep(800 * (attempt + 1));
          continue;
        }

        const headerRetryAfter = parseRetryAfterHeaderSeconds(res.headers.get('Retry-After'));
        const bodyRetryAfter =
          typeof data?.retryAfterSeconds === 'number' && Number.isFinite(data.retryAfterSeconds)
            ? data.retryAfterSeconds
            : undefined;
        const retryAfterSeconds = bodyRetryAfter ?? headerRetryAfter;
        const errorCode = typeof data?.errorCode === 'string' ? data.errorCode : undefined;
        const retryable =
          typeof data?.retryable === 'boolean'
            ? data.retryable
            : res.status === 429 || res.status >= 500;

        const safeMessage =
          typeof data?.error === 'string' && data.error.trim().length > 0
            ? data.error.trim()
            : res.status === 429
              ? 'الخدمة تشهد ضغطاً مؤقتاً حالياً. تم الحفاظ على رسالتك، يمكنك إعادة المحاولة بعد لحظات.'
              : 'تعذر إتمام الطلب مؤقتاً. تم الحفاظ على بياناتك ويمكنك المحاولة مجدداً.';

        throw new ApiClientError(safeMessage, {
          status: res.status,
          errorCode,
          retryable,
          retryAfterSeconds,
        });
      }

      return data as T;
    } catch (err: unknown) {
      lastError = err;
      const isAbortOrNetwork =
        (err instanceof DOMException && err.name === 'AbortError') ||
        err instanceof TypeError ||
        (err instanceof Error &&
          (err.message.includes('Failed to fetch') ||
            err.message.includes('NetworkError') ||
            err.message.includes('Load failed')));

      if (isAbortOrNetwork && attempt < maxNetworkRetries) {
        await sleep(900 * (attempt + 1));
        continue;
      }

      if (err instanceof ApiClientError) {
        throw err;
      }

      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiClientError(
          'استغرق الاتصال وقتاً أطول من المعتاد وانتهت مهلة الاستجابة. تم الحفاظ على رسالتك، اضغط إعادة المحاولة.',
          {
            status: 504,
            errorCode: 'TIMEOUT',
            retryable: true,
          }
        );
      }

      if (isAbortOrNetwork) {
        throw new ApiClientError(
          'انقطع الاتصال بالشبكة مؤقتاً. تم الحفاظ على رسالتك وجلستك؛ تحقق من الإنترنت ثم اضغط إعادة المحاولة.',
          {
            status: 0,
            errorCode: 'NETWORK_ERROR',
            retryable: true,
          }
        );
      }

      throw err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new ApiClientError('حدث خطأ غير متوقع أثناء التواصل مع الخادم.', { retryable: true });
}

export async function bootstrapSession(): Promise<SessionBootstrapResponse> {
  const data = await apiRequest<SessionBootstrapResponse>(
    '/api/session',
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
    { allowSessionRetry: false, maxNetworkRetries: 2 }
  );
  if (data.sessionToken) {
    saveStoredToken(data.sessionToken);
    if (!data.authenticatedUser) {
      saveStoredGuestSessionToken(data.sessionToken);
    }
  }
  return data;
}

export async function fetchAuthConfig(): Promise<AuthCapabilities> {
  return apiRequest<AuthCapabilities>(
    '/api/auth/config',
    { method: 'GET' },
    { allowSessionRetry: false, maxNetworkRetries: 1, timeoutMs: 8_000 }
  );
}

export async function fetchAuthenticatedWorkspace(): Promise<AccountWorkspaceResponse> {
  const guestToken = getStoredGuestSessionToken();
  const extraHeaders: Record<string, string> = {};
  if (guestToken) {
    extraHeaders['X-Nisab-Guest-Session'] = guestToken;
  }
  return apiRequest<AccountWorkspaceResponse>(
    '/api/account/workspace',
    {
      method: 'GET',
      headers: extraHeaders,
    },
    { allowSessionRetry: false, maxNetworkRetries: 1 }
  );
}

export async function transferGuestSessionOnServer(params?: {
  storeName?: string;
  fallbackDiagnostic?: DiagnosticSessionRecord | null;
}): Promise<GuestTransferResponse> {
  const guestToken = getStoredGuestSessionToken() ?? getStoredToken();
  const extraHeaders: Record<string, string> = {};
  if (guestToken) {
    extraHeaders['X-Nisab-Guest-Session'] = guestToken;
  }
  const response = await apiRequest<GuestTransferResponse>(
    '/api/auth/transfer-guest',
    {
      method: 'POST',
      headers: extraHeaders,
      body: JSON.stringify({
        ...(guestToken ? { guestSessionToken: guestToken } : {}),
        ...(params?.storeName?.trim() ? { storeName: params.storeName.trim() } : {}),
        ...(params?.fallbackDiagnostic
          ? { fallbackDiagnostic: params.fallbackDiagnostic }
          : {}),
      }),
    },
    { allowSessionRetry: false, maxNetworkRetries: 0 }
  );
  clearStoredGuestSessionToken();
  if (response.sessionToken) {
    saveStoredToken(response.sessionToken);
  }
  return response;
}

export async function deleteAccountDiagnosticOnServer(entryId: string): Promise<{
  deleted: boolean;
  diagnostics: UserAccountDiagnosticPayload[];
  activeDiagnosticId: string | null;
}> {
  return apiRequest<{
    deleted: boolean;
    diagnostics: UserAccountDiagnosticPayload[];
    activeDiagnosticId: string | null;
  }>(
    `/api/account/diagnostics/${encodeURIComponent(entryId)}`,
    { method: 'DELETE' },
    { allowSessionRetry: false, maxNetworkRetries: 0 }
  );
}

export async function logoutOnServer(): Promise<{
  loggedOut: boolean;
  sessionId: string;
  sessionToken?: string;
}> {
  clearInMemoryAccountBearerToken();
  resetClientSessionToken(true);
  const res = await apiRequest<{
    loggedOut: boolean;
    sessionId: string;
    sessionToken?: string;
  }>(
    '/api/auth/logout',
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
    { allowSessionRetry: false, maxNetworkRetries: 0 }
  );
  if (res.sessionToken) {
    saveStoredToken(res.sessionToken);
    saveStoredGuestSessionToken(res.sessionToken);
  }
  return res;
}

export async function saveDiagnosticDraftToServer(
  stepIndex: number,
  answers: NisabDiagnosticAnswers
): Promise<{ draft: DiagnosticDraftPayload }> {
  return apiRequest<{ draft: DiagnosticDraftPayload }>('/api/diagnostics/draft', {
    method: 'PUT',
    body: JSON.stringify({ stepIndex, answers }),
  });
}

export async function analyzeWizardStepOnServer(params: {
  stepIndex: number;
  answers: NisabDiagnosticAnswers;
  stepNoteAr?: string;
  resolvedClarifications?: ResolvedClarificationRecord[];
}): Promise<{
  draft: DiagnosticDraftPayload;
  integrity: DataIntegrityReport;
  aiAnalysis: WizardStepAiAnalysisResult;
}> {
  return apiRequest<{
    draft: DiagnosticDraftPayload;
    integrity: DataIntegrityReport;
    aiAnalysis: WizardStepAiAnalysisResult;
  }>(
    '/api/diagnostics/step-analyze',
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
    { timeoutMs: 40_000 }
  );
}

export async function saveDiagnosticToServer(
  answers: NisabDiagnosticAnswers,
  periodLabelOrOptions?:
    | string
    | {
        periodLabel?: string;
        originalAnswersSnapshot?: NisabDiagnosticAnswers;
        resolvedClarifications?: ResolvedClarificationRecord[];
      }
): Promise<{
  store: BackendStoreRecord;
  diagnostic: DiagnosticSessionRecord;
  financialPeriods?: FinancialPeriodInput[];
  supabaseSynced?: boolean;
}> {
  const opts =
    typeof periodLabelOrOptions === 'string'
      ? { periodLabel: periodLabelOrOptions }
      : (periodLabelOrOptions ?? {});
  return apiRequest<{
    store: BackendStoreRecord;
    diagnostic: DiagnosticSessionRecord;
    financialPeriods?: FinancialPeriodInput[];
    supabaseSynced?: boolean;
  }>('/api/diagnostics', {
    method: 'POST',
    body: JSON.stringify({
      answers,
      ...(opts.periodLabel ? { periodLabel: opts.periodLabel } : {}),
      ...(opts.originalAnswersSnapshot
        ? { originalAnswersSnapshot: opts.originalAnswersSnapshot }
        : {}),
      ...(opts.resolvedClarifications && opts.resolvedClarifications.length > 0
        ? { resolvedClarifications: opts.resolvedClarifications }
        : {}),
    }),
  });
}

export async function analyzeFinancialPeriodsOnServer(
  answers: NisabDiagnosticAnswers,
  previousPeriod?: FinancialPeriodInput | null
): Promise<{
  financialReport: FinancialAnalysisReport;
}> {
  return apiRequest<{
    financialReport: FinancialAnalysisReport;
  }>('/api/financial-analysis', {
    method: 'POST',
    body: JSON.stringify({
      answers,
      ...(previousPeriod ? { previousPeriod } : {}),
    }),
  });
}

export interface ChatTurnResponse {
  sessionToken?: string;
  userMessage: BackendChatMessage;
  assistantMessage: BackendChatMessage;
  conversationalDiagnostic?: ConversationalDiagnosticState;
  diagnostic?: DiagnosticSessionRecord;
  model: string;
}

export async function sendChatMessageToServer(
  message: string,
  diagnosticAnswers?: NisabDiagnosticAnswers | null,
  isDemoMode = false
): Promise<ChatTurnResponse> {
  return apiRequest<ChatTurnResponse>('/api/chat', {
    method: 'POST',
    body: JSON.stringify({
      message,
      isDemoMode,
      ...(!isDemoMode && diagnosticAnswers ? { diagnosticAnswers } : {}),
    }),
  });
}

function generateClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `req_${crypto.randomUUID()}`;
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function fetchChatHistoryFromServer(): Promise<{
  sessionToken?: string;
  chatMessages: BackendChatMessage[];
  conversationalDiagnostic?: ConversationalDiagnosticState;
}> {
  return apiRequest<{
    sessionToken?: string;
    chatMessages: BackendChatMessage[];
    conversationalDiagnostic?: ConversationalDiagnosticState;
  }>('/api/chat', { method: 'GET' });
}

export async function consumeChatSseStream(params: {
  body: ReadableStream<Uint8Array>;
  onDelta: (accumulatedText: string) => void;
  onSessionToken?: (token: string) => void;
  onActivity?: () => void;
  signal?: AbortSignal;
}): Promise<ChatTurnResponse> {
  const { body, onDelta, onSessionToken, onActivity, signal } = params;
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');

  let buffer = '';
  let accumulated = '';
  let finalPayload: ChatTurnResponse | null = null;
  let finalError: ApiClientError | null = null;
  let finalEventHandled = false;

  const normalizeBuffer = (isFinal: boolean) => {
    buffer = buffer.replace(/\r\n/g, '\n');
    buffer = isFinal ? buffer.replace(/\r/g, '\n') : buffer.replace(/\r(?!$)/g, '\n');
  };

  const processRawEventBlock = (rawEvent: string) => {
    if (!rawEvent) return;
    const lines = rawEvent.split('\n');
    const dataLines: string[] = [];

    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('data:')) {
        const afterColon = line.slice(5);
        dataLines.push(afterColon.startsWith(' ') ? afterColon.slice(1) : afterColon);
      }
    }

    if (dataLines.length === 0) return;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
    } catch {
      return;
    }

    if (parsed.type === 'delta' && typeof parsed.text === 'string') {
      if (finalEventHandled) return;
      accumulated += parsed.text;
      onDelta(accumulated);
    } else if (parsed.type === 'done' && parsed.payload && typeof parsed.payload === 'object') {
      if (finalEventHandled) return;
      finalEventHandled = true;
      finalPayload = parsed.payload as ChatTurnResponse;
      if (
        typeof finalPayload.sessionToken === 'string' &&
        finalPayload.sessionToken.trim()
      ) {
        onSessionToken?.(finalPayload.sessionToken);
      }
    } else if (parsed.type === 'error') {
      if (finalEventHandled) return;
      finalEventHandled = true;
      finalError = new ApiClientError(
        typeof parsed.error === 'string' && parsed.error.trim()
          ? parsed.error.trim()
          : 'تعذر إتمام الرد مؤقتاً. تم الحفاظ على رسالتك.',
        {
          status: typeof parsed.status === 'number' ? parsed.status : 503,
          errorCode: typeof parsed.errorCode === 'string' ? parsed.errorCode : undefined,
          retryable: typeof parsed.retryable === 'boolean' ? parsed.retryable : true,
          retryAfterSeconds:
            typeof parsed.retryAfterSeconds === 'number'
              ? parsed.retryAfterSeconds
              : undefined,
        }
      );
    }
  };

  const drainCompleteEvents = () => {
    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const rawEvent = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      processRawEventBlock(rawEvent);
      boundary = buffer.indexOf('\n\n');
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      onActivity?.();
      buffer += decoder.decode(value, { stream: true });
      normalizeBuffer(false);
      drainCompleteEvents();
      if (finalError) {
        break;
      }
    }

    normalizeBuffer(true);
    drainCompleteEvents();
    if (!finalError && buffer.trim().length > 0) {
      processRawEventBlock(buffer);
      buffer = '';
    }

    if (finalError) {
      throw finalError;
    }

    if (finalPayload) {
      return finalPayload;
    }

    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    throw new ApiClientError(
      'انقطع البث قبل اكتمال الرد. تم الحفاظ على رسالتك — يمكنك إعادة المحاولة.',
      {
        status: 503,
        errorCode: 'STREAM_INCOMPLETE',
        retryable: true,
      }
    );
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore already released lock
    }
  }
}

export function matchPersistedChatTurnRecovery(params: {
  chatMessages: BackendChatMessage[];
  message: string;
  clientRequestId: string;
  requestStartedMs: number;
  knownMessageIds?: ReadonlySet<string>;
}): { userMessage: BackendChatMessage; assistantMessage: BackendChatMessage } | null {
  const { chatMessages, message, clientRequestId, requestStartedMs, knownMessageIds } = params;
  const trimmedMsg = message.trim();

  for (let i = chatMessages.length - 1; i >= 1; i--) {
    const assistant = chatMessages[i];
    const user = chatMessages[i - 1];
    if (assistant.role !== 'assistant' || user.role !== 'user') continue;
    if (!assistant.content || !assistant.content.trim()) continue;
    if (knownMessageIds && (knownMessageIds.has(assistant.id) || knownMessageIds.has(user.id))) {
      continue;
    }

    if (
      assistant.clientRequestId === clientRequestId &&
      user.clientRequestId === clientRequestId
    ) {
      return { userMessage: user, assistantMessage: assistant };
    }

    const userTs = Date.parse(user.createdAt);
    if (
      user.content.trim() === trimmedMsg &&
      Number.isFinite(userTs) &&
      userTs >= requestStartedMs - 5_000
    ) {
      return { userMessage: user, assistantMessage: assistant };
    }
  }

  return null;
}

export async function recoverPersistedChatTurn(params: {
  message: string;
  clientRequestId: string;
  requestStartedMs: number;
  knownMessageIds?: ReadonlySet<string>;
}): Promise<ChatTurnResponse | null> {
  await sleep(250);
  const history = await fetchChatHistoryFromServer();
  const matched = matchPersistedChatTurnRecovery({
    chatMessages: history.chatMessages ?? [],
    message: params.message,
    clientRequestId: params.clientRequestId,
    requestStartedMs: params.requestStartedMs,
    knownMessageIds: params.knownMessageIds,
  });
  if (!matched) return null;

  return {
    ...(history.sessionToken ? { sessionToken: history.sessionToken } : {}),
    userMessage: matched.userMessage,
    assistantMessage: matched.assistantMessage,
    ...(history.conversationalDiagnostic
      ? { conversationalDiagnostic: history.conversationalDiagnostic }
      : {}),
    model: matched.assistantMessage.model ?? 'gemini-3.1-flash-lite',
  };
}

export async function sendChatMessageStreamToServer(params: {
  message: string;
  diagnosticAnswers?: NisabDiagnosticAnswers | null;
  isDemoMode?: boolean;
  knownMessageIds?: ReadonlySet<string>;
  clientRequestId?: string;
  onDelta: (accumulatedText: string) => void;
  signal?: AbortSignal;
}): Promise<ChatTurnResponse> {
  const {
    message,
    diagnosticAnswers,
    isDemoMode = false,
    knownMessageIds,
    clientRequestId = generateClientRequestId(),
    onDelta,
    signal,
  } = params;

  const requestStartedMs = Date.now();

  const performStreamFetch = async (allowSessionRetry: boolean): Promise<ChatTurnResponse> => {
    const controller = new AbortController();
    let idleTimeoutId: number | null = null;
    const maxTimeoutId = window.setTimeout(() => controller.abort(), 75_000);

    const resetIdleWatchdog = () => {
      if (idleTimeoutId !== null) {
        window.clearTimeout(idleTimeoutId);
      }
      idleTimeoutId = window.setTimeout(() => controller.abort(), 35_000);
    };
    resetIdleWatchdog();

    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        if (idleTimeoutId !== null) window.clearTimeout(idleTimeoutId);
        window.clearTimeout(maxTimeoutId);
        throw new DOMException('Aborted', 'AbortError');
      }
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const token = getStoredToken();
      const bearerToken = await getActiveAuthBearerToken();
      const headers = new Headers({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      });
      if (token) {
        headers.set('X-Nisab-Session', token);
      }
      if (bearerToken) {
        headers.set('Authorization', `Bearer ${bearerToken}`);
      }

      const res = await fetch('/api/chat/stream', {
        method: 'POST',
        headers,
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          message,
          isDemoMode,
          clientRequestId,
          ...(!isDemoMode && diagnosticAnswers ? { diagnosticAnswers } : {}),
        }),
      });

      if (res.status === 401 && allowSessionRetry && !bearerToken) {
        await refreshSessionCleanly();
        return performStreamFetch(false);
      }

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (data && typeof data.sessionToken === 'string' && data.sessionToken.trim()) {
          saveStoredToken(data.sessionToken);
        }
        if (!res.ok) {
          throw new ApiClientError(
            typeof data?.error === 'string' && data.error.trim()
              ? data.error.trim()
              : 'تعذر إتمام الطلب مؤقتاً. تم الحفاظ على رسالتك ويمكنك المحاولة مجدداً.',
            {
              status: res.status,
              errorCode: typeof data?.errorCode === 'string' ? data.errorCode : undefined,
              retryable:
                typeof data?.retryable === 'boolean'
                  ? data.retryable
                  : res.status === 429 || res.status >= 500,
              retryAfterSeconds:
                typeof data?.retryAfterSeconds === 'number'
                  ? data.retryAfterSeconds
                  : parseRetryAfterHeaderSeconds(res.headers.get('Retry-After')),
            }
          );
        }
        return data as ChatTurnResponse;
      }

      if (!res.ok || !res.body) {
        throw new ApiClientError(
          'تعذر الوصول إلى خادم التحليل حالياً. تم الحفاظ على رسالتك، اضغط إعادة المحاولة.',
          {
            status: res.status,
            errorCode: 'SERVICE_UNAVAILABLE',
            retryable: true,
          }
        );
      }

      resetIdleWatchdog();
      return await consumeChatSseStream({
        body: res.body,
        onDelta,
        onSessionToken: saveStoredToken,
        onActivity: resetIdleWatchdog,
        signal,
      });
    } catch (err: unknown) {
      if (err instanceof ApiClientError) {
        if (
          err.errorCode === 'STREAM_INCOMPLETE' &&
          !isDemoMode &&
          !signal?.aborted
        ) {
          try {
            const recovered = await recoverPersistedChatTurn({
              message,
              clientRequestId,
              requestStartedMs,
              knownMessageIds,
            });
            if (recovered) {
              onDelta(recovered.assistantMessage.content);
              return recovered;
            }
          } catch {
            // Fall through to original STREAM_INCOMPLETE error
          }
        }
        throw err;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (signal?.aborted) {
          throw err;
        }
        throw new ApiClientError(
          'استغرق الاتصال وقتاً أطول من المعتاد وانتهت مهلة الاستجابة. تم الحفاظ على رسالتك، اضغط إعادة المحاولة.',
          {
            status: 504,
            errorCode: 'TIMEOUT',
            retryable: true,
          }
        );
      }
      throw new ApiClientError(
        'انقطع الاتصال بالشبكة مؤقتاً. تم الحفاظ على رسالتك وجلستك؛ تحقق من الإنترنت ثم اضغط إعادة المحاولة.',
        {
          status: 0,
          errorCode: 'NETWORK_ERROR',
          retryable: true,
        }
      );
    } finally {
      if (idleTimeoutId !== null) {
        window.clearTimeout(idleTimeoutId);
      }
      window.clearTimeout(maxTimeoutId);
      if (signal) {
        signal.removeEventListener('abort', onExternalAbort);
      }
    }
  };

  return performStreamFetch(true);
}

export async function clearChatHistoryOnServer(): Promise<void> {
  await apiRequest<{ cleared: boolean }>('/api/chat', {
    method: 'DELETE',
  });
}

export async function savePlanProgressToServer(
  completedDays: number[]
): Promise<{ completedDays: number[] }> {
  return apiRequest<{ completedDays: number[] }>('/api/plan', {
    method: 'PUT',
    body: JSON.stringify({ completedDays }),
  });
}

export async function smartImportFinancialText(rawText: string): Promise<{
  extracted: SmartImportExtractedData;
  model: string;
}> {
  return apiRequest<{
    extracted: SmartImportExtractedData;
    model: string;
  }>('/api/smart-import', {
    method: 'POST',
    body: JSON.stringify({ rawText }),
  });
}

export async function resolveClarificationOnServer(
  resolution: ClarificationResolutionInput
): Promise<{
  diagnostic: DiagnosticSessionRecord;
  conversationalDiagnostic?: ConversationalDiagnosticState;
  supabaseSynced?: boolean;
}> {
  return apiRequest<{
    diagnostic: DiagnosticSessionRecord;
    conversationalDiagnostic?: ConversationalDiagnosticState;
    supabaseSynced?: boolean;
  }>('/api/diagnostics/clarify', {
    method: 'POST',
    body: JSON.stringify(resolution),
  });
}

export async function interpretDiagnosticWithAiOnServer(params: {
  answers: NisabDiagnosticAnswers;
  unitInput?: UnitEconomicsInput | null;
}): Promise<AiStructuredDiagnosticInterpretation & { modelUsed?: string }> {
  const res = await apiRequest<
    (AiStructuredDiagnosticInterpretation & {
      status?: 'ready' | 'quota_exceeded' | 'error';
      modelUsed?: string;
      error?: string;
      errorCode?: string;
      retryable?: boolean;
      retryAfterSeconds?: number;
    })
  >(
    '/api/diagnostics/ai-interpret',
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
    { timeoutMs: 45_000, maxNetworkRetries: 0 }
  );

  if (res.status === 'quota_exceeded' || res.status === 'error') {
    throw new ApiClientError(
      res.error ??
        'توصيات الذكاء الاصطناعي غير متاحة مؤقتاً حالياً، بينما تستمر الحسابات المالية بالعمل بشكل كامل.',
      {
        status: res.status === 'quota_exceeded' ? 429 : 503,
        errorCode: res.errorCode ?? (res.status === 'quota_exceeded' ? 'AI_QUOTA_EXCEEDED' : 'AI_TEMPORARY_UNAVAILABLE'),
        retryable: res.retryable ?? true,
        retryAfterSeconds: res.retryAfterSeconds,
      }
    );
  }

  return res;
}

export type OtpVerificationPurpose =
  | 'email_verify'
  | 'forgot_password'
  | 'google_verify';

export interface OtpRequestResponse {
  sent: boolean;
  email: string;
  deliveryMode: 'email';
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
}

export class OtpApiError extends Error {
  status: number;
  retryAfterSeconds?: number;
  attemptsRemaining?: number;
  maxAttempts?: number;
  lockedOut?: boolean;

  constructor(
    message: string,
    meta: {
      status: number;
      retryAfterSeconds?: number;
      attemptsRemaining?: number;
      maxAttempts?: number;
      lockedOut?: boolean;
    }
  ) {
    super(message);
    this.name = 'OtpApiError';
    this.status = meta.status;
    this.retryAfterSeconds = meta.retryAfterSeconds;
    this.attemptsRemaining = meta.attemptsRemaining;
    this.maxAttempts = meta.maxAttempts;
    this.lockedOut = meta.lockedOut;
  }
}

export async function requestForgotPasswordOtp(
  email: string,
  purpose: OtpVerificationPurpose = 'forgot_password'
): Promise<OtpRequestResponse> {
  let response: Response;
  try {
    response = await fetch('/api/auth/forgot-password/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, purpose }),
    });
  } catch {
    throw new OtpApiError(
      'تعذر الاتصال بخادم التحقق حالياً. تأكد من اتصالك بالإنترنت وحاول مجدداً — بيانات جلستك محفوظة بأمان.',
      { status: 0 }
    );
  }

  const data = (await response.json().catch(() => ({}))) as Partial<OtpRequestResponse> & {
    error?: string;
    retryAfterSeconds?: number;
    resendCooldownSeconds?: number;
    maxAttempts?: number;
  };

  if (!response.ok || !data.sent || !data.email) {
    throw new OtpApiError(data.error || 'تعذر إرسال رمز التحقق إلى بريدك الإلكتروني.', {
      status: response.status,
      retryAfterSeconds: data.retryAfterSeconds ?? data.resendCooldownSeconds,
      maxAttempts: data.maxAttempts,
    });
  }

  return {
    sent: true,
    email: data.email,
    deliveryMode: 'email',
    expiresInSeconds: data.expiresInSeconds ?? 600,
    resendCooldownSeconds: data.resendCooldownSeconds ?? 30,
    maxAttempts: data.maxAttempts ?? 5,
  };
}

export async function verifyForgotPasswordOtp(params: {
  email: string;
  code?: string;
  token?: string;
}): Promise<{
  verified: boolean;
  email: string;
  recoveryGrantToken?: string;
}> {
  let response: Response;
  try {
    response = await fetch('/api/auth/forgot-password/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new OtpApiError(
      'تعذر الاتصال بخادم التحقق حالياً. تأكد من اتصالك بالإنترنت وحاول مجدداً — بيانات جلستك محفوظة بأمان.',
      { status: 0 }
    );
  }

  const data = (await response.json().catch(() => ({}))) as {
    verified?: boolean;
    email?: string;
    recoveryGrantToken?: string;
    error?: string;
    attemptsRemaining?: number;
    maxAttempts?: number;
    lockedOut?: boolean;
    retryAfterSeconds?: number;
  };

  if (!response.ok || !data.verified || !data.email) {
    throw new OtpApiError(data.error || 'رمز التحقق غير صحيح أو انتهت صلاحيته.', {
      status: response.status,
      retryAfterSeconds: data.retryAfterSeconds,
      attemptsRemaining: data.attemptsRemaining,
      maxAttempts: data.maxAttempts,
      lockedOut: data.lockedOut,
    });
  }

  return {
    verified: true,
    email: data.email,
    ...(data.recoveryGrantToken ? { recoveryGrantToken: data.recoveryGrantToken } : {}),
  };
}

export interface LocalEmailAuthResponse {
  status: 'authenticated' | 'pending_email_verification';
  bearerToken?: string;
  sessionToken?: string;
  sessionId?: string;
  email?: string;
  message?: string;
  user?: AuthenticatedUserPayload;
  diagnostics?: UserAccountDiagnosticPayload[];
  activeDiagnosticId?: string | null;
  diagnosticDraft?: DiagnosticDraftPayload | null;
  conversationalDiagnostic?: ConversationalDiagnosticState | null;
  financialPeriods?: FinancialPeriodInput[];
  chatMessages?: BackendChatMessage[];
  completedDays?: number[];
  eligibleGuestSession?: EligibleGuestSessionSummary;
}

export async function fetchLocalEmailSessionOnServer(): Promise<{
  authenticated: boolean;
  bearerToken?: string;
  user?: AuthenticatedUserPayload;
}> {
  const res = await apiRequest<{
    authenticated: boolean;
    bearerToken?: string;
    user?: AuthenticatedUserPayload;
  }>(
    '/api/auth/email/session',
    { method: 'GET' },
    { allowSessionRetry: false, maxNetworkRetries: 0, timeoutMs: 8_000 }
  );
  if (res.authenticated && res.bearerToken) {
    setInMemoryAccountBearerToken(res.bearerToken);
  }
  return res;
}

export async function registerLocalEmailOnServer(input: {
  email: string;
  password: string;
  storeName?: string;
}): Promise<LocalEmailAuthResponse> {
  const res = await apiRequest<LocalEmailAuthResponse>(
    '/api/auth/email/register',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    { allowSessionRetry: false, maxNetworkRetries: 0 }
  );
  if (res.status === 'authenticated' && res.bearerToken) {
    setInMemoryAccountBearerToken(res.bearerToken);
  }
  return res;
}

export async function loginLocalEmailOnServer(input: {
  email: string;
  password: string;
}): Promise<LocalEmailAuthResponse> {
  const res = await apiRequest<LocalEmailAuthResponse>(
    '/api/auth/email/login',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    { allowSessionRetry: false, maxNetworkRetries: 0 }
  );
  if (res.status === 'authenticated' && res.bearerToken) {
    setInMemoryAccountBearerToken(res.bearerToken);
  }
  return res;
}

export async function verifyLocalEmailOtpOnServer(input: {
  email: string;
  code?: string;
  token?: string;
}): Promise<LocalEmailAuthResponse> {
  const res = await apiRequest<LocalEmailAuthResponse>(
    '/api/auth/email/verify-otp',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    { allowSessionRetry: false, maxNetworkRetries: 0 }
  );
  if (res.status === 'authenticated' && res.bearerToken) {
    setInMemoryAccountBearerToken(res.bearerToken);
  }
  return res;
}

export async function resetLocalPasswordOnServer(input: {
  email: string;
  code?: string;
  recoveryGrantToken?: string;
  newPassword: string;
}): Promise<LocalEmailAuthResponse> {
  const res = await apiRequest<LocalEmailAuthResponse>(
    '/api/auth/email/reset-password',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    { allowSessionRetry: false, maxNetworkRetries: 0 }
  );
  if (res.status === 'authenticated' && res.bearerToken) {
    setInMemoryAccountBearerToken(res.bearerToken);
  }
  return res;
}




