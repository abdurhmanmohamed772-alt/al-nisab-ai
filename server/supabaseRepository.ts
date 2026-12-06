/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AiDiagnosticFinding,
  ConversationalDiagnosticState,
  FinancialPeriodInput,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  ResolvedClarificationRecord,
} from '../src/core/nisab/types';

import type { PersistedChatMessage } from './db';

interface SupabaseConfig {
  url: string;
  serviceRoleKey: string;
}

export interface VerifiedSupabaseUser {
  userId: string;
  email: string;
  emailConfirmed: boolean;
  provider: 'email' | 'google';
  storeName?: string;
}

export interface SupabaseAuthCapabilities {
  supabaseConfigured: boolean;
  supabaseAdminConfigured: boolean;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  googleOAuthEnabled: boolean;
  emailConfirmRequired: boolean;
  checkedLiveSettings: boolean;
}

function getSupabasePublicEnv(): { url: string | null; anonKey: string | null } {
  const url =
    process.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '') ||
    process.env.SUPABASE_URL?.trim().replace(/\/+$/, '') ||
    null;
  const anonKey =
    process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim() ||
    null;
  return { url, anonKey };
}

function getSupabaseServerConfig(): SupabaseConfig | null {
  const url =
    process.env.SUPABASE_URL?.trim().replace(/\/+$/, '') ||
    process.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '');
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseServerConfig() !== null;
}

let cachedAuthSettings:
  | {
      fetchedAtMs: number;
      googleEnabled: boolean;
      emailConfirmRequired: boolean;
    }
  | null = null;

