/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { analyzeFinancialSnapshot } from './analyzer';
import {
  buildDataIntegrityReportSections,
  evaluateDiagnosticIntegrity,
} from './dataIntegrity';
import { detectTopTwoProblems } from './diagnostics';
import { runNisabEvaluationEngine } from './evaluationEngine';
import { calculateBeforeAfterComparison } from './financialCalculator';
import { runNisabFinancialEngine } from './financialEngine';
import { runNisabProblemDetectionEngine } from './problemDetectionEngine';
import { NISAB_DIAGNOSTIC_QUESTIONS } from './questions';
import { generateActionableRecommendations, recommendDigitalTools } from './recommendations';
import { calculateMaturityScore } from './scoring';
import {
  buildMaturityBreakdown,
  buildNisabSmartRead,
  buildTopThreeActionableSteps,
} from './smartReport';
import {
  AiDiagnosticFinding,
  DiagnosticSessionRecord,
  FieldSourceType,
  FinancialEngineConfig,
  FinancialPeriodInput,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  ResolvedClarificationRecord,
} from './types';

export * from './types';
export { NISAB_DIAGNOSTIC_QUESTIONS } from './questions';
export { analyzeFinancialSnapshot } from './analyzer';
export { calculateMaturityScore } from './scoring';
export { detectTopTwoProblems } from './diagnostics';
export {
  generateActionableRecommendations,
  recommendDigitalTools,
} from './recommendations';
export {
  ABAYA_CASE_STUDY_ANSWERS,
  SAMPLE_DEMO_ANSWERS,
  buildSevenDayActionPlan,
  type SevenDayPlanStep,
} from './sampleData';
export {
  SUPPORTED_CURRENCIES,
  UNIT_SUSPICIOUS_MAX_SAR,
  MONTHLY_REVENUE_SUSPICIOUS_MAX_SAR,
  MONTHLY_ORDERS_SUSPICIOUS_MAX,
  CASH_RUNWAY_SUSPICIOUS_MAX_MONTHS,
  TOOLS_BUDGET_USD_SUSPICIOUS_MAX,
  parseStrictNumericInput,
  validateCurrencyCode,
  validateUnitPricingIntegrity,
  evaluateDiagnosticIntegrity,
  applyClarificationResolution,
  buildDataIntegrityReportSections,
  type StrictNumericParseResult,
  type CurrencyValidationResult,
  type UnitPricingIntegrityCheck,
  type EvaluateIntegrityOptions,
} from './dataIntegrity';
export {
  calculateUnitEconomics,
  calculateBeforeAfterComparison,
  buildLowProfitMarginAlert,
  type UnitEconomicsInput,
  type UnitEconomicsResult,
  type BreakEvenStatus,
  type TargetPriceStatus,
} from './financialCalculator';
export {
  buildMaturityBreakdown,
  buildNisabSmartRead,
  buildTopThreeActionableSteps,
} from './smartReport';
export {
  NISAB_ADVISOR_SYSTEM_PROMPT,
  buildNisabAdvisorSystemInstruction,
  type NisabPromptContextInput,
} from './prompts';
export {
  deriveUnitEconomicsFromAnswers,
  buildDiagnosticPricingSummary,
  generateNisabExecutiveReport,
  formatExecutiveReportMarkdown,
  type DiagnosticPricingSummary,
  type NisabExecutiveReport,
} from './report';
export {
  SECTOR_BENCHMARKS,
  compareStoreToIndustryBenchmark,
  mergeSmartImportIntoAnswers,
  type SectorBenchmarkProfile,
  type BenchmarkMetricComparison,
  type IndustryBenchmarkReport,
  type SmartImportExtractedData,
  type SmartImportFlaggedField,
} from './benchmarks';
export {
  DEFAULT_UNCONFIGURED_FINANCIAL_CONFIG,
  diagnosticAnswersToFinancialPeriod,
  evaluateFinancialPeriod,
  compareFinancialPeriods,
  runNisabFinancialEngine,
} from './financialEngine';
export { runNisabEvaluationEngine } from './evaluationEngine';
export { runNisabProblemDetectionEngine } from './problemDetectionEngine';
export {
  AI_DIAGNOSTIC_CATEGORY_LABELS_AR,
  createInitialConversationalState,
  normalizeArabicUserMessage,
  isRepeatedUserMessage,
  mergeConversationalSignalsIntoAnswers,
  determineCoveredDiagnosticTopics,
  inferNextDiagnosticStage,
  getDiagnosticProgressInfo,
  extractDeterministicArabicSignals,
  buildConversationalStepObservation,
  mergeAiDiagnosticFindings,
  filterNonRepetitiveFollowUps,
  generateWizardStepObservation,
  type DiagnosticProgressInfo,
  type WizardStepObservation,
} from './conversationalDiagnostic';
export {
  RULE_BASED_FALLBACK_BADGE_AR,
  RULE_BASED_CHAT_BADGE_AR,
  MULTI_ITEM_OR_BUNDLE_HINT,
  parseUnitEconomicsPatchFromText,
  buildCostDriversFromUnitEconomics,
  buildDeterministicDashboardFallback,
  buildDeterministicWizardFallback,
  buildDeterministicChatFallback,
  type DeterministicCostDriverItem,
  type DeterministicFallbackProblem,
  type DeterministicDashboardFallback,
  type DeterministicWizardFallback,
  type DeterministicChatFallback,
} from './ruleBasedFallback';

