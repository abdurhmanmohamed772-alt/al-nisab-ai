/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import { createInitialConversationalState } from '../src/core/nisab/conversationalDiagnostic';
import type { ConversationSummaryState } from './conversationManager';
import {
  AiDiagnosticFinding,
  ConversationalDiagnosticStage,
  ConversationalDiagnosticState,
  DiagnosticSessionRecord,
  FinancialPeriodInput,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  ResolvedClarificationRecord,
} from '../src/core/nisab/types';

export interface SessionRecord {
  sessionId: string;
  tokenHash: string;
  ownerUserId?: string | null;
  claimedAt?: string | null;
  createdAt: string;
  lastActiveAt: string;
}

export interface StoreRecord {
  storeId: string;
  sessionId: string;
  storeName: string;
  sector: NisabDiagnosticAnswers['q1BusinessProfile']['sector'];
  primaryChannel: NisabDiagnosticAnswers['q1BusinessProfile']['primaryChannel'];
  createdAt: string;
  updatedAt: string;
}

export interface AgentMemoryRecord {
  memoryId: string;
  sessionId: string;
  storeId: string;
  maturityScore: number;
  maturityTierId: string;
  maturityTierLabelAr: string;
  dataCompletenessPercent: number;
  calculatedFacts: NisabAnalysisResult['financialSnapshot']['calculatedFacts'];
  estimates: NisabAnalysisResult['financialSnapshot']['estimates'];
  missingFields: string[];
  topTwoProblems: NisabAnalysisResult['topTwoProblems'];
  updatedAt: string;
}

export interface ChatSourceLink {
  title: string;
  url: string;
}

export interface PersistedChatMessage {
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

export interface AuditLogEntry {
  id: string;
  sessionId: string;
  action:
    | 'session_created'
    | 'diagnostic_draft_saved'
    | 'diagnostic_saved'
    | 'clarification_resolved'
    | 'diagnostic_cleared'
    | 'chat_message_saved'
    | 'chat_cleared'
    | 'plan_progress_saved'
    | 'guest_claimed';
  details?: string;
  createdAt: string;
}

export interface DiagnosticDraftRecord {
  sessionId: string;
  stepIndex: number;
  answers: NisabDiagnosticAnswers;
  updatedAt: string;
}

export interface PlanProgressRecord {
  sessionId: string;
  completedDays: number[];
  updatedAt: string;
}

export interface UserAccountDiagnosticEntry {
  id: string;
  userId: string;
  sourceSessionId: string;
  storeName: string;
  sector: NisabDiagnosticAnswers['q1BusinessProfile']['sector'];
  maturityScore: number | null;
  record: DiagnosticSessionRecord;
  createdAt: string;
  updatedAt: string;
}

export interface UserAccountWorkspaceRecord {
  userId: string;
  email: string;
  storeName: string;
  authProvider: 'email' | 'google';
  emailVerified: boolean;
  activeDiagnosticId: string | null;
  diagnostics: UserAccountDiagnosticEntry[];
  diagnosticDraft: DiagnosticDraftRecord | null;
  conversationalDiagnostic: ConversationalDiagnosticState | null;
  conversationSummary: ConversationSummaryState | null;
  financialPeriods: FinancialPeriodInput[];
  chatMessages: PersistedChatMessage[];
  completedDays: number[];
  claimedGuestSessionIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface GuestClaimRecord {
  claimedByUserId: string;
  claimedAt: string;
}

export interface EmailAuthCredentialRecord {
  userId: string;
  email: string;
  storeName: string;
  passwordSaltHex: string;
  passwordHashHex: string;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

interface NisabDatabaseSchema {
  version: 2 | 3 | 4;
  sessions: Record<string, SessionRecord>;
  stores: Record<string, StoreRecord>;
  diagnostics: Record<string, DiagnosticSessionRecord>;
  diagnosticDrafts: Record<string, DiagnosticDraftRecord>;
  diagnosticHistory: Record<string, DiagnosticSessionRecord[]>;
  conversationalDiagnostics: Record<string, ConversationalDiagnosticState>;
  conversationSummaries?: Record<string, ConversationSummaryState>;
  financialPeriods: Record<string, FinancialPeriodInput[]>;
  agentMemory: Record<string, AgentMemoryRecord>;
  chatMessages: Record<string, PersistedChatMessage[]>;
  planProgress: Record<string, PlanProgressRecord>;
  auditLogs: Record<string, AuditLogEntry[]>;
  userAccounts?: Record<string, UserAccountWorkspaceRecord>;
  claimedGuestSessions?: Record<string, GuestClaimRecord>;
  emailCredentials?: Record<string, EmailAuthCredentialRecord>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'nisab-db.json');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCH_THROTTLE_MS = 5 * 60 * 1000;
const MAX_HISTORY_PER_SESSION = 20;
const MAX_AUDIT_LOGS_PER_SESSION = 100;

const EMPTY_DB: NisabDatabaseSchema = {
  version: 4,
  sessions: {},
  stores: {},
  diagnostics: {},
  diagnosticDrafts: {},
  diagnosticHistory: {},
  conversationalDiagnostics: {},
  conversationSummaries: {},
  financialPeriods: {},
  agentMemory: {},
  chatMessages: {},
  planProgress: {},
  auditLogs: {},
  userAccounts: {},
  claimedGuestSessions: {},
  emailCredentials: {},
};

let cachedDb: NisabDatabaseSchema | null = null;
let activeWritePromise: Promise<void> | null = null;
let queuedFlushPromise: Promise<void> | null = null;

function pruneExpiredSessions(db: NisabDatabaseSchema): boolean {
  const cutoff = Date.now() - SESSION_TTL_MS;
  let changed = false;
  for (const [sid, session] of Object.entries(db.sessions)) {
    const lastActiveMs = Date.parse(session.lastActiveAt || session.createdAt);
    if (Number.isFinite(lastActiveMs) && lastActiveMs < cutoff) {
      delete db.sessions[sid];
      delete db.stores[sid];
      delete db.diagnostics[sid];
      delete db.diagnosticDrafts[sid];
      delete db.diagnosticHistory[sid];
      delete db.conversationalDiagnostics[sid];
      delete db.conversationSummaries?.[sid];
      delete db.financialPeriods[sid];
      delete db.agentMemory[sid];
      delete db.chatMessages[sid];
      delete db.planProgress[sid];
      delete db.auditLogs[sid];
      changed = true;
    }
  }
  return changed;
}

function recordAuditEvent(
  db: NisabDatabaseSchema,
  sessionId: string,
  action: AuditLogEntry['action'],
  details?: string
): void {
  const list = db.auditLogs[sessionId] ?? [];
  list.push({
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    sessionId,
    action,
    ...(details ? { details } : {}),
    createdAt: new Date().toISOString(),
  });
  db.auditLogs[sessionId] = list.slice(-MAX_AUDIT_LOGS_PER_SESSION);
}

function ensureLoaded(): NisabDatabaseSchema {
  if (cachedDb) return cachedDb;

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<NisabDatabaseSchema>;
      cachedDb = {
        version: 4,
        sessions: parsed.sessions ?? {},
        stores: parsed.stores ?? {},
        diagnostics: parsed.diagnostics ?? {},
        diagnosticDrafts: parsed.diagnosticDrafts ?? {},
        diagnosticHistory: parsed.diagnosticHistory ?? {},
        conversationalDiagnostics: parsed.conversationalDiagnostics ?? {},
        conversationSummaries: parsed.conversationSummaries ?? {},
        financialPeriods: parsed.financialPeriods ?? {},
        agentMemory: parsed.agentMemory ?? {},
        chatMessages: parsed.chatMessages ?? {},
        planProgress: parsed.planProgress ?? {},
        auditLogs: parsed.auditLogs ?? {},
        userAccounts: parsed.userAccounts ?? {},
        claimedGuestSessions: parsed.claimedGuestSessions ?? {},
        emailCredentials: parsed.emailCredentials ?? {},
      };
      pruneExpiredSessions(cachedDb);
      return cachedDb;
    }
  } catch (err) {
    console.error('[Nisab DB] Failed to load existing DB file; preserving backup before reset:', err);
    try {
      if (fs.existsSync(DB_FILE)) {
        const corruptBackup = `${DB_FILE}.corrupt.${Date.now()}.bak`;
        fs.copyFileSync(DB_FILE, corruptBackup);
        console.warn(`[Nisab DB] Corrupt database backed up to ${path.basename(corruptBackup)}`);
      }
    } catch (backupErr) {
      console.error('[Nisab DB] Failed to back up corrupt DB file:', backupErr);
    }
  }