export async function inspectSupabaseAuthCapabilities(): Promise<SupabaseAuthCapabilities> {
  const { url, anonKey } = getSupabasePublicEnv();
  const serverCfg = getSupabaseServerConfig();
  const supabaseConfigured = Boolean(url && anonKey);
  const supabaseAdminConfigured = Boolean(serverCfg);

  if (!url || (!anonKey && !serverCfg?.serviceRoleKey)) {
    return {
      supabaseConfigured: false,
      supabaseAdminConfigured,
      supabaseUrl: null,
      supabaseAnonKey: null,
      googleOAuthEnabled: false,
      emailConfirmRequired: true,
      checkedLiveSettings: false,
    };
  }

  const now = Date.now();
  if (cachedAuthSettings && now - cachedAuthSettings.fetchedAtMs < 60_000) {
    return {
      supabaseConfigured,
      supabaseAdminConfigured,
      supabaseUrl: url,
      supabaseAnonKey: anonKey,
      googleOAuthEnabled: cachedAuthSettings.googleEnabled,
      emailConfirmRequired: cachedAuthSettings.emailConfirmRequired,
      checkedLiveSettings: true,
    };
  }

  try {
    const apiKeyToUse = anonKey || serverCfg!.serviceRoleKey;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(`${url}/auth/v1/settings`, {
        method: 'GET',
        headers: { apikey: apiKeyToUse },
        signal: controller.signal,
      });
      if (res.ok) {
        const settings = (await res.json()) as {
          external?: { google?: boolean };
          mailer_autoconfirm?: boolean;
        };
        const googleEnabled = settings?.external?.google === true;
        const emailConfirmRequired = settings?.mailer_autoconfirm !== true;
        cachedAuthSettings = {
          fetchedAtMs: now,
          googleEnabled,
          emailConfirmRequired,
        };
        return {
          supabaseConfigured,
          supabaseAdminConfigured,
          supabaseUrl: url,
          supabaseAnonKey: anonKey,
          googleOAuthEnabled: googleEnabled,
          emailConfirmRequired,
          checkedLiveSettings: true,
        };
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Non-fatal fallback below
  }

  return {
    supabaseConfigured,
    supabaseAdminConfigured,
    supabaseUrl: url,
    supabaseAnonKey: anonKey,
    googleOAuthEnabled: false,
    emailConfirmRequired: true,
    checkedLiveSettings: false,
  };
}

/**
 * Verifies a Supabase Auth Bearer JWT strictly on the server via /auth/v1/user
 * without exposing service-role secrets to the client.
 */
export async function verifySupabaseBearerUser(
  authorizationHeader: string | undefined
): Promise<VerifiedSupabaseUser | null> {
  const { url, anonKey } = getSupabasePublicEnv();
  const serverCfg = getSupabaseServerConfig();
  const authBaseUrl = serverCfg?.url ?? url;
  const authApiKey = serverCfg?.serviceRoleKey ?? anonKey;

  if (!authBaseUrl || !authApiKey || !authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) return null;

  try {
    const res = await fetch(`${authBaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: authApiKey,
        Authorization: `Bearer ${match[1].trim()}`,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      id?: string;
      email?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
      app_metadata?: { provider?: string; providers?: string[] };
      user_metadata?: { store_name?: string; full_name?: string; name?: string };
    };
    if (typeof data.id === 'string' && data.id.length > 0 && typeof data.email === 'string') {
      const providerRaw = data.app_metadata?.provider;
      const providersArr = data.app_metadata?.providers ?? [];
      const isGoogle = providerRaw === 'google' || providersArr.includes('google');
      const emailConfirmed = Boolean(
        data.email_confirmed_at || data.confirmed_at || isGoogle
      );
      const storeNameRaw = data.user_metadata?.store_name;
      return {
        userId: data.id,
        email: data.email.toLowerCase(),
        emailConfirmed,
        provider: isGoogle ? 'google' : 'email',
        ...(typeof storeNameRaw === 'string' && storeNameRaw.trim()
          ? { storeName: storeNameRaw.trim() }
          : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function supabaseRestRequest<T>(
  cfg: SupabaseConfig,
  tableAndQuery: string,
  options: {
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    prefer?: string;
  }
): Promise<T> {
  const res = await fetch(`${cfg.url}/rest/v1/${tableAndQuery}`, {
    method: options.method,
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      'Content-Type': 'application/json',
      ...(options.prefer ? { Prefer: options.prefer } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Supabase REST ${options.method} ${tableAndQuery} failed (${res.status}): ${errBody}`);
  }

  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

/**
 * Persists a complete Store -> Diagnostic Session -> Financial Period -> Financial Analysis ->
 * Evaluation Result -> Detected Problems pipeline into Supabase (when configured).
 * Preserves historical records and isolates every row by userId/sessionId.
 */
export async function syncDiagnosticPipelineToSupabase(params: {
  sessionId: string;
  userId?: string | null;
  answers: NisabDiagnosticAnswers;
  originalAnswersSnapshot?: NisabDiagnosticAnswers;
  confirmedClarifications?: ResolvedClarificationRecord[];
  analysis: NisabAnalysisResult;
  periodInput?: FinancialPeriodInput;
  conversationalState?: ConversationalDiagnosticState | null;
}): Promise<{ synced: boolean; reason?: string }> {
  const cfg = getSupabaseServerConfig();
  if (!cfg) {
    return { synced: false, reason: 'SUPABASE_NOT_CONFIGURED' };
  }

  const {
    sessionId,
    userId = null,
    answers,
    originalAnswersSnapshot,
    confirmedClarifications,
    analysis,
    periodInput,
    conversationalState,
  } = params;

  try {
    // 1. Upsert store isolated by session_id (gracefully falls back to 001 columns if migration 002 is pending)
    const coreStorePayload = {
      user_id: userId,
      session_id: sessionId,
      store_name: answers.q1BusinessProfile.storeName?.trim() || 'متجر بدون اسم محدد',
      sector: answers.q1BusinessProfile.sector,
      primary_channel: answers.q1BusinessProfile.primaryChannel,
      currency_code:
        analysis.integrityReport?.currencyCode ??
        analysis.financialReport?.config.currencyCode ??
        answers.currencyCode ??
        'SAR',
      tax_rate_percent: analysis.financialReport?.config.taxRatePercent ?? null,
      accounting_method: analysis.financialReport?.config.accountingMethod ?? 'unspecified',
      updated_at: new Date().toISOString(),
    };

    const extendedStorePayload = {
      ...coreStorePayload,
      team_size: answers.q2SalesRevenue.teamSize ?? null,
      tracking_method: answers.q2SalesRevenue.trackingMethod ?? null,
      monthly_tools_budget_tier: answers.q6BudgetCapacity.monthlyToolsBudgetTier ?? null,
      monthly_tools_budget_usd: answers.q6BudgetCapacity.monthlyToolsBudgetUsd ?? null,
    };

    let stores: Array<{ id: string }>;
    try {
      stores = await supabaseRestRequest<Array<{ id: string }>>(
        cfg,
        'stores?on_conflict=session_id',
        {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=representation',
          body: extendedStorePayload,
        }
      );
    } catch (storeErr) {
      const msg = storeErr instanceof Error ? storeErr.message : '';
      if (msg.includes('PGRST204') || msg.includes('column')) {
        stores = await supabaseRestRequest<Array<{ id: string }>>(
          cfg,
          'stores?on_conflict=session_id',
          {
            method: 'POST',
            prefer: 'resolution=merge-duplicates,return=representation',
            body: coreStorePayload,
          }
        );
      } else {
        throw storeErr;
      }
    }

    const storeId = stores[0]?.id;
    if (!storeId) {
      return { synced: false, reason: 'STORE_UPSERT_EMPTY' };
    }

    // 2. Insert new historical diagnostic session record (gracefully falls back if migration 002/003 columns are pending)
    const coreSessionPayload = {
      store_id: storeId,
      user_id: userId,
      session_id: sessionId,
      answers_json: answers,
      conversational_state_json: conversationalState ?? {
        sessionId,
        resolvedClarifications: confirmedClarifications ?? [],
        pendingClarifications: analysis.integrityReport?.pendingClarifications ?? [],
      },
      status: analysis.integrityReport?.isIncompleteOrPaused ? 'paused_pending_confirmation' : 'completed',
    };

    const extendedSessionPayload = {
      ...coreSessionPayload,
      unit_example_json: answers.q3CogsPricing.unitExample ?? null,
      before_after_json: analysis.beforeAfterSummary ?? null,
      smart_read_json: analysis.smartRead ?? null,
      top_actions_json: analysis.topThreeActions ?? null,
      maturity_breakdown_json: analysis.maturityBreakdown ?? null,
      original_answers_json: originalAnswersSnapshot ?? answers,
      integrity_report_json: analysis.integrityReport ?? null,
    };

    let sessions: Array<{ id: string }>;
    try {
      sessions = await supabaseRestRequest<Array<{ id: string }>>(
        cfg,
        'diagnostic_sessions',
        {
          method: 'POST',
          prefer: 'return=representation',
          body: extendedSessionPayload,
        }
      );
    } catch (sessionErr) {
      const msg = sessionErr instanceof Error ? sessionErr.message : '';
      if (msg.includes('PGRST204') || msg.includes('column')) {
        sessions = await supabaseRestRequest<Array<{ id: string }>>(
          cfg,
          'diagnostic_sessions',
          {
            method: 'POST',
            prefer: 'return=representation',
            body: coreSessionPayload,
          }
        );
      } else {
        throw sessionErr;
      }
    }

    const diagnosticSessionId = sessions[0]?.id;
    if (!diagnosticSessionId) {
      return { synced: false, reason: 'SESSION_INSERT_EMPTY' };
    }

    // 3. Insert historical financial period
    const periods = await supabaseRestRequest<Array<{ id: string }>>(
      cfg,
      'financial_periods',
      {
        method: 'POST',
        prefer: 'return=representation',
        body: {
          store_id: storeId,
          diagnostic_session_id: diagnosticSessionId,
          user_id: userId,
          session_id: sessionId,
          period_label: periodInput?.periodLabel ?? 'الفترة الحالية (آخر 30 يوماً)',
          period_start: periodInput?.periodStart ?? null,
          period_end: periodInput?.periodEnd ?? null,
          revenue: answers.q2SalesRevenue.monthlyRevenueSar,
          cogs: answers.q3CogsPricing.monthlyCogsSar,
          estimated_cogs_percent: answers.q3CogsPricing.estimatedCogsPercent,
          fixed_opex: answers.q4OperatingExpenses.monthlyFixedOpexSar,
          marketing_spend: answers.q4OperatingExpenses.monthlyMarketingSpendSar,
          orders_count: answers.q2SalesRevenue.monthlyOrdersCount,
        },
      }
    );
    const periodId = periods[0]?.id ?? null;

    // 4. Insert Financial Analysis snapshot
    if (analysis.financialReport) {
      await supabaseRestRequest(cfg, 'financial_analyses', {
        method: 'POST',
        body: {
          store_id: storeId,
          diagnostic_session_id: diagnosticSessionId,
          financial_period_id: periodId,
          user_id: userId,
          session_id: sessionId,
          data_completeness_percent: analysis.financialReport.dataCompletenessPercent,
          has_sufficient_financial_data: analysis.financialReport.hasSufficientFinancialData,
          metrics_json: analysis.financialReport.currentPeriod,
          period_comparison_json: analysis.financialReport.periodComparison,
          risks_json: analysis.financialReport.risks,
          missing_information_json: analysis.financialReport.missingInformationAr,
          insights_ar: analysis.financialReport.insightsAr,
        },
      });
    }

    // 5. Insert Evaluation Result (preserving final_score = NULL when insufficient_data)
    if (analysis.evaluationResult) {
      await supabaseRestRequest(cfg, 'evaluation_results', {
        method: 'POST',
        body: {
          store_id: storeId,
          diagnostic_session_id: diagnosticSessionId,
          user_id: userId,
          session_id: sessionId,
          evaluation_status: analysis.evaluationResult.evaluationStatus,
          final_score: analysis.evaluationResult.finalScore,
          coverage_percent: analysis.evaluationResult.coveragePercent,
          overall_confidence: analysis.evaluationResult.overallConfidence,
          rating_label_ar: analysis.evaluationResult.ratingLabelAr,
          pillars_json: analysis.evaluationResult.pillars,
          blocking_missing_data_json: analysis.evaluationResult.blockingMissingDataAr,
        },
      });
    }

    // 6. Insert Detected Problems & Root Causes
    if (analysis.problemDetectionReport && analysis.problemDetectionReport.problems.length > 0) {
      const problemRows = analysis.problemDetectionReport.problems.map((p) => ({
        store_id: storeId,
        diagnostic_session_id: diagnosticSessionId,
        user_id: userId,
        session_id: sessionId,
        problem_code: p.id,
        domain: p.domain,
        title_ar: p.titleAr,
        symptom_summary_ar: p.symptomSummaryAr,
        severity: p.severity,
        severity_score: p.severityScore,
        confidence_level: p.confidenceLevel,
        business_impact_ar: p.businessImpactAr,
        root_causes_json: p.rootCauses,
        supporting_evidence_json: p.supportingEvidence,
        missing_information_json: p.missingInformationAr,
        relationships_json: analysis.problemDetectionReport?.relationships.filter(
          (r) => r.sourceProblemId === p.id || r.targetProblemId === p.id
        ),
      }));

      await supabaseRestRequest(cfg, 'detected_problems', {
        method: 'POST',
        body: problemRows,
      });
    }

    return { synced: true };
  } catch (err) {
    console.error('[Nisab Supabase Sync Warning]:', err);
    return {
      synced: false,
      reason: err instanceof Error ? err.message : 'SUPABASE_SYNC_ERROR',
    };
  }
}

export async function syncAiFindingsToSupabase(params: {
  sessionId: string;
  userId?: string | null;
  findings: AiDiagnosticFinding[];
}): Promise<{ synced: boolean; reason?: string }> {
  const cfg = getSupabaseServerConfig();
  if (!cfg || params.findings.length === 0) {
    return { synced: false, reason: cfg ? 'NO_FINDINGS' : 'SUPABASE_NOT_CONFIGURED' };
  }

  try {
    // Check if store exists for this session_id
    const stores = await supabaseRestRequest<Array<{ id: string }>>(
      cfg,
      `stores?session_id=eq.${encodeURIComponent(params.sessionId)}&select=id&limit=1`,
      { method: 'GET' }
    );
    const storeId = stores[0]?.id ?? null;

    const rows = params.findings.map((f) => ({
      store_id: storeId,
      user_id: params.userId ?? null,
      session_id: params.sessionId,
      finding_key: f.category,
      category: f.category,
      title_ar: f.titleAr,
      evidence_json: f.evidence,
      explanation_ar: f.explanation,
      confidence_level: f.confidenceLevel,
      is_fact_verified: f.isFactVerified,
      missing_information_json: f.missingInformation,
      follow_up_questions_json: f.followUpQuestions,
      updated_at: new Date().toISOString(),
    }));

    await supabaseRestRequest(cfg, 'ai_diagnostic_findings?on_conflict=session_id,finding_key', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: rows,
    });

    return { synced: true };
  } catch (err) {
    console.error('[Nisab Supabase AI Findings Sync Warning]:', err);
    return {
      synced: false,
      reason: err instanceof Error ? err.message : 'SUPABASE_AI_SYNC_ERROR',
    };
  }
}

export async function upsertUserProfileToSupabase(params: {
  userId: string;
  email: string;
  storeName?: string;
  authProvider: 'email' | 'google';
  emailVerified: boolean;
}): Promise<void> {
  const cfg = getSupabaseServerConfig();
  if (!cfg) return;
  try {
    await supabaseRestRequest(cfg, 'user_profiles?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: {
        id: params.userId,
        email: params.email,
        store_name: params.storeName?.trim() || '',
        auth_provider: params.authProvider,
        email_verified: params.emailVerified,
        updated_at: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.info('[Nisab Supabase User Profile Sync Warning]:', err);
  }
}

export async function syncChatMessagesToSupabase(params: {
  sessionId: string;
  userId?: string | null;
  messages: PersistedChatMessage[];
}): Promise<void> {
  const cfg = getSupabaseServerConfig();
  if (!cfg || params.messages.length === 0) return;
  try {
    const stores = await supabaseRestRequest<Array<{ id: string }>>(
      cfg,
      `stores?session_id=eq.${encodeURIComponent(params.sessionId)}&select=id&limit=1`,
      { method: 'GET' }
    );
    const storeId = stores[0]?.id ?? null;

    const rows = params.messages.map((m) => ({
      id: m.id,
      store_id: storeId,
      user_id: params.userId ?? null,
      session_id: params.sessionId,
      role: m.role,
      content: m.content,
      model: m.model ?? null,
      client_request_id: m.clientRequestId ?? null,
      metadata_json: {
        ...(m.sources ? { sources: m.sources } : {}),
        ...(m.toolsUsed ? { toolsUsed: m.toolsUsed } : {}),
        ...(m.followUpQuestions ? { followUpQuestions: m.followUpQuestions } : {}),
        ...(m.diagnosticStage ? { diagnosticStage: m.diagnosticStage } : {}),
      },
      created_at: m.createdAt,
    }));

    await supabaseRestRequest(cfg, 'chat_messages?on_conflict=id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: rows,
    });
  } catch (err) {
    console.info('[Nisab Supabase Chat Sync Warning]:', err);
  }
}

export async function syncPlanProgressToSupabase(params: {
  sessionId: string;
  userId?: string | null;
  completedDays: number[];
}): Promise<void> {
  const cfg = getSupabaseServerConfig();
  if (!cfg) return;
  try {
    await supabaseRestRequest(cfg, 'plan_progress?on_conflict=session_id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: {
        user_id: params.userId ?? null,
        session_id: params.sessionId,
        completed_days: params.completedDays,
        updated_at: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.info('[Nisab Supabase Plan Sync Warning]:', err);
  }
}

export async function syncDiagnosticDraftToSupabase(params: {
  sessionId: string;
  userId?: string | null;
  stepIndex: number;
  answers: NisabDiagnosticAnswers;
}): Promise<void> {
  const cfg = getSupabaseServerConfig();
  if (!cfg) return;
  try {
    await supabaseRestRequest(cfg, 'diagnostic_drafts?on_conflict=session_id', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: {
        user_id: params.userId ?? null,
        session_id: params.sessionId,
        step_index: params.stepIndex,
        answers_json: params.answers,
        updated_at: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.info('[Nisab Supabase Draft Sync Warning]:', err);
  }
}

/**
 * Safely transfers unclaimed guest rows in Supabase to the verified authenticated userId.
 * Refuses transfer if the guest session was already claimed by a different user.
 */
export async function claimGuestRowsInSupabase(params: {
  sessionId: string;
  userId: string;
}): Promise<{ ok: boolean; conflict?: boolean; reason?: string }> {
  const cfg = getSupabaseServerConfig();
  if (!cfg) return { ok: true, reason: 'SUPABASE_NOT_CONFIGURED' };

  try {
    const existingClaims = await supabaseRestRequest<
      Array<{ session_id: string; claimed_by_user_id: string }>
    >(
      cfg,
      `guest_session_claims?session_id=eq.${encodeURIComponent(params.sessionId)}&select=session_id,claimed_by_user_id&limit=1`,
      { method: 'GET' }
    );
    const existingClaim = existingClaims?.[0];
    if (existingClaim && existingClaim.claimed_by_user_id !== params.userId) {
      return { ok: false, conflict: true, reason: 'ALREADY_CLAIMED_BY_OTHER_USER' };
    }

    if (!existingClaim) {
      await supabaseRestRequest(cfg, 'guest_session_claims?on_conflict=session_id', {
        method: 'POST',
        prefer: 'resolution=ignore-duplicates',
        body: {
          session_id: params.sessionId,
          claimed_by_user_id: params.userId,
        },
      });
    }

    const tablesToClaim = [
      'stores',
      'diagnostic_sessions',
      'financial_periods',
      'financial_analyses',
      'evaluation_results',
      'ai_diagnostic_findings',
      'detected_problems',
      'chat_messages',
      'plan_progress',
      'diagnostic_drafts',
    ];

    const encodedSid = encodeURIComponent(params.sessionId);
    for (const table of tablesToClaim) {
      try {
        await supabaseRestRequest(cfg, `${table}?session_id=eq.${encodedSid}&user_id=is.null`, {
          method: 'PATCH',
          body: { user_id: params.userId },
        });
      } catch {
        // Ignore if optional migration 003 table not applied yet
      }
    }

    return { ok: true };
  } catch (err) {
    console.info('[Nisab Supabase Claim Warning]:', err);
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'SUPABASE_CLAIM_ERROR',
    };
  }
}

export async function deleteUserDiagnosticFromSupabase(params: {
  userId: string;
  sessionId: string;
}): Promise<void> {
  const cfg = getSupabaseServerConfig();
  if (!cfg) return;
  try {
    await supabaseRestRequest(
      cfg,
      `diagnostic_sessions?user_id=eq.${encodeURIComponent(params.userId)}&session_id=eq.${encodeURIComponent(params.sessionId)}`,
      { method: 'DELETE' }
    );
  } catch (err) {
    console.info('[Nisab Supabase Delete Diagnostic Warning]:', err);
  }
}

export async function fetchUserWorkspaceFromSupabase(userId: string): Promise<{
  profile: { storeName: string; email: string; authProvider: 'email' | 'google' } | null;
  diagnosticSessions: Array<{
    id: string;
    sessionId: string;
    answers: NisabDiagnosticAnswers;
    originalAnswersSnapshot?: NisabDiagnosticAnswers;
    conversationalState?: ConversationalDiagnosticState | null;
    createdAt: string;
    updatedAt: string;
  }>;
  chatMessages: PersistedChatMessage[];
  completedDays: number[];
} | null> {
  const cfg = getSupabaseServerConfig();
  if (!cfg) return null;

  const uid = encodeURIComponent(userId);
  try {
    const [profiles, sessions, chats, plans] = await Promise.all([
      supabaseRestRequest<
        Array<{ email: string; store_name: string; auth_provider: 'email' | 'google' }>
      >(cfg, `user_profiles?id=eq.${uid}&select=email,store_name,auth_provider&limit=1`, {
        method: 'GET',
      }).catch(() => []),
      supabaseRestRequest<
        Array<{
          id: string;
          session_id: string;
          answers_json: NisabDiagnosticAnswers;
          original_answers_json?: NisabDiagnosticAnswers | null;
          conversational_state_json?: ConversationalDiagnosticState | null;
          created_at: string;
          updated_at: string;
        }>
      >(
        cfg,
        `diagnostic_sessions?user_id=eq.${uid}&select=id,session_id,answers_json,original_answers_json,conversational_state_json,created_at,updated_at&order=created_at.desc&limit=25`,
        { method: 'GET' }
      ).catch(() => []),
      supabaseRestRequest<
        Array<{
          id: string;
          session_id: string;
          role: 'user' | 'assistant';
          content: string;
          model?: string | null;
          client_request_id?: string | null;
          metadata_json?: Record<string, unknown>;
          created_at: string;
        }>
      >(
        cfg,
        `chat_messages?user_id=eq.${uid}&select=id,session_id,role,content,model,client_request_id,metadata_json,created_at&order=created_at.asc&limit=100`,
        { method: 'GET' }
      ).catch(() => []),
      supabaseRestRequest<Array<{ completed_days: number[] }>>(
        cfg,
        `plan_progress?user_id=eq.${uid}&select=completed_days&order=updated_at.desc&limit=1`,
        { method: 'GET' }
      ).catch(() => []),
    ]);

    return {
      profile: profiles[0]
        ? {
            email: profiles[0].email,
            storeName: profiles[0].store_name,
            authProvider: profiles[0].auth_provider,
          }
        : null,
      diagnosticSessions: (sessions ?? []).map((s) => ({
        id: s.id,
        sessionId: s.session_id,
        answers: s.answers_json,
        ...(s.original_answers_json ? { originalAnswersSnapshot: s.original_answers_json } : {}),
        ...(s.conversational_state_json ? { conversationalState: s.conversational_state_json } : {}),
        createdAt: s.created_at,
        updatedAt: s.updated_at,
      })),
      chatMessages: (chats ?? []).map((c) => ({
        id: c.id,
        sessionId: c.session_id,
        role: c.role,
        content: c.content,
        ...(c.model ? { model: c.model } : {}),
        ...(c.client_request_id ? { clientRequestId: c.client_request_id } : {}),
        ...(Array.isArray(c.metadata_json?.sources)
          ? { sources: c.metadata_json.sources as PersistedChatMessage['sources'] }
          : {}),
        ...(Array.isArray(c.metadata_json?.toolsUsed)
          ? { toolsUsed: c.metadata_json.toolsUsed as string[] }
          : {}),
        ...(Array.isArray(c.metadata_json?.followUpQuestions)
          ? { followUpQuestions: c.metadata_json.followUpQuestions as string[] }
          : {}),
        createdAt: c.created_at,
      })),
      completedDays: Array.isArray(plans?.[0]?.completed_days) ? plans[0].completed_days : [],
    };
  } catch (err) {
    console.info('[Nisab Supabase Workspace Fetch Warning]:', err);
    return null;
  }
}