export interface RunNisabDiagnosticOptions {
  previousPeriod?: FinancialPeriodInput | null;
  financialConfig?: Partial<FinancialEngineConfig>;
  aiFindings?: AiDiagnosticFinding[];
  rawInputs?: Record<string, unknown>;
  source?: FieldSourceType;
  resolvedClarifications?: ResolvedClarificationRecord[];
  askedClarificationIds?: string[];
  allowConfirmedSuspiciousValues?: boolean;
}

/**
 * Executes the full Al-Nisab AI (نِصاب) deterministic diagnostic & intelligence pipeline:
 * 0. Strict Data Integrity & Verification Ledger (blocks invalid inputs & pauses suspicious ones)
 * 1. Financial snapshot (Facts vs. Estimates vs. Missing Data)
 * 2. 100-point Financial & Digital Maturity Scoring (legacy compatibility)
 * 3. Top 2 highest-impact profit/operational problems + solutions
 * 4. Prioritized actionable Arabic recommendations & 2-3 digital tools
 * 5. Financial Engine (exact formulas, period comparison, financial risks)
 * 6. Evaluation Engine (7 weighted commercial pillars + insufficient-data + integrity gate)
 * 7. Intelligent Problem Detection Engine (9 domains, root-cause separation, cross-links)
 * 8. Official Smart Read, Maturity Breakdown, Top 3 Actions & BEFORE/AFTER Unit Comparison
 * 9. 6-Section Data Integrity Report Classification
 */