  cachedDb = structuredClone(EMPTY_DB);
  return cachedDb;
}

async function flushDbToDisk(): Promise<void> {
  const db = ensureLoaded();
  pruneExpiredSessions(db);
  const snapshot = JSON.stringify(db);
  if (!fs.existsSync(DATA_DIR)) {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
  }
  const tempFile = `${DB_FILE}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`;
  await fs.promises.writeFile(tempFile, snapshot, 'utf-8');
  await fs.promises.rename(tempFile, DB_FILE);
}

async function persistDb(): Promise<void> {
  if (!activeWritePromise) {
    const run = flushDbToDisk().finally(() => {
      activeWritePromise = null;
    });
    activeWritePromise = run.catch((err) => {
      console.error('[Nisab DB] Persist error (queue recovered for subsequent writes):', err);
    });
    await run;
    return;
  }

  if (!queuedFlushPromise) {
    const queued = activeWritePromise
      .catch(() => undefined)
      .then(() => {
        queuedFlushPromise = null;
        const run = flushDbToDisk().finally(() => {
          activeWritePromise = null;
        });
        activeWritePromise = run.catch((err) => {
          console.error('[Nisab DB] Persist error (queue recovered for subsequent writes):', err);
        });
        return run;
      });
    queuedFlushPromise = queued;
  }

  await queuedFlushPromise;
}

export async function saveSession(record: SessionRecord): Promise<void> {
  const db = ensureLoaded();
  db.sessions[record.sessionId] = record;
  recordAuditEvent(db, record.sessionId, 'session_created');
  await persistDb();
}

export function getSession(sessionId: string): SessionRecord | null {
  const db = ensureLoaded();
  return db.sessions[sessionId] ?? null;
}

export async function touchSession(sessionId: string): Promise<void> {
  const db = ensureLoaded();
  const existing = db.sessions[sessionId];
  if (!existing) return;

  const nowMs = Date.now();
  const lastMs = Date.parse(existing.lastActiveAt || existing.createdAt);
  if (Number.isFinite(lastMs) && nowMs - lastMs < TOUCH_THROTTLE_MS) {
    return;
  }

  existing.lastActiveAt = new Date(nowMs).toISOString();
  await persistDb();
}

export async function saveDiagnosticDraft(params: {
  sessionId: string;
  stepIndex: number;
  answers: NisabDiagnosticAnswers;
}): Promise<DiagnosticDraftRecord> {
  const db = ensureLoaded();
  const draft: DiagnosticDraftRecord = {
    sessionId: params.sessionId,
    stepIndex: Math.min(Math.max(Math.trunc(params.stepIndex), 0), 5),
    answers: params.answers,
    updatedAt: new Date().toISOString(),
  };
  db.diagnosticDrafts[params.sessionId] = draft;
  recordAuditEvent(db, params.sessionId, 'diagnostic_draft_saved', `step=${draft.stepIndex}`);
  await persistDb();
  return draft;
}

export function getDiagnosticDraft(sessionId: string): DiagnosticDraftRecord | null {
  return ensureLoaded().diagnosticDrafts[sessionId] ?? null;
}

export async function upsertDiagnosticData(params: {
  sessionId: string;
  answers: NisabDiagnosticAnswers;
  analysis: NisabAnalysisResult;
  originalAnswersSnapshot?: NisabDiagnosticAnswers;
  confirmedClarifications?: ResolvedClarificationRecord[];
  preserveOriginalSnapshot?: boolean;
  auditAction?: AuditLogEntry['action'];
  auditDetails?: string;
}): Promise<{
  store: StoreRecord;
  diagnostic: DiagnosticSessionRecord;
  memory: AgentMemoryRecord;
}> {
  const db = ensureLoaded();
  const now = new Date().toISOString();
  const existingStore = db.stores[params.sessionId];
  const existingDiagnostic = db.diagnostics[params.sessionId];

  // Archive prior completed diagnostic before updating current record
  if (existingDiagnostic) {
    const history = db.diagnosticHistory[params.sessionId] ?? [];
    history.push(existingDiagnostic);
    db.diagnosticHistory[params.sessionId] = history.slice(-MAX_HISTORY_PER_SESSION);
  }

  const preservedOriginal = params.preserveOriginalSnapshot
    ? existingDiagnostic?.originalAnswersSnapshot ??
      existingDiagnostic?.answers ??
      params.originalAnswersSnapshot ??
      params.answers
    : params.originalAnswersSnapshot ?? structuredClone(params.answers);

  const nextClarifications =
    params.confirmedClarifications ??
    (params.preserveOriginalSnapshot ? existingDiagnostic?.confirmedClarifications : undefined) ??
    [];

  const store: StoreRecord = {
    storeId: existingStore?.storeId ?? `store_${params.sessionId}`,
    sessionId: params.sessionId,
    storeName:
      params.answers.q1BusinessProfile.storeName?.trim() || 'متجر بدون اسم محدد',
    sector: params.answers.q1BusinessProfile.sector,
    primaryChannel: params.answers.q1BusinessProfile.primaryChannel,
    createdAt: existingStore?.createdAt ?? now,
    updatedAt: now,
  };

  const diagnostic: DiagnosticSessionRecord = {
    sessionId: params.sessionId,
    createdAt: existingDiagnostic?.createdAt ?? now,
    updatedAt: now,
    answers: params.answers,
    originalAnswersSnapshot: preservedOriginal,
    ...(nextClarifications.length > 0 ? { confirmedClarifications: nextClarifications } : {}),
    analysis: params.analysis,
  };

  const memory: AgentMemoryRecord = {
    memoryId: `mem_${params.sessionId}`,
    sessionId: params.sessionId,
    storeId: store.storeId,
    maturityScore: params.analysis.maturityScore.totalScore,
    maturityTierId: params.analysis.maturityScore.tierId,
    maturityTierLabelAr: params.analysis.maturityScore.tierLabelAr,
    dataCompletenessPercent: params.analysis.financialSnapshot.dataCompletenessPercent,
    calculatedFacts: params.analysis.financialSnapshot.calculatedFacts,
    estimates: params.analysis.financialSnapshot.estimates,
    missingFields: params.analysis.financialSnapshot.missingData.map((m) => m.labelAr),
    topTwoProblems: params.analysis.topTwoProblems,
    updatedAt: now,
  };

  db.stores[params.sessionId] = store;
  db.diagnostics[params.sessionId] = diagnostic;
  db.agentMemory[params.sessionId] = memory;
  delete db.diagnosticDrafts[params.sessionId];
  recordAuditEvent(
    db,
    params.sessionId,
    params.auditAction ?? 'diagnostic_saved',
    params.auditDetails ?? `score=${memory.maturityScore};store=${store.storeName}`
  );

  await persistDb();
  return { store, diagnostic, memory };
}

export function getStoreBySession(sessionId: string): StoreRecord | null {
  return ensureLoaded().stores[sessionId] ?? null;
}

export function getDiagnosticBySession(sessionId: string): DiagnosticSessionRecord | null {
  return ensureLoaded().diagnostics[sessionId] ?? null;
}

export function getDiagnosticHistoryBySession(sessionId: string): DiagnosticSessionRecord[] {
  return [...(ensureLoaded().diagnosticHistory[sessionId] ?? [])];
}

export function getAgentMemoryBySession(sessionId: string): AgentMemoryRecord | null {
  return ensureLoaded().agentMemory[sessionId] ?? null;
}

export async function clearDiagnosticBySession(sessionId: string): Promise<void> {
  const db = ensureLoaded();
  delete db.stores[sessionId];
  delete db.diagnostics[sessionId];
  delete db.diagnosticDrafts[sessionId];
  delete db.agentMemory[sessionId];
  delete db.planProgress[sessionId];
  recordAuditEvent(db, sessionId, 'diagnostic_cleared');
  await persistDb();
}

export function getChatHistory(sessionId: string): PersistedChatMessage[] {
  return [...(ensureLoaded().chatMessages[sessionId] ?? [])];
}

function dedupePersistedChatMessages(
  messages: PersistedChatMessage[]
): PersistedChatMessage[] {
  const byId = new Map<string, PersistedChatMessage>();
  const seenRequestRole = new Set<string>();
  const result: PersistedChatMessage[] = [];

  for (const m of messages) {
    if (byId.has(m.id)) continue;
    if (m.clientRequestId) {
      const reqKey = `${m.role}:${m.clientRequestId}`;
      if (seenRequestRole.has(reqKey)) continue;
      seenRequestRole.add(reqKey);
    }
    byId.set(m.id, m);
    result.push(m);
  }
  return result;
}

export async function appendChatMessages(
  sessionId: string,
  newMessages: PersistedChatMessage[]
): Promise<PersistedChatMessage[]> {
  const db = ensureLoaded();
  const current = db.chatMessages[sessionId] ?? [];
  const updated = dedupePersistedChatMessages([...current, ...newMessages]).slice(-100);
  db.chatMessages[sessionId] = updated;
  recordAuditEvent(db, sessionId, 'chat_message_saved', `count=${newMessages.length}`);
  await persistDb();
  return updated;
}

export async function clearChatHistory(sessionId: string): Promise<void> {
  const db = ensureLoaded();
  db.chatMessages[sessionId] = [];
  if (db.conversationSummaries) {
    delete db.conversationSummaries[sessionId];
  }
  recordAuditEvent(db, sessionId, 'chat_cleared');
  await persistDb();
}

export function getConversationSummary(sessionId: string): ConversationSummaryState | null {
  const db = ensureLoaded();
  return db.conversationSummaries?.[sessionId] ?? null;
}

export async function saveConversationSummary(
  summary: ConversationSummaryState
): Promise<ConversationSummaryState> {
  const db = ensureLoaded();
  if (!db.conversationSummaries) {
    db.conversationSummaries = {};
  }
  db.conversationSummaries[summary.sessionId] = summary;
  await persistDb();
  return summary;
}

export function getPlanProgress(sessionId: string): number[] {
  return [...(ensureLoaded().planProgress[sessionId]?.completedDays ?? [])];
}

export async function savePlanProgress(
  sessionId: string,
  completedDays: number[]
): Promise<PlanProgressRecord> {
  const db = ensureLoaded();
  const record: PlanProgressRecord = {
    sessionId,
    completedDays: [...completedDays].sort((a, b) => a - b),
    updatedAt: new Date().toISOString(),
  };
  db.planProgress[sessionId] = record;
  recordAuditEvent(db, sessionId, 'plan_progress_saved', `days=${record.completedDays.join(',')}`);
  await persistDb();
  return record;
}

export function getAuditLogsBySession(sessionId: string): AuditLogEntry[] {
  return [...(ensureLoaded().auditLogs[sessionId] ?? [])];
}

export function getConversationalDiagnostic(
  sessionId: string
): ConversationalDiagnosticState {
  const existing = ensureLoaded().conversationalDiagnostics[sessionId];
  return existing ?? createInitialConversationalState(sessionId);
}

export async function saveConversationalDiagnostic(
  state: ConversationalDiagnosticState
): Promise<ConversationalDiagnosticState> {
  const db = ensureLoaded();
  db.conversationalDiagnostics[state.sessionId] = state;
  await persistDb();
  return state;
}

export async function clearConversationalDiagnostic(sessionId: string): Promise<void> {
  const db = ensureLoaded();
  delete db.conversationalDiagnostics[sessionId];
  await persistDb();
}

export function getFinancialPeriodsBySession(sessionId: string): FinancialPeriodInput[] {
  return [...(ensureLoaded().financialPeriods[sessionId] ?? [])];
}

export function getPreviousFinancialPeriod(sessionId: string): FinancialPeriodInput | null {
  const list = ensureLoaded().financialPeriods[sessionId] ?? [];
  if (list.length === 0) return null;
  return list[list.length - 1] ?? null;
}

export async function appendFinancialPeriod(
  sessionId: string,
  period: FinancialPeriodInput
): Promise<FinancialPeriodInput[]> {
  const db = ensureLoaded();
  const list = db.financialPeriods[sessionId] ?? [];
  const next = [...list, period].slice(-MAX_HISTORY_PER_SESSION);
  db.financialPeriods[sessionId] = next;
  await persistDb();
  return next;
}

// ============================================================================
// Authenticated User Account Workspaces & Verified Guest-to-Account Transfer
// ============================================================================

export function isSampleOrDemoAnswersRecord(answers?: NisabDiagnosticAnswers | null): boolean {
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

export function isSampleOrDemoDiagnosticRecord(
  record?: DiagnosticSessionRecord | null
): boolean {
  if (!record) return false;
  if (
    record.sessionId === 'demo-sample-store' ||
    record.sessionId === 'abaya-case-study-local'
  ) {
    return true;
  }
  return isSampleOrDemoAnswersRecord(record.answers);
}

function buildDiagnosticSignature(record: DiagnosticSessionRecord): string {
  return JSON.stringify({
    updatedAt: record.updatedAt,
    answers: record.answers,
  });
}

function buildUserDiagnosticEntry(
  userId: string,
  sourceSessionId: string,
  record: DiagnosticSessionRecord
): UserAccountDiagnosticEntry {
  const evalResult = record.analysis.evaluationResult;
  const maturityScore =
    evalResult && evalResult.evaluationStatus !== 'insufficient_data'
      ? evalResult.finalScore
      : record.analysis.financialSnapshot.hasSufficientFinancialData
        ? record.analysis.maturityScore.totalScore
        : null;
  const now = new Date().toISOString();
  return {
    id: `udiag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    userId,
    sourceSessionId,
    storeName: record.answers.q1BusinessProfile.storeName?.trim() || 'متجرك الإلكتروني',
    sector: record.answers.q1BusinessProfile.sector,
    maturityScore,
    record: structuredClone(record),
    createdAt: record.createdAt || now,
    updatedAt: record.updatedAt || now,
  };
}

function ensureUserAccountsMap(db: NisabDatabaseSchema): Record<string, UserAccountWorkspaceRecord> {
  if (!db.userAccounts) db.userAccounts = {};
  return db.userAccounts;
}

function ensureClaimedGuestsMap(db: NisabDatabaseSchema): Record<string, GuestClaimRecord> {
  if (!db.claimedGuestSessions) db.claimedGuestSessions = {};
  return db.claimedGuestSessions;
}

export function getSessionOwnerUserId(sessionId: string): string | null {
  const db = ensureLoaded();
  return db.sessions[sessionId]?.ownerUserId ?? null;
}

export function getGuestSessionClaim(sessionId: string): GuestClaimRecord | null {
  const db = ensureLoaded();
  return db.claimedGuestSessions?.[sessionId] ?? null;
}

export async function bindSessionOwner(
  sessionId: string,
  userId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = ensureLoaded();
  const session = db.sessions[sessionId];
  if (!session) {
    return { ok: false, error: 'الجلسة غير موجودة.' };
  }
  if (session.ownerUserId && session.ownerUserId !== userId) {
    return { ok: false, error: 'هذه الجلسة مملوكة لحساب آخر بالفعل.' };
  }
  const claim = db.claimedGuestSessions?.[sessionId];
  if (claim && claim.claimedByUserId !== userId) {
    return { ok: false, error: 'تم نقل بيانات هذه الجلسة إلى حساب آخر مسبقاً.' };
  }
  session.ownerUserId = userId;
  session.claimedAt = session.claimedAt ?? new Date().toISOString();
  await persistDb();
  return { ok: true };
}

export function getEligibleGuestSessionSummary(sessionId: string): {
  eligible: boolean;
  alreadyOwnedByUserId: string | null;
  diagnosticsCount: number;
  chatMessagesCount: number;
  hasDraft: boolean;
  hasPlanProgress: boolean;
} {
  const db = ensureLoaded();
  const session = db.sessions[sessionId];
  const claim = db.claimedGuestSessions?.[sessionId];
  const ownerId = session?.ownerUserId ?? claim?.claimedByUserId ?? null;

  if (ownerId) {
    return {
      eligible: false,
      alreadyOwnedByUserId: ownerId,
      diagnosticsCount: 0,
      chatMessagesCount: 0,
      hasDraft: false,
      hasPlanProgress: false,
    };
  }

  const currentDiag = db.diagnostics[sessionId];
  const historyDiags = (db.diagnosticHistory[sessionId] ?? []).filter(
    (d) => !isSampleOrDemoDiagnosticRecord(d)
  );
  const validCurrent = currentDiag && !isSampleOrDemoDiagnosticRecord(currentDiag) ? 1 : 0;
  const diagnosticsCount = validCurrent + historyDiags.length;

  const draft = db.diagnosticDrafts[sessionId];
  const hasDraft = Boolean(draft && !isSampleOrDemoAnswersRecord(draft.answers));
  const chatMessagesCount = (db.chatMessages[sessionId] ?? []).length;
  const hasPlanProgress = (db.planProgress[sessionId]?.completedDays?.length ?? 0) > 0;

  return {
    eligible: diagnosticsCount > 0 || chatMessagesCount > 0 || hasDraft || hasPlanProgress,
    alreadyOwnedByUserId: null,
    diagnosticsCount,
    chatMessagesCount,
    hasDraft,
    hasPlanProgress,
  };
}

function ensureEmailCredentialsMap(
  db: NisabDatabaseSchema
): Record<string, EmailAuthCredentialRecord> {
  if (!db.emailCredentials) {
    db.emailCredentials = {};
  }
  return db.emailCredentials;
}

export function getEmailCredentialByEmail(
  email: string
): EmailAuthCredentialRecord | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  const db = ensureLoaded();
  return db.emailCredentials?.[normalized] ?? null;
}

export function getEmailCredentialByUserId(
  userId: string
): EmailAuthCredentialRecord | null {
  if (!userId) return null;
  const db = ensureLoaded();
  const map = db.emailCredentials ?? {};
  for (const rec of Object.values(map)) {
    if (rec.userId === userId) return rec;
  }
  return null;
}

export async function createEmailCredential(params: {
  userId: string;
  email: string;
  storeName?: string;
  passwordSaltHex: string;
  passwordHashHex: string;
  emailVerified: boolean;
}): Promise<EmailAuthCredentialRecord> {
  const db = ensureLoaded();
  const map = ensureEmailCredentialsMap(db);
  const normalized = params.email.trim().toLowerCase();
  const now = new Date().toISOString();
  const record: EmailAuthCredentialRecord = {
    userId: params.userId,
    email: normalized,
    storeName: params.storeName?.trim() || '',
    passwordSaltHex: params.passwordSaltHex,
    passwordHashHex: params.passwordHashHex,
    emailVerified: params.emailVerified,
    createdAt: now,
    updatedAt: now,
  };
  map[normalized] = record;
  await persistDb();
  return record;
}

export async function markEmailCredentialVerified(
  email: string
): Promise<EmailAuthCredentialRecord | null> {
  const db = ensureLoaded();
  const map = ensureEmailCredentialsMap(db);
  const normalized = email.trim().toLowerCase();
  const rec = map[normalized];
  if (!rec) return null;
  rec.emailVerified = true;
  rec.updatedAt = new Date().toISOString();
  const workspace = db.userAccounts?.[rec.userId];
  if (workspace) {
    workspace.emailVerified = true;
    workspace.updatedAt = rec.updatedAt;
  }
  await persistDb();
  return rec;
}

export async function updateEmailCredentialPassword(params: {
  email: string;
  passwordSaltHex: string;
  passwordHashHex: string;
}): Promise<EmailAuthCredentialRecord | null> {
  const db = ensureLoaded();
  const map = ensureEmailCredentialsMap(db);
  const normalized = params.email.trim().toLowerCase();
  const rec = map[normalized];
  if (!rec) return null;
  rec.passwordSaltHex = params.passwordSaltHex;
  rec.passwordHashHex = params.passwordHashHex;
  rec.emailVerified = true;
  rec.updatedAt = new Date().toISOString();
  await persistDb();
  return rec;
}

export function getUserAccountWorkspace(userId: string): UserAccountWorkspaceRecord | null {
  const db = ensureLoaded();
  return db.userAccounts?.[userId] ?? null;
}

export async function ensureUserAccountWorkspace(params: {
  userId: string;
  email: string;
  storeName?: string;
  authProvider?: 'email' | 'google';
  emailVerified: boolean;
}): Promise<UserAccountWorkspaceRecord> {
  const db = ensureLoaded();
  const accounts = ensureUserAccountsMap(db);
  const now = new Date().toISOString();
  const existing = accounts[params.userId];
  if (existing) {
    let changed = false;
    if (params.email && existing.email !== params.email) {
      existing.email = params.email;
      changed = true;
    }
    if (params.emailVerified && !existing.emailVerified) {
      existing.emailVerified = true;
      changed = true;
    }
    if (params.storeName && params.storeName.trim() && !existing.storeName) {
      existing.storeName = params.storeName.trim();
      changed = true;
    }
    if (changed) {
      existing.updatedAt = now;
      await persistDb();
    }
    return existing;
  }

  const created: UserAccountWorkspaceRecord = {
    userId: params.userId,
    email: params.email,
    storeName: params.storeName?.trim() || '',
    authProvider: params.authProvider ?? 'email',
    emailVerified: params.emailVerified,
    activeDiagnosticId: null,
    diagnostics: [],
    diagnosticDraft: null,
    conversationalDiagnostic: null,
    conversationSummary: null,
    financialPeriods: [],
    chatMessages: [],
    completedDays: [],
    claimedGuestSessionIds: [],
    createdAt: now,
    updatedAt: now,
  };
  accounts[params.userId] = created;
  await persistDb();
  return created;
}

export async function upsertUserAccountDiagnostic(params: {
  userId: string;
  sourceSessionId: string;
  record: DiagnosticSessionRecord;
  periodInput?: FinancialPeriodInput;
  clearDraft?: boolean;
}): Promise<UserAccountWorkspaceRecord | null> {
  if (isSampleOrDemoDiagnosticRecord(params.record)) return null;
  const db = ensureLoaded();
  const workspace = db.userAccounts?.[params.userId];
  if (!workspace) return null;

  const entry = buildUserDiagnosticEntry(params.userId, params.sourceSessionId, params.record);
  const sig = buildDiagnosticSignature(params.record);
  const existingIdx = workspace.diagnostics.findIndex(
    (d) => buildDiagnosticSignature(d.record) === sig
  );

  if (existingIdx !== -1) {
    const updated = {
      ...workspace.diagnostics[existingIdx],
      storeName: entry.storeName,
      sector: entry.sector,
      maturityScore: entry.maturityScore,
      record: entry.record,
      updatedAt: entry.updatedAt,
    };
    workspace.diagnostics[existingIdx] = updated;
    workspace.activeDiagnosticId = updated.id;
  } else {
    workspace.diagnostics.unshift(entry);
    workspace.diagnostics = workspace.diagnostics.slice(0, 30);
    workspace.activeDiagnosticId = entry.id;
  }

  if (entry.storeName && entry.storeName !== 'متجر بدون اسم محدد' && entry.storeName !== 'متجرك الإلكتروني') {
    workspace.storeName = entry.storeName;
  }
  if (params.periodInput) {
    workspace.financialPeriods = [...workspace.financialPeriods, params.periodInput].slice(
      -MAX_HISTORY_PER_SESSION
    );
  }
  if (params.clearDraft !== false) {
    workspace.diagnosticDraft = null;
  }
  workspace.updatedAt = new Date().toISOString();
  await persistDb();
  return workspace;
}

export async function deleteUserAccountDiagnostic(
  userId: string,
  diagnosticEntryId: string
): Promise<{ deleted: boolean; workspace: UserAccountWorkspaceRecord | null }> {
  const db = ensureLoaded();
  const workspace = db.userAccounts?.[userId];
  if (!workspace) return { deleted: false, workspace: null };

  const idx = workspace.diagnostics.findIndex((d) => d.id === diagnosticEntryId);
  if (idx === -1) return { deleted: false, workspace };

  workspace.diagnostics.splice(idx, 1);
  if (workspace.activeDiagnosticId === diagnosticEntryId) {
    workspace.activeDiagnosticId = workspace.diagnostics[0]?.id ?? null;
  }
  workspace.updatedAt = new Date().toISOString();
  await persistDb();
  return { deleted: true, workspace };
}

export async function saveUserAccountDraft(
  userId: string,
  draft: DiagnosticDraftRecord
): Promise<void> {
  if (isSampleOrDemoAnswersRecord(draft.answers)) return;
  const db = ensureLoaded();
  const workspace = db.userAccounts?.[userId];
  if (!workspace) return;
  workspace.diagnosticDraft = draft;
  workspace.updatedAt = new Date().toISOString();
  await persistDb();
}

export async function appendUserAccountChatMessages(
  userId: string,
  messages: PersistedChatMessage[]
): Promise<void> {
  const db = ensureLoaded();
  const workspace = db.userAccounts?.[userId];
  if (!workspace) return;

  workspace.chatMessages = dedupePersistedChatMessages([
    ...workspace.chatMessages,
    ...messages,
  ])
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-100);
  workspace.updatedAt = new Date().toISOString();
  await persistDb();
}

export async function clearUserAccountChat(userId: string): Promise<void> {
  const db = ensureLoaded();
  const workspace = db.userAccounts?.[userId];
  if (!workspace) return;
  workspace.chatMessages = [];
  workspace.conversationalDiagnostic = null;
  workspace.conversationSummary = null;
  workspace.updatedAt = new Date().toISOString();
  await persistDb();
}

export async function saveUserAccountConversationalDiagnostic(
  userId: string,
  state: ConversationalDiagnosticState
): Promise<void> {
  const db = ensureLoaded();
  const workspace = db.userAccounts?.[userId];
  if (!workspace) return;
  workspace.conversationalDiagnostic = state;
  workspace.updatedAt = new Date().toISOString();
  await persistDb();
}

export async function saveUserAccountPlanProgress(
  userId: string,
  completedDays: number[]
): Promise<void> {
  const db = ensureLoaded();
  const workspace = db.userAccounts?.[userId];
  if (!workspace) return;
  workspace.completedDays = [...completedDays].sort((a, b) => a - b);
  workspace.updatedAt = new Date().toISOString();
  await persistDb();
}

export async function transferGuestSessionToUser(params: {
  guestSessionId: string;
  targetUserId: string;
  targetEmail: string;
  authProvider: 'email' | 'google';
  emailVerified: boolean;
  targetStoreName?: string;
  fallbackDiagnostic?: DiagnosticSessionRecord | null;
}): Promise<
  | {
      ok: true;
      workspace: UserAccountWorkspaceRecord;
      transferredDiagnosticsCount: number;
      transferredMessagesCount: number;
      hadConflict: false;
    }
  | {
      ok: false;
      status: number;
      error: string;
      hadConflict: boolean;
    }
> {
  if (!params.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'يجب تأكيد البريد الإلكتروني أولاً قبل نقل بيانات جلسة الضيف إلى الحساب.',
      hadConflict: false,
    };
  }

  const db = ensureLoaded();
  const claimedMap = ensureClaimedGuestsMap(db);
  const existingClaim = claimedMap[params.guestSessionId];
  const guestSession = db.sessions[params.guestSessionId];

  if (existingClaim && existingClaim.claimedByUserId !== params.targetUserId) {
    return {
      ok: false,
      status: 403,
      error: 'جلسة الضيف هذه تم ربطها مسبقاً بحساب آخر ولا يمكن نقلها.',
      hadConflict: true,
    };
  }
  if (guestSession?.ownerUserId && guestSession.ownerUserId !== params.targetUserId) {
    return {
      ok: false,
      status: 403,
      error: 'هذه الجلسة مملوكة لمستخدم آخر ولا يمكن الاستحواذ عليها.',
      hadConflict: true,
    };
  }

  const workspace = await ensureUserAccountWorkspace({
    userId: params.targetUserId,
    email: params.targetEmail,
    storeName: params.targetStoreName,
    authProvider: params.authProvider,
    emailVerified: params.emailVerified,
  });

  const alreadyClaimedBySameUser = existingClaim?.claimedByUserId === params.targetUserId;
  let transferredDiagnosticsCount = 0;
  let transferredMessagesCount = 0;

  if (!alreadyClaimedBySameUser) {
    const guestCandidates: DiagnosticSessionRecord[] = [];
    const currentGuestDiag = db.diagnostics[params.guestSessionId];
    if (currentGuestDiag && !isSampleOrDemoDiagnosticRecord(currentGuestDiag)) {
      guestCandidates.push(currentGuestDiag);
    }
    for (const h of db.diagnosticHistory[params.guestSessionId] ?? []) {
      if (!isSampleOrDemoDiagnosticRecord(h)) {
        guestCandidates.push(h);
      }
    }
    if (
      guestCandidates.length === 0 &&
      params.fallbackDiagnostic &&
      !isSampleOrDemoDiagnosticRecord(params.fallbackDiagnostic)
    ) {
      guestCandidates.push(params.fallbackDiagnostic);
    }

    const seenSigs = new Set(workspace.diagnostics.map((d) => buildDiagnosticSignature(d.record)));
    for (const rec of guestCandidates) {
      const sig = buildDiagnosticSignature(rec);
      if (!seenSigs.has(sig)) {
        seenSigs.add(sig);
        const entry = buildUserDiagnosticEntry(params.targetUserId, params.guestSessionId, rec);
        workspace.diagnostics.unshift(entry);
        transferredDiagnosticsCount += 1;
        if (!workspace.activeDiagnosticId) {
          workspace.activeDiagnosticId = entry.id;
        }
        if (
          !workspace.storeName &&
          entry.storeName &&
          entry.storeName !== 'متجر بدون اسم محدد' &&
          entry.storeName !== 'متجرك الإلكتروني'
        ) {
          workspace.storeName = entry.storeName;
        }
      }
    }
    workspace.diagnostics = workspace.diagnostics.slice(0, 30);

    const guestDraft = db.diagnosticDrafts[params.guestSessionId];
    if (
      guestDraft &&
      !isSampleOrDemoAnswersRecord(guestDraft.answers) &&
      !workspace.diagnosticDraft
    ) {
      workspace.diagnosticDraft = guestDraft;
    }

    const guestChat = db.chatMessages[params.guestSessionId] ?? [];
    if (guestChat.length > 0) {
      const byId = new Map<string, PersistedChatMessage>();
      for (const m of workspace.chatMessages) byId.set(m.id, m);
      for (const m of guestChat) {
        if (!byId.has(m.id)) transferredMessagesCount += 1;
        byId.set(m.id, m);
      }
      workspace.chatMessages = Array.from(byId.values())
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(-100);
    }

    const guestConv = db.conversationalDiagnostics[params.guestSessionId];
    if (guestConv && !workspace.conversationalDiagnostic) {
      workspace.conversationalDiagnostic = guestConv;
    }

    const guestPeriods = db.financialPeriods[params.guestSessionId] ?? [];
    if (guestPeriods.length > 0) {
      workspace.financialPeriods = [...workspace.financialPeriods, ...guestPeriods].slice(
        -MAX_HISTORY_PER_SESSION
      );
    }

    const guestPlan = db.planProgress[params.guestSessionId]?.completedDays ?? [];
    if (guestPlan.length > 0) {
      workspace.completedDays = Array.from(
        new Set([...workspace.completedDays, ...guestPlan])
      ).sort((a, b) => a - b);
    }

    const now = new Date().toISOString();
    claimedMap[params.guestSessionId] = {
      claimedByUserId: params.targetUserId,
      claimedAt: now,
    };
    if (!workspace.claimedGuestSessionIds.includes(params.guestSessionId)) {
      workspace.claimedGuestSessionIds.push(params.guestSessionId);
    }
    if (guestSession) {
      guestSession.ownerUserId = params.targetUserId;
      guestSession.claimedAt = now;
    }
    workspace.updatedAt = now;

    recordAuditEvent(
      db,
      params.guestSessionId,
      'guest_claimed',
      `userId=${params.targetUserId};diags=${transferredDiagnosticsCount};msgs=${transferredMessagesCount}`
    );
    await persistDb();
  }

  return {
    ok: true,
    workspace,
    transferredDiagnosticsCount,
    transferredMessagesCount,
    hadConflict: false,
  };
}