export function runNisabDiagnostic(
  answers: NisabDiagnosticAnswers,
  options: RunNisabDiagnosticOptions = {}
): NisabAnalysisResult {
  const integrityReport = evaluateDiagnosticIntegrity(answers, {
    rawInputs: options.rawInputs,
    source: options.source,
    resolvedClarifications: options.resolvedClarifications,
    askedClarificationIds: options.askedClarificationIds,
    allowConfirmedSuspiciousValues: options.allowConfirmedSuspiciousValues,
  });

  const financialSnapshot = analyzeFinancialSnapshot(answers, integrityReport);
  const maturityScore = calculateMaturityScore(answers, financialSnapshot);
  const topTwoProblems = detectTopTwoProblems(answers, financialSnapshot);
  const recommendations = generateActionableRecommendations(
    answers,
    financialSnapshot,
    maturityScore,
    topTwoProblems
  );
  const recommendedTools = recommendDigitalTools(
    answers,
    financialSnapshot,
    topTwoProblems
  );

  const unitExample = answers.q3CogsPricing.unitExample;
  const resolvedIds = (options.resolvedClarifications ?? []).map((r) => r.clarificationId);
  const beforeAfterSummary =
    unitExample &&
    (unitExample.productCostSar !== null ||
      unitExample.packagingCostSar !== null ||
      unitExample.deliveryCostSar !== null ||
      unitExample.sellingPriceSar !== null)
      ? calculateBeforeAfterComparison({
          unitExample: {
            ...unitExample,
            currencyCode:
              unitExample.currencyCode ??
              answers.currencyCode ??
              answers.q1BusinessProfile.currencyCode,
          },
          targetNetMarginPercent: 25,
          assumptions: {
            adCostPerOrderSar: null,
            wasteAndReturnPerOrderSar: null,
            paymentFeePercent: null,
            platformOrFixedFeePerOrderSar: null,
            taxPercent: null,
            laborCostPerOrderSar: null,
          },
          confirmedClarificationIds: resolvedIds,
          allowCostExceedingPriceConfirmed: options.allowConfirmedSuspiciousValues,
          allowOutlierConfirmed: options.allowConfirmedSuspiciousValues,
        })
      : undefined;

  const maturityBreakdown = buildMaturityBreakdown(
    answers,
    financialSnapshot,
    maturityScore
  );
  const smartRead = buildNisabSmartRead(answers, {
    financialSnapshot,
    topTwoProblems,
    beforeAfterSummary,
  });
  const topThreeActions = buildTopThreeActionableSteps(answers, {
    financialSnapshot,
    beforeAfterSummary,
  });

  const legacyBase: NisabAnalysisResult = {
    schemaVersion: '2.0.0',
    evaluatedAt: new Date().toISOString(),
    financialSnapshot,
    maturityScore,
    topTwoProblems,
    recommendations,
    recommendedTools,
    beforeAfterSummary,
    maturityBreakdown,
    smartRead,
    topThreeActions,
  };

  const financialReport = runNisabFinancialEngine({
    answers,
    snapshot: financialSnapshot,
    previousPeriod: options.previousPeriod,
    config: options.financialConfig,
    integrityReport,
  });

  const evaluationResult = runNisabEvaluationEngine({
    answers,
    financialSnapshot,
    financialReport,
    legacyMaturityAnalysis: legacyBase,
    aiFindings: options.aiFindings,
    integrityReport,
  });

  const problemDetectionReport = runNisabProblemDetectionEngine({
    answers,
    financialReport,
    evaluationResult,
    aiFindings: options.aiFindings,
    integrityReport,
  });

  const fullResult: NisabAnalysisResult = {
    ...legacyBase,
    financialReport,
    evaluationResult,
    problemDetectionReport,
    integrityReport,
  };

  integrityReport.reportSections = buildDataIntegrityReportSections(
    fullResult,
    integrityReport
  );

  return fullResult;
}

/**
 * Builds a complete, persistence-ready DiagnosticSessionRecord storing
 * both the client's 6 answers and the full structured diagnostic output.
 */
export function createDiagnosticSessionRecord(
  sessionId: string,
  answers: NisabDiagnosticAnswers,
  options: RunNisabDiagnosticOptions = {}
): DiagnosticSessionRecord {
  const now = new Date().toISOString();
  const analysis = runNisabDiagnostic(answers, options);

  return {
    sessionId,
    createdAt: now,
    updatedAt: now,
    answers,
    originalAnswersSnapshot: structuredClone(answers),
    confirmedClarifications: options.resolvedClarifications ?? [],
    analysis,
  };
}

export { NISAB_DIAGNOSTIC_QUESTIONS as diagnosticQuestions };
