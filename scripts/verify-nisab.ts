/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import {
  ABAYA_CASE_STUDY_ANSWERS,
  applyClarificationResolution,
  buildConversationalStepObservation,
  buildDiagnosticPricingSummary,
  buildNisabAdvisorSystemInstruction,
  buildSevenDayActionPlan,
  buildTopThreeActionableSteps,
  calculateBeforeAfterComparison,
  calculateUnitEconomics,
  compareFinancialPeriods,
  compareStoreToIndustryBenchmark,
  createDiagnosticSessionRecord,
  createInitialConversationalState,
  determineCoveredDiagnosticTopics,
  diagnosticAnswersToFinancialPeriod,
  evaluateDiagnosticIntegrity,
  evaluateFinancialPeriod,
  extractDeterministicArabicSignals,
  filterNonRepetitiveFollowUps,
  formatExecutiveReportMarkdown,
  generateNisabExecutiveReport,
  generateWizardStepObservation,
  getDiagnosticProgressInfo,
  inferNextDiagnosticStage,
  isRepeatedUserMessage,
  mergeAiDiagnosticFindings,
  mergeConversationalSignalsIntoAnswers,
  normalizeArabicUserMessage,
  parseStrictNumericInput,
  runNisabDiagnostic,
  runNisabFinancialEngine,
  SAMPLE_DEMO_ANSWERS,
  validateCurrencyCode,
  type AiDiagnosticFinding,
  type NisabDiagnosticAnswers,
} from '../src/core/nisab';
import {
  detectChatIntegrityAnomalies,
  extractConversationalDiagnosticInsights,
  validateStructuredDiagnosticPayload,
} from '../server/aiDiagnosticEngine';
import {
  buildSafeUserFacingAiError,
  extractRealErrorDetails,
  isRetryableNetworkOrServerError,
} from '../server/aiErrorHandling';
import {
  getConversationalDiagnostic,
  getDiagnosticBySession,
  getFinancialPeriodsBySession,
} from '../server/db';
import {
  validateChatMessageInput,
  validateClarificationResolutionPayload,
  validateDiagnosticAnswers,
  validateDiagnosticDraftInput,
  validatePlanDaysInput,
  validateResolvedClarificationsArray,
  validateWizardStepAnalyzePayload,
} from '../server/validation';
import { checkChatRateLimit } from '../server/session';

function createHealthyStoreAnswers(): NisabDiagnosticAnswers {
  return {
    q1BusinessProfile: {
      storeName: 'متجر النمو المستقر',
      sector: 'fashion_apparel',
      primaryChannel: 'standalone_store',
      averageSellingPriceSar: 250,
    },
    q2SalesRevenue: {
      monthlyRevenueSar: 100000,
      monthlyOrdersCount: 400,
      revenueStability: 'steady',
    },
    q3CogsPricing: {
      monthlyCogsSar: 40000,
      estimatedCogsPercent: null,
      includesPackagingAndShippingInCost: 'yes',
      pricingMethod: 'value_and_margin',
    },
    q4OperatingExpenses: {
      monthlyFixedOpexSar: 10000,
      monthlyMarketingSpendSar: 8000,
      tracksMarketingRoi: 'yes',
    },
    q5OperationsManagement: {
      operationsSystem: 'integrated_erp',
      accountingLevel: 'accounting_software',
      paymentAndShippingAutomation: 'automated',
    },
    q6BudgetCapacity: {
      available90DayBudgetSar: 25000,
      cashRunwayMonths: 6,
      primaryGoal: 'increase_net_profit',
    },
  };
}

async function runTests() {
  // -------------------------------------------------------------------------
  // 1. Validation & Rate Limiting Checks
  // -------------------------------------------------------------------------
  assert.equal(validateDiagnosticAnswers(SAMPLE_DEMO_ANSWERS).ok, true);
  const badPayload = structuredClone(SAMPLE_DEMO_ANSWERS);
  badPayload.q2SalesRevenue.monthlyRevenueSar = -100;
  assert.equal(validateDiagnosticAnswers(badPayload).ok, false);
  assert.equal(validateChatMessageInput('   ').ok, false);
  assert.equal(validatePlanDaysInput([1, 7]).ok, true);
  assert.equal(validatePlanDaysInput([0, 9]).ok, false);
  assert.equal(validateDiagnosticDraftInput(2, SAMPLE_DEMO_ANSWERS).ok, true);
  assert.equal(validateDiagnosticDraftInput(9, SAMPLE_DEMO_ANSWERS).ok, false);
  assert.equal(checkChatRateLimit('test_rate_session', 2), true);
  assert.equal(checkChatRateLimit('test_rate_session', 2), true);
  assert.equal(checkChatRateLimit('test_rate_session', 2), false);

  // -------------------------------------------------------------------------
  // 2. Unit Economics Calculator (Manual vs Programmatic Verification)
  // -------------------------------------------------------------------------
  const scenarioA = calculateUnitEconomics({
    sellingPriceSar: 120,
    productCostSar: 50,
    packagingCostSar: 5,
    shippingCostSar: 15,
    paymentFeePercent: 2.5,
    paymentFixedFeeSar: 1,
    adCostPerSaleSar: 20,
    returnRatePercent: 10,
    returnHandlingCostPerReturnSar: 30,
    monthlyFixedOpexSar: 6000,
    targetContributionMarginPercent: 25,
  });

  assert.equal(scenarioA.status, 'complete');
  assert.equal(scenarioA.costBreakdown.paymentFeeAmountSar, 4);
  assert.equal(scenarioA.costBreakdown.expectedReturnCostPerSaleSar, 3);
  assert.equal(scenarioA.costBreakdown.totalVariableCostPerUnitSar, 97);
  assert.equal(scenarioA.profitability.contributionMarginPerUnitSar, 23);
  assert.equal(scenarioA.profitability.contributionMarginPercent, 19.17);
  assert.equal(scenarioA.breakEven.breakEvenUnits, 261);
  assert.equal(scenarioA.breakEven.breakEvenRevenueSar, 31320);
  assert.equal(scenarioA.targetPricing.recommendedSellingPriceSar, 129.66);

  const scenarioB = calculateUnitEconomics({
    sellingPriceSar: 85,
    productCostSar: 50,
    packagingCostSar: 5,
    shippingCostSar: 15,
    paymentFeePercent: 2.5,
    paymentFixedFeeSar: 1,
    adCostPerSaleSar: 20,
    returnRatePercent: 10,
    returnHandlingCostPerReturnSar: 30,
    monthlyFixedOpexSar: 6000,
    targetContributionMarginPercent: 25,
  });
  assert.equal(scenarioB.profitability.isSellingAtLoss, true);
  assert.equal(scenarioB.profitability.contributionMarginPerUnitSar, -11.13);
  assert.equal(scenarioB.breakEven.status, 'unreachable_negative_margin');

  const scenarioC = calculateUnitEconomics({
    sellingPriceSar: 120,
    productCostSar: 50,
    packagingCostSar: 5,
    shippingCostSar: 15,
    paymentFeePercent: 2.5,
    paymentFixedFeeSar: 1,
    adCostPerSaleSar: 20,
    returnRatePercent: null,
    returnHandlingCostPerReturnSar: null,
    monthlyFixedOpexSar: null,
    targetContributionMarginPercent: 25,
  });
  assert.equal(scenarioC.status, 'partial_without_returns');
  assert.equal(scenarioC.costBreakdown.expectedReturnCostPerSaleSar, null);
  assert.equal(scenarioC.costBreakdown.totalVariableCostPerUnitSar, 94);

  const invalidFeeResult = calculateUnitEconomics({
    sellingPriceSar: 120,
    productCostSar: 50,
    packagingCostSar: 5,
    shippingCostSar: 15,
    paymentFeePercent: 120,
    paymentFixedFeeSar: 1,
    adCostPerSaleSar: 20,
    returnRatePercent: null,
    returnHandlingCostPerReturnSar: null,
    monthlyFixedOpexSar: null,
    targetContributionMarginPercent: 25,
  });
  assert.equal(invalidFeeResult.status, 'invalid_input');

  // -------------------------------------------------------------------------
  // 3. NISAB Financial Engine Tests (Formulas, Zero/Null/Negative, Cross-Period)
  // -------------------------------------------------------------------------
  const verifiedPeriodSummary = evaluateFinancialPeriod({
    periodLabel: 'فبراير',
    monthlyRevenueSar: 50000,
    monthlyOrdersCount: 250,
    monthlyCogsSar: 20000,
    estimatedCogsPercent: null,
    monthlyFixedOpexSar: 10000,
    monthlyMarketingSpendSar: 5000,
  });
  assert.equal(verifiedPeriodSummary.totalRevenue.value, 50000);
  assert.equal(verifiedPeriodSummary.cogs.value, 20000);
  assert.equal(verifiedPeriodSummary.operatingExpenses.value, 15000);
  assert.equal(verifiedPeriodSummary.totalExpenses.value, 35000);
  assert.equal(verifiedPeriodSummary.grossProfit.value, 30000);
  assert.equal(verifiedPeriodSummary.grossProfitMarginPercent.value, 60);
  assert.equal(verifiedPeriodSummary.netProfit.value, 15000);
  assert.equal(verifiedPeriodSummary.netProfitMarginPercent.value, 30);
  assert.equal(verifiedPeriodSummary.averageOrderValue.value, 200);
  assert.equal(verifiedPeriodSummary.breakEven.status, 'calculated');
  assert.equal(verifiedPeriodSummary.breakEven.breakEvenRevenueSar, 20000);

  // Zero Revenue Edge Case (no divide-by-zero, preserves zero expenses burn)
  const zeroRevPeriod = evaluateFinancialPeriod({
    periodLabel: 'صفر مبيعات',
    monthlyRevenueSar: 0,
    monthlyOrdersCount: 0,
    monthlyCogsSar: 0,
    estimatedCogsPercent: null,
    monthlyFixedOpexSar: 6000,
    monthlyMarketingSpendSar: 1000,
  });
  assert.equal(zeroRevPeriod.totalRevenue.value, 0);
  assert.equal(zeroRevPeriod.grossProfitMarginPercent.status, 'not_applicable');
  assert.equal(zeroRevPeriod.grossProfitMarginPercent.value, null);
  assert.equal(zeroRevPeriod.netProfit.value, -7000);
  assert.equal(zeroRevPeriod.netProfitMarginPercent.status, 'not_applicable');
  assert.equal(zeroRevPeriod.breakEven.status, 'zero_revenue');

  // Zero Expenses Edge Case
  const zeroExpPeriod = evaluateFinancialPeriod({
    periodLabel: 'صفر مصاريف',
    monthlyRevenueSar: 12000,
    monthlyOrdersCount: 60,
    monthlyCogsSar: 0,
    estimatedCogsPercent: null,
    monthlyFixedOpexSar: 0,
    monthlyMarketingSpendSar: 0,
  });
  assert.equal(zeroExpPeriod.totalExpenses.value, 0);
  assert.equal(zeroExpPeriod.netProfit.value, 12000);
  assert.equal(zeroExpPeriod.netProfitMarginPercent.value, 100);

  // Partial OPEX Edge Case (must NEVER fabricate missing marketing as 0)
  const partialOpexPeriod = evaluateFinancialPeriod({
    periodLabel: 'مصاريف جزئية',
    monthlyRevenueSar: 20000,
    monthlyOrdersCount: 100,
    monthlyCogsSar: 8000,
    estimatedCogsPercent: null,
    monthlyFixedOpexSar: 3000,
    monthlyMarketingSpendSar: null,
  });
  assert.equal(partialOpexPeriod.operatingExpenses.status, 'partial');
  assert.equal(partialOpexPeriod.totalExpenses.value, null);
  assert.equal(partialOpexPeriod.netProfit.value, null);

  // Invalid negative values safely rejected -> treated as missing
  const negativeInputPeriod = evaluateFinancialPeriod({
    periodLabel: 'قيم سالبة شاذة',
    monthlyRevenueSar: -5000,
    monthlyOrdersCount: -10,
    monthlyCogsSar: -100,
    estimatedCogsPercent: 140,
    monthlyFixedOpexSar: null,
    monthlyMarketingSpendSar: null,
  });
  assert.equal(negativeInputPeriod.totalRevenue.status, 'missing');
  assert.equal(negativeInputPeriod.cogs.status, 'missing');

  // Cross-period Comparison (Revenue Decline + Unusual Expense Spike)
  const prevPeriod = {
    periodLabel: 'يناير',
    monthlyRevenueSar: 60000,
    monthlyOrdersCount: 300,
    monthlyCogsSar: 20000,
    estimatedCogsPercent: null,
    monthlyFixedOpexSar: 6000,
    monthlyMarketingSpendSar: 4000,
  };
  const currDeclinePeriod = evaluateFinancialPeriod({
    periodLabel: 'فبراير',
    monthlyRevenueSar: 45000,
    monthlyOrdersCount: 225,
    monthlyCogsSar: 22000,
    estimatedCogsPercent: null,
    monthlyFixedOpexSar: 10000,
    monthlyMarketingSpendSar: 8000,
  });
  const periodDiff = compareFinancialPeriods(currDeclinePeriod, prevPeriod);
  assert.equal(periodDiff.hasPreviousPeriod, true);
  assert.equal(periodDiff.revenueDeltaPercent, -25);
  assert.equal(periodDiff.revenueDeclineDetected, true);
  assert.equal(periodDiff.unusualExpenseSpikeDetected, true);

  const finEngineWithConfigCheck = runNisabFinancialEngine({
    answers: createHealthyStoreAnswers(),
    previousPeriod: prevPeriod,
  });
  assert.ok(finEngineWithConfigCheck.configWarningsAr.length >= 2);
  assert.equal(finEngineWithConfigCheck.periodComparison.hasPreviousPeriod, true);

  // -------------------------------------------------------------------------
  // 4. NISAB Evaluation Engine (7 Pillars = 100%, Sufficiency Gate, AI Sync)
  // -------------------------------------------------------------------------
  const demoAnalysis = runNisabDiagnostic(SAMPLE_DEMO_ANSWERS);
  assert.ok(demoAnalysis.evaluationResult, 'Evaluation result must be populated');
  const weightSum = demoAnalysis.evaluationResult!.pillars.reduce(
    (sum, p) => sum + p.weightPercent,
    0
  );
  assert.equal(weightSum, 100, '7 evaluation pillars must sum strictly to 100%');
  assert.equal(demoAnalysis.evaluationResult!.pillars.length, 7);
  assert.ok(
    demoAnalysis.evaluationResult!.finalScore !== null &&
      demoAnalysis.evaluationResult!.finalScore >= 0 &&
      demoAnalysis.evaluationResult!.finalScore <= 100
  );

  // Strict Insufficient Data Gate: must NOT grant fake finalScore
  const sparseAnswers = structuredClone(SAMPLE_DEMO_ANSWERS);
  sparseAnswers.q2SalesRevenue.monthlyRevenueSar = null;
  sparseAnswers.q2SalesRevenue.monthlyOrdersCount = null;
  sparseAnswers.q3CogsPricing.monthlyCogsSar = null;
  sparseAnswers.q4OperatingExpenses.monthlyFixedOpexSar = null;
  sparseAnswers.q6BudgetCapacity.available90DayBudgetSar = null;

  const sparseAnalysis = runNisabDiagnostic(sparseAnswers);
  assert.equal(sparseAnalysis.evaluationResult?.evaluationStatus, 'insufficient_data');
  assert.equal(sparseAnalysis.evaluationResult?.finalScore, null);
  assert.ok((sparseAnalysis.evaluationResult?.blockingMissingDataAr.length ?? 0) > 0);
  const sparsePricing = buildDiagnosticPricingSummary(sparseAnswers, sparseAnalysis);
  assert.equal(sparsePricing.unitProductCostSar, null);
  assert.equal(sparsePricing.grossMarginPercent, null);

  // -------------------------------------------------------------------------
  // 5. Intelligent Problem Detection Engine (Healthy vs Multi-Problem vs Contradictions)
  // -------------------------------------------------------------------------
  const healthyAnswers = createHealthyStoreAnswers();
  const healthyAnalysis = runNisabDiagnostic(healthyAnswers);
  assert.equal(
    healthyAnalysis.problemDetectionReport?.problemsCount,
    0,
    'Healthy store with clean margins, tracking, ERP & accounting should have 0 detected problems'
  );
  assert.ok(healthyAnalysis.problemDetectionReport?.healthyStoreMessageAr);

  // Multi-problem + Contradiction + Duplicate prevention + AI linkage
  const contradictoryAnswers = createHealthyStoreAnswers();
  contradictoryAnswers.q3CogsPricing.monthlyCogsSar = 90000; // GM = 10% while pricingMethod = 'value_and_margin'!
  contradictoryAnswers.q4OperatingExpenses.monthlyFixedOpexSar = 15000;
  contradictoryAnswers.q4OperatingExpenses.monthlyMarketingSpendSar = 20000; // Net loss + high ad spend
  contradictoryAnswers.q4OperatingExpenses.tracksMarketingRoi = 'no';
  contradictoryAnswers.q5OperationsManagement.operationsSystem = 'manual_chat';
  contradictoryAnswers.q5OperationsManagement.accountingLevel = 'none';
  contradictoryAnswers.q5OperationsManagement.paymentAndShippingAutomation = 'manual';
  contradictoryAnswers.q6BudgetCapacity.cashRunwayMonths = 0.5;

  const sampleAiFindings: AiDiagnosticFinding[] = [
    {
      id: 'ai_inv_1',
      category: 'poor_inventory_management',
      titleAr: 'تكدس مخزون موسمي',
      evidence: ['مخزون راكد بقيمة تتجاوز مبيعات شهرين'],
      explanation: 'رأس المال مقيد في مقاسات بطيئة الحركة.',
      confidenceLevel: 'high',
      isFactVerified: true,
      missingInformation: ['معدل دوران المخزون'],
      followUpQuestions: [],
      detectedAt: new Date().toISOString(),
    },
    {
      id: 'ai_ret_1',
      category: 'weak_customer_retention',
      titleAr: 'انخفاض تكرار الشراء',
      evidence: ['معظم الطلبات من عملاء جدد عبر الإعلانات'],
      explanation: 'عدم وجود حملات إعادة استهداف للعملاء السابقين.',
      confidenceLevel: 'medium',
      isFactVerified: false,
      missingInformation: ['نسبة تكرار الشراء'],
      followUpQuestions: [],
      detectedAt: new Date().toISOString(),
    },
  ];

  const multiProblemAnalysis = runNisabDiagnostic(contradictoryAnswers, {
    previousPeriod: diagnosticAnswersToFinancialPeriod(healthyAnswers, 'الشهر السابق'),
    aiFindings: sampleAiFindings,
  });

  const pReport = multiProblemAnalysis.problemDetectionReport!;
  assert.ok(pReport.problemsCount >= 6, 'Multi-problem store must surface multiple verified problems');
  assert.ok(pReport.contradictionWarningsAr.length >= 1, 'Must flag answer-vs-math contradiction');
  assert.ok(pReport.relationships.length >= 1, 'Must construct cross-problem causal relationships');

  // Verify no duplicate problem IDs & confirmed vs possible root-cause separation
  assert.ok(
    pReport.problems.every((p) => p.rootCauses.length > 0 && p.supportingEvidence.length > 0),
    'Every detected problem must have root causes and supporting evidence'
  );

  // Verify AI penalty sync capped cleanly on inventory & evaluation pillars
  const invPillar = multiProblemAnalysis.evaluationResult!.pillars.find(
    (p) => p.id === 'inventory_management'
  );
  assert.ok(invPillar && invPillar.aiFindingsLinked.includes('ai_inv_1'));

  // -------------------------------------------------------------------------
  // 6. Conversational Diagnostic Engine (5 Scenarios + Repeated Message + Guardrails)
  // -------------------------------------------------------------------------
  const convState = createInitialConversationalState('conv_test_1');
  convState.lastUserMessageNormalized = normalizeArabicUserMessage('مبيعاتي نزلت هذا الشهر إلى 20 ألف ريال');
  assert.equal(
    isRepeatedUserMessage(convState, '  مبيعاتي   نزلت هذا الشهر الي 20 الف ريال  '),
    true,
    'Normalized Arabic repeated-message detector must catch duplicates'
  );
  assert.equal(isRepeatedUserMessage(convState, 'كم تبلغ تكلفة البضاعة؟'), false);

  const uniqueFollowUps = filterNonRepetitiveFollowUps(
    [
      'كم تبلغ تكلفة البضاعة شهرياً؟',
      'كم تبلغ تكلفة البضاعة شهرياً؟',
      'ما هو متوسط قيمة الطلب؟',
    ],
    ['كم تبلغ تكلفة البضاعة شهريا؟']
  );
  assert.deepEqual(uniqueFollowUps, ['ما هو متوسط قيمة الطلب؟']);

  // Merge conversational signals into missing fields without overwriting verified wizard answers
  const mergedWithSignals = mergeConversationalSignalsIntoAnswers(sparseAnswers, {
    monthlyRevenueSar: 42000,
    monthlyCogsSar: 21000,
    sector: 'electronics', // Should NOT overwrite sparseAnswers.q1BusinessProfile.sector
  });
  assert.ok(mergedWithSignals);
  assert.equal(mergedWithSignals!.q2SalesRevenue.monthlyRevenueSar, 42000);
  assert.equal(mergedWithSignals!.q3CogsPricing.monthlyCogsSar, 21000);
  assert.equal(mergedWithSignals!.q1BusinessProfile.sector, sparseAnswers.q1BusinessProfile.sector);

  const covered = determineCoveredDiagnosticTopics(mergedWithSignals, {});
  assert.ok(covered.includes('sales_revenue'));
  assert.equal(inferNextDiagnosticStage(['business_profile', 'sales_revenue'], false), 'cogs_pricing');

  // Deduplication of findings across turns
  const mergedFindings = mergeAiDiagnosticFindings(sampleAiFindings, [
    {
      ...sampleAiFindings[0],
      evidence: ['مخزون راكد بقيمة تتجاوز مبيعات شهرين', 'تأخر تصريف 30% من الأصناف'],
    },
  ]);
  assert.equal(mergedFindings.length, 2);
  assert.equal(mergedFindings[0].evidence.length, 2);

  // Sanitization rejects invalid categories, negative numbers, and ungrounded findings without evidence
  const sanitizedAi = validateStructuredDiagnosticPayload(
    {
      replyAr: 'تم تحليل ردك.',
      extractedSignals: {
        monthlyRevenueSar: -999,
        monthlyCogsSar: 15000,
        sector: 'invalid_sector',
      },
      detectedFindings: [
        {
          category: 'fake_category',
          titleAr: 'وهمية',
          evidence: ['دليل'],
          explanation: 'شرح',
          confidenceLevel: 'high',
          isFactVerified: true,
        },
        {
          category: 'declining_sales',
          titleAr: 'بلا دليل',
          evidence: [],
          explanation: 'يجب رفضها لغياب الدليل',
          confidenceLevel: 'high',
          isFactVerified: true,
        },
        {
          category: 'low_profitability',
          titleAr: 'ضعف هامش الربح',
          evidence: ['هامش صافي منخفض'],
          explanation: 'المصاريف تستهلك الهامش',
          confidenceLevel: 'medium',
          isFactVerified: false,
        },
      ],
      followUpQuestions: ['ما هي مصاريفك الثابتة؟'],
      isDiagnosticComplete: false,
    },
    'رد احتياطي'
  );
  assert.equal(sanitizedAi.extractedSignals.monthlyRevenueSar, undefined);
  assert.equal(sanitizedAi.extractedSignals.monthlyCogsSar, 15000);
  assert.equal(sanitizedAi.extractedSignals.sector, undefined);
  assert.equal(sanitizedAi.detectedFindings.length, 1);
  assert.equal(sanitizedAi.detectedFindings[0].category, 'low_profitability');

  // -------------------------------------------------------------------------
  // 7. Legacy Alpha Reports, Benchmarks, 7-Day Plan, Prompt & DB Isolation
  // -------------------------------------------------------------------------
  const sevenDayPlan = buildSevenDayActionPlan(SAMPLE_DEMO_ANSWERS, demoAnalysis);
  assert.equal(sevenDayPlan.length, 7);
  const report = generateNisabExecutiveReport({
    answers: SAMPLE_DEMO_ANSWERS,
    analysis: demoAnalysis,
  });
  assert.equal(report.topTwoProblems.length, 2);
  const bench = compareStoreToIndustryBenchmark(SAMPLE_DEMO_ANSWERS, demoAnalysis);
  assert.ok(bench.metrics.find((m) => m.id === 'marketing_ratio')?.storeValue !== null);
  const sysPrompt = buildNisabAdvisorSystemInstruction({
    storeName: report.storeSummary.storeName,
    maturityScore: report.maturityAssessment.totalScore,
    executiveReport: report,
  });
  assert.ok(sysPrompt.includes('نِصاب'));

  // Session Isolation checks (no cross-session leakage)
  assert.equal(getDiagnosticBySession('non_existent_iso_A'), null);
  assert.deepEqual(getFinancialPeriodsBySession('non_existent_iso_A'), []);
  assert.equal(getConversationalDiagnostic('non_existent_iso_A').findings.length, 0);

  // -------------------------------------------------------------------------
  // 8. Official Abaya Case Study, BEFORE/AFTER Calculator & Smart Report Tests
  // -------------------------------------------------------------------------
  assert.equal(validateDiagnosticAnswers(ABAYA_CASE_STUDY_ANSWERS).ok, true);
  const abayaAnalysis = runNisabDiagnostic(ABAYA_CASE_STUDY_ANSWERS);

  // Preserves strict Evaluation Gate (no fake final score when monthly P&L totals are missing)
  assert.equal(abayaAnalysis.evaluationResult?.evaluationStatus, 'insufficient_data');
  assert.equal(abayaAnalysis.evaluationResult?.finalScore, null);

  // BEFORE NISAB unit clarity: 40 + 2.5 + 5 = 47.5 direct; 60 - 47.5 = 12.5 apparent (20.83%)
  assert.equal(abayaAnalysis.beforeAfterSummary?.status, 'calculated');
  assert.equal(abayaAnalysis.beforeAfterSummary?.beforeNisab.totalKnownDirectCostSar, 47.5);
  assert.equal(
    abayaAnalysis.beforeAfterSummary?.beforeNisab.apparentProfitBeforeUnrecordedSar,
    12.5
  );
  assert.equal(abayaAnalysis.beforeAfterSummary?.beforeNisab.apparentMarginPercent, 20.83);
  assert.equal(abayaAnalysis.beforeAfterSummary?.beforeNisab.unrecordedCostItemsAr.length, 6);

  // AFTER NISAB with explicit optional assumptions (zero silent assumptions)
  const modeledBeforeAfter = calculateBeforeAfterComparison({
    unitExample: ABAYA_CASE_STUDY_ANSWERS.q3CogsPricing.unitExample,
    targetNetMarginPercent: 25,
    assumptions: {
      adCostPerOrderSar: 8,
      wasteAndReturnPerOrderSar: 2,
      paymentFeePercent: 2.5,
      platformOrFixedFeePerOrderSar: null,
      taxPercent: null,
      laborCostPerOrderSar: null,
    },
  });
  assert.equal(modeledBeforeAfter.status, 'calculated');
  assert.equal(modeledBeforeAfter.afterNisab.suggestedSellingPriceSar, 79.31);
  assert.equal(modeledBeforeAfter.afterNisab.modeledTotalUnitCostAtSuggestedPriceSar, 59.48);
  assert.equal(modeledBeforeAfter.afterNisab.projectedNetProfitPerUnitSar, 19.83);
  assert.equal(modeledBeforeAfter.afterNisab.unmodeledCostsMissingAr.length, 3);

  // Wizard immediate Arabic diagnostic observations
  const step1Obs = generateWizardStepObservation(1, ABAYA_CASE_STUDY_ANSWERS);
  assert.equal(step1Obs.tone, 'warning');
  const step2Obs = generateWizardStepObservation(2, ABAYA_CASE_STUDY_ANSWERS);
  assert.equal(step2Obs.knownUnitCostSar, 47.5);
  assert.equal(step2Obs.apparentUnitProfitSar, 12.5);

  // Maturity Breakdown, NISAB Smart Read & Top 3 Actions constrained to $30/mo & solo load
  assert.ok((abayaAnalysis.maturityBreakdown?.strongAreasAr.length ?? 0) >= 1);
  assert.ok((abayaAnalysis.maturityBreakdown?.weakAreasAr.length ?? 0) >= 3);
  assert.ok((abayaAnalysis.maturityBreakdown?.missingInfoAr.length ?? 0) >= 4);
  assert.ok(abayaAnalysis.smartRead?.summaryAr.includes('12.5'));
  assert.equal(abayaAnalysis.topThreeActions?.length, 3);
  assert.ok(abayaAnalysis.topThreeActions![0].budgetConstraintNoteAr.includes('30'));

  // Cost estimates must be omitted (null) when no budget/cost basis exists
  const noBudgetAnswers = structuredClone(ABAYA_CASE_STUDY_ANSWERS);
  noBudgetAnswers.q6BudgetCapacity.available90DayBudgetSar = null;
  noBudgetAnswers.q6BudgetCapacity.monthlyToolsBudgetTier = undefined;
  noBudgetAnswers.q6BudgetCapacity.monthlyToolsBudgetUsd = undefined;
  const noBudgetActions = buildTopThreeActionableSteps(noBudgetAnswers, {
    financialSnapshot: abayaAnalysis.financialSnapshot,
    beforeAfterSummary: abayaAnalysis.beforeAfterSummary,
  });
  assert.ok(noBudgetActions.every((act) => act.estimatedCostAr === null));

  // Executive Report integration
  const abayaReport = generateNisabExecutiveReport({
    answers: ABAYA_CASE_STUDY_ANSWERS,
    analysis: abayaAnalysis,
  });
  assert.equal(abayaReport.storeSummary.monthlyToolsBudgetUsd, 30);
  assert.equal(abayaReport.topThreeActions?.length, 3);
  assert.ok(abayaReport.smartRead?.primaryBottleneckTitleAr);

  // -------------------------------------------------------------------------
  // 9. Strict Input Validation, Data Integrity & Clarification Layer (10 Cases)
  // -------------------------------------------------------------------------

  // Case 1: Valid unit inputs (40, 2.5, 5, 60, SAR) -> validated ledger & exact math
  const validIntegrity = evaluateDiagnosticIntegrity(ABAYA_CASE_STUDY_ANSWERS, {
    source: 'user_form',
  });
  assert.equal(validIntegrity.currencyCode, 'SAR');
  assert.equal(validIntegrity.currencyValidationStatus, 'validated');
  assert.equal(validIntegrity.hasBlockingIssues, false);
  assert.equal(abayaAnalysis.beforeAfterSummary?.status, 'calculated');

  // Case 2: Negative cost (-50) -> rejected cleanly (no silent fix or Math.abs)
  const negParse = parseStrictNumericInput('-50', {
    fieldLabelAr: 'تكلفة المنتج',
    allowNegative: false,
  });
  assert.equal(negParse.ok, false);
  assert.equal(negParse.errorType, 'negative_value');

  const negUnitCalc = calculateUnitEconomics({
    sellingPriceSar: 100,
    productCostSar: -50,
    packagingCostSar: 5,
    shippingCostSar: 15,
    paymentFeePercent: 2.5,
    paymentFixedFeeSar: 1,
    adCostPerSaleSar: 10,
    returnRatePercent: null,
    returnHandlingCostPerReturnSar: null,
    monthlyFixedOpexSar: null,
    targetContributionMarginPercent: 25,
  });
  assert.equal(negUnitCalc.status, 'invalid_input');

  const negBaCalc = calculateBeforeAfterComparison({
    unitExample: {
      productCostSar: -50,
      packagingCostSar: 2.5,
      deliveryCostSar: 5,
      sellingPriceSar: 60,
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
  });
  assert.equal(negBaCalc.status, 'invalid_input');

  const negAnswers = structuredClone(ABAYA_CASE_STUDY_ANSWERS);
  negAnswers.q3CogsPricing.unitExample!.productCostSar = -50;
  const negIntegrity = evaluateDiagnosticIntegrity(negAnswers, { source: 'user_form' });
  assert.equal(negIntegrity.overallStatus, 'blocked_invalid');
  assert.ok(negIntegrity.pausedCalculations.includes('unit_economics'));

  // Case 3: Cost exceeding selling price (500 vs 50) -> paused_pending_confirmation & 500 preserved
  const costExceedsAnswers = structuredClone(ABAYA_CASE_STUDY_ANSWERS);
  costExceedsAnswers.q3CogsPricing.unitExample!.productCostSar = 500;
  costExceedsAnswers.q3CogsPricing.unitExample!.sellingPriceSar = 50;
  const costExceedsAnalysis = runNisabDiagnostic(costExceedsAnswers);
  assert.equal(costExceedsAnalysis.beforeAfterSummary?.status, 'paused_pending_confirmation');
  assert.equal(costExceedsAnalysis.beforeAfterSummary?.afterNisab.suggestedSellingPriceSar, null);
  assert.ok(
    costExceedsAnalysis.integrityReport?.pendingClarifications.some(
      (c) =>
        c.id === 'clarify_unit_cost_exceeds_price' &&
        c.originalInputs['productCostSar'] === 500
    )
  );

  // Case 4: Missing delivery cost (null) -> never assumed 0 -> insufficient_unit_data
  const missingDeliveryBa = calculateBeforeAfterComparison({
    unitExample: {
      productCostSar: 40,
      packagingCostSar: 2.5,
      deliveryCostSar: null,
      sellingPriceSar: 60,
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
  });
  assert.equal(missingDeliveryBa.status, 'insufficient_unit_data');
  assert.ok(missingDeliveryBa.missingRequiredUnitFieldsAr.includes('تكلفة التوصيل'));

  // Case 5: Contradictory answers (solo founder + integrated ERP)
  const contraTeamAnswers = structuredClone(createHealthyStoreAnswers());
  contraTeamAnswers.q2SalesRevenue.teamSize = 'solo';
  contraTeamAnswers.q5OperationsManagement.operationsSystem = 'integrated_erp';
  const contraIntegrity = evaluateDiagnosticIntegrity(contraTeamAnswers);
  assert.ok(
    contraIntegrity.pendingClarifications.some(
      (c) => c.id === 'clarify_contradictory_team_operations'
    )
  );
  assert.ok(
    contraIntegrity.fieldLedger.some((f) => f.validationStatus === 'conflicting')
  );

  // Case 6: Invalid / ambiguous currency ('XYZ' & 'دينار') -> blocked evaluation & P&L
  assert.equal(validateCurrencyCode('XYZ').ok, false);
  assert.equal(validateCurrencyCode('دينار').ok, false);
  const badCurrAnswers = structuredClone(createHealthyStoreAnswers());
  badCurrAnswers.currencyCode = 'XYZ' as unknown as NisabDiagnosticAnswers['currencyCode'];
  badCurrAnswers.q1BusinessProfile.currencyCode =
    'XYZ' as unknown as NisabDiagnosticAnswers['currencyCode'];
  assert.equal(validateDiagnosticAnswers(badCurrAnswers).ok, false);
  const badCurrAnalysis = runNisabDiagnostic(badCurrAnswers);
  assert.equal(badCurrAnalysis.integrityReport?.currencyValidationStatus, 'unverified');
  assert.ok(badCurrAnalysis.integrityReport?.pausedCalculations.includes('evaluation_score'));
  assert.equal(badCurrAnalysis.evaluationResult?.finalScore, null);

  // Case 7: Extremely large value (5,000,000) -> paused_pending_confirmation
  const outlierAnswers = structuredClone(ABAYA_CASE_STUDY_ANSWERS);
  outlierAnswers.q3CogsPricing.unitExample!.productCostSar = 5_000_000;
  outlierAnswers.q3CogsPricing.unitExample!.sellingPriceSar = 6_000_000;
  const outlierIntegrity = evaluateDiagnosticIntegrity(outlierAnswers);
  assert.equal(outlierIntegrity.overallStatus, 'paused_pending_confirmation');
  assert.ok(
    outlierIntegrity.pendingClarifications.some(
      (c) => c.category === 'extremely_large_value'
    )
  );

  // Case 8: Non-numeric raw inputs ('خمسين', 'abc') -> unverified, zero calculation produced
  const arabicWordParse = parseStrictNumericInput('خمسين', { fieldLabelAr: 'التكلفة' });
  assert.equal(arabicWordParse.ok, false);
  assert.equal(arabicWordParse.errorType, 'non_numeric');
  assert.equal(parseStrictNumericInput('abc', { fieldLabelAr: 'السعر' }).ok, false);

  const nonNumIntegrity = evaluateDiagnosticIntegrity(sparseAnswers, {
    rawInputs: { 'q3CogsPricing.unitExample.productCostSar': 'خمسين' },
    source: 'user_form',
  });
  assert.equal(nonNumIntegrity.overallStatus, 'blocked_invalid');
  assert.ok(
    nonNumIntegrity.pendingClarifications.some((c) => c.category === 'non_numeric_input')
  );

  // Case 9: Clarification & correction flow (500 preserved in originalAnswersSnapshot, 40 unlocks calculation)
  assert.equal(
    validateClarificationResolutionPayload({
      clarificationId: 'clarify_unit_cost_exceeds_price',
      action: 'correct',
      corrections: { 'q3CogsPricing.unitExample.productCostSar': 40 },
    }).ok,
    true
  );
  const sessionWithCostIssue = createDiagnosticSessionRecord(
    'clarify_flow_test',
    costExceedsAnswers
  );
  assert.equal(sessionWithCostIssue.analysis.beforeAfterSummary?.status, 'paused_pending_confirmation');
  const resolutionOutcome = applyClarificationResolution({
    originalAnswers: sessionWithCostIssue.originalAnswersSnapshot!,
    currentConfirmedAnswers: sessionWithCostIssue.answers,
    existingResolutions: [],
    pendingClarifications: sessionWithCostIssue.analysis.integrityReport?.pendingClarifications,
    resolution: {
      clarificationId: 'clarify_unit_cost_exceeds_price',
      action: 'correct',
      corrections: { 'q3CogsPricing.unitExample.productCostSar': 40 },
    },
  });
  assert.equal(resolutionOutcome.ok, true);
  assert.equal(
    resolutionOutcome.originalAnswersPreserved.q3CogsPricing.unitExample?.productCostSar,
    500,
    'Original unverified input (500) must remain untouched in snapshot'
  );
  assert.equal(resolutionOutcome.updatedAnswers.q3CogsPricing.unitExample?.productCostSar, 40);
  const recalculated = runNisabDiagnostic(resolutionOutcome.updatedAnswers, {
    resolvedClarifications: resolutionOutcome.allResolutions,
    askedClarificationIds: resolutionOutcome.allResolutions.map((r) => r.clarificationId),
  });
  assert.equal(recalculated.beforeAfterSummary?.status, 'calculated');
  assert.equal(
    recalculated.beforeAfterSummary?.beforeNisab.apparentProfitBeforeUnrecordedSar,
    2.5
  );
  assert.ok(recalculated.integrityReport?.reportSections);

  // Case 10: Repeated clarification prevention (never re-ask resolved or already-asked clarifications)
  const reEvaluated = evaluateDiagnosticIntegrity(resolutionOutcome.updatedAnswers, {
    resolvedClarifications: resolutionOutcome.allResolutions,
    askedClarificationIds: ['clarify_unit_cost_exceeds_price'],
  });
  assert.equal(
    reEvaluated.pendingClarifications.some((c) => c.id === 'clarify_unit_cost_exceeds_price'),
    false
  );

  const chatStateFirst = createInitialConversationalState('chat_clar_dedup');
  const firstAnomalies = detectChatIntegrityAnomalies({
    userMessage: 'التكلفة عندي -50 ريال بعملة دينار',
    priorState: chatStateFirst,
    savedAnswers: null,
  });
  assert.ok(firstAnomalies.length >= 2);
  const chatStateSecond = {
    ...chatStateFirst,
    askedClarificationIds: firstAnomalies.map((a) => a.id),
  };
  const secondAnomalies = detectChatIntegrityAnomalies({
    userMessage: 'التكلفة عندي -50 ريال بعملة دينار',
    priorState: chatStateSecond,
    savedAnswers: null,
  });
  assert.equal(secondAnomalies.length, 0, 'Must never repeat already-asked clarifications');

  // -------------------------------------------------------------------------
  // 10. AI Quota/Retry Reliability, 6-Step Chat Progression & Report Gating
  // -------------------------------------------------------------------------
  const quotaErr = {
    status: 429,
    message:
      '{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"28s"}]}}',
  };
  const parsedQuota = extractRealErrorDetails(quotaErr);
  assert.equal(parsedQuota.status, 429);
  assert.equal(parsedQuota.isQuotaExceeded, true);
  assert.equal(parsedQuota.retryAfterSeconds, 28);
  assert.equal(
    isRetryableNetworkOrServerError(quotaErr).retryable,
    false,
    'Quota errors with RetryInfo > 4s must not burn bounded auto-retries'
  );
  const safeQuota = buildSafeUserFacingAiError(quotaErr);
  assert.equal(safeQuota.httpStatus, 429);
  assert.equal(safeQuota.errorCode, 'AI_QUOTA_EXCEEDED');
  assert.equal(safeQuota.retryable, true);
  assert.equal(safeQuota.retryAfterSeconds, 28);
  assert.equal(safeQuota.userMessageAr.includes('RESOURCE_EXHAUSTED'), false);
  assert.equal(safeQuota.userMessageAr.includes('429'), false);

  const shortHeaderServerErr = {
    status: 503,
    headers: { 'retry-after': '2' },
    message: 'Service Temporarily Unavailable',
  };
  assert.equal(isRetryableNetworkOrServerError(shortHeaderServerErr).retryable, true);
  assert.equal(isRetryableNetworkOrServerError(shortHeaderServerErr).delayOverrideMs, 2000);

  const timeoutErr = { code: 'ETIMEDOUT', message: 'fetch failed due to ETIMEDOUT' };
  const safeTimeout = buildSafeUserFacingAiError(timeoutErr);
  assert.equal(safeTimeout.errorCode, 'AI_TIMEOUT');
  assert.equal(safeTimeout.retryable, true);

  // Conversational 6-step progress, signal extraction, personalized observation & 1-question cap
  const arabicTurnMsg =
    'متجري اسمه دار الأناقة في مجال الأزياء عبر متجر سلة، متوسط سعر الطلب 120 ريال ومبيعاتي الشهرية 45000 ريال بعدد 375 طلب.';
  const deterministicChatSignals = extractDeterministicArabicSignals(arabicTurnMsg);
  assert.equal(deterministicChatSignals.sector, 'fashion_apparel');
  assert.equal(deterministicChatSignals.primaryChannel, 'standalone_store');
  assert.equal(deterministicChatSignals.monthlyRevenueSar, 45000);
  assert.equal(deterministicChatSignals.monthlyOrdersCount, 375);
  assert.equal(deterministicChatSignals.averageSellingPriceSar, 120);

  const initialConv = createInitialConversationalState('conv_6step_test');
  const progressStep1 = getDiagnosticProgressInfo(initialConv.coveredTopics, false);
  assert.equal(progressStep1.activeQuestionNumber, 1);

  const stepInsight = await extractConversationalDiagnosticInsights({
    ai: {} as never,
    modelName: 'gemini-3.1-flash-lite',
    userMessage: arabicTurnMsg,
    advisorReplyText: 'ملاحظة ممتازة، تم تسجيل أرقام المبيعات.',
    priorState: initialConv,
    savedAnswers: null,
    history: [{ role: 'user', content: arabicTurnMsg }],
    skipAiExtractor: true,
  });
  assert.ok(stepInsight.nextState.coveredTopics.includes('business_profile'));
  assert.ok(stepInsight.nextState.coveredTopics.includes('sales_revenue'));
  assert.ok(stepInsight.preliminaryObservationsAr.length >= 1);
  assert.ok(stepInsight.followUpQuestions.length <= 1);
  const progressAfter = getDiagnosticProgressInfo(
    stepInsight.nextState.coveredTopics,
    stepInsight.isDiagnosticComplete
  );
  assert.ok(progressAfter.activeQuestionNumber >= 3);

  const singleObs = buildConversationalStepObservation({
    userMessage: arabicTurnMsg,
    newSignals: deterministicChatSignals,
    mergedSignals: stepInsight.nextState.collectedSignals,
    coveredTopics: stepInsight.nextState.coveredTopics,
  });
  console.log('singleObs:', singleObs);
  assert.ok(singleObs && singleObs.includes('45'));

  // Sparse executive report must NOT contain arbitrary numeric score out of 100
  const sparseReport = generateNisabExecutiveReport({
    answers: sparseAnswers,
    analysis: sparseAnalysis,
  });
  assert.equal(sparseReport.maturityAssessment.totalScore, null);
  assert.equal(sparseReport.maturityAssessment.isInsufficientData, true);
  const sparseMd = formatExecutiveReportMarkdown(sparseReport);
  assert.ok(sparseMd.includes('بيانات غير كافية'));

  // Abaya Markdown includes Actual vs Estimated & Hidden/Missing Costs
  const abayaMd = formatExecutiveReportMarkdown(abayaReport);
  assert.ok(abayaMd.includes('تكاليف خفية') || abayaMd.includes('بنود التكاليف الخفية'));
  assert.ok(abayaMd.includes('12.5'));

  // -------------------------------------------------------------------------
  // 11. World-Class 6-Step Wizard UX: Multi-Channel Q1, AOV vs Product Price & Step Analyze
  // -------------------------------------------------------------------------
  const multiChannelAnswers = structuredClone(ABAYA_CASE_STUDY_ANSWERS);
  multiChannelAnswers.q1BusinessProfile.salesChannels = ['social_dm', 'standalone_store'];
  multiChannelAnswers.q1BusinessProfile.averageOrderValueSar = 180;
  multiChannelAnswers.q1BusinessProfile.averageSellingPriceSar = 180;
  multiChannelAnswers.q3CogsPricing.unitExample!.sellingPriceSar = 60;

  const validatedMulti = validateDiagnosticAnswers(multiChannelAnswers);
  assert.equal(validatedMulti.ok, true);
  if (validatedMulti.ok) {
    assert.deepEqual(validatedMulti.data.q1BusinessProfile.salesChannels, [
      'social_dm',
      'standalone_store',
    ]);
    assert.equal(validatedMulti.data.q1BusinessProfile.averageOrderValueSar, 180);
    assert.equal(validatedMulti.data.q3CogsPricing.unitExample?.sellingPriceSar, 60);

    const multiAnalysis = runNisabDiagnostic(validatedMulti.data);
    // Unit example still uses 60 - 47.5 = 12.5, while declared AOV reflects 180
    assert.equal(
      multiAnalysis.beforeAfterSummary?.beforeNisab.apparentProfitBeforeUnrecordedSar,
      12.5
    );
    const multiPeriod = diagnosticAnswersToFinancialPeriod(validatedMulti.data);
    assert.equal(multiPeriod.averageSellingPriceSar, 180);

    const multiReport = generateNisabExecutiveReport({
      answers: validatedMulti.data,
      analysis: multiAnalysis,
    });
    assert.ok(multiReport.storeSummary.primaryChannelLabelAr.includes('+'));
  }

  // Wizard step-analyze payload validation
  const stepAnalyzeValid = validateWizardStepAnalyzePayload({
    stepIndex: 2,
    answers: ABAYA_CASE_STUDY_ANSWERS,
    stepNoteAr: 'المبيعات تقريباً غير مستقرة والتغليف يكلفني 2.5 ريال والعمولة تختلف.',
    resolvedClarifications: [
      {
        clarificationId: 'clarify_unit_cost_exceeds_price',
        action: 'correct',
        noteAr: 'تم تصحيح تكلفة المنتج إلى 40',
        resolvedAt: '2026-01-01T00:00:00.000Z',
        corrections: { 'q3CogsPricing.unitExample.productCostSar': 40 },
      },
    ],
  });
  assert.equal(stepAnalyzeValid.ok, true);
  assert.equal(
    validateWizardStepAnalyzePayload({
      stepIndex: 9,
      answers: ABAYA_CASE_STUDY_ANSWERS,
    }).ok,
    false
  );
  assert.equal(
    validateResolvedClarificationsArray([
      {
        clarificationId: 'clarify_1',
        action: 'confirm_as_is',
        resolvedAt: '2026-01-01T00:00:00.000Z',
      },
    ]).length,
    1
  );

  // Dynamic Q1-Q6 Multi-Select validation & preservation
  const multiSelectAllSteps = structuredClone(ABAYA_CASE_STUDY_ANSWERS);
  multiSelectAllSteps.q1BusinessProfile.sectors = ['fashion_apparel', 'beauty_care'];
  multiSelectAllSteps.q1BusinessProfile.salesChannels = ['social_dm', 'standalone_store'];
  multiSelectAllSteps.q2SalesRevenue.trackingMethods = ['paper_notebook', 'excel_sheets'];
  multiSelectAllSteps.q2SalesRevenue.revenueStabilities = ['seasonal', 'volatile'];
  multiSelectAllSteps.q3CogsPricing.costInclusionScopes = [
    'goods_and_packaging_only',
    'includes_delivery',
  ];
  multiSelectAllSteps.q3CogsPricing.pricingMethods = ['cost_plus_margin', 'competitor_matching'];
  multiSelectAllSteps.q4OperatingExpenses.cashflowClarities = [
    'rough_estimate',
    'good_sales_disappearing_cash',
  ];
  multiSelectAllSteps.q5OperationsManagement.growthBarrier = 'insufficient_working_capital';
  multiSelectAllSteps.q5OperationsManagement.secondaryGrowthBarriers = [
    'high_ad_costs',
    'no_time_manual_replies',
  ];
  multiSelectAllSteps.q5OperationsManagement.operationsSystems = ['manual_chat', 'spreadsheets'];
  multiSelectAllSteps.q5OperationsManagement.accountingLevels = ['none', 'basic_notes'];
  multiSelectAllSteps.q6BudgetCapacity.primaryGoals = [
    'increase_net_profit',
    'automate_operations',
  ];

  const validatedAllMulti = validateDiagnosticAnswers(multiSelectAllSteps);
  assert.equal(validatedAllMulti.ok, true);
  if (validatedAllMulti.ok) {
    assert.deepEqual(validatedAllMulti.data.q1BusinessProfile.sectors, [
      'fashion_apparel',
      'beauty_care',
    ]);
    assert.deepEqual(validatedAllMulti.data.q2SalesRevenue.trackingMethods, [
      'paper_notebook',
      'excel_sheets',
    ]);
    assert.deepEqual(validatedAllMulti.data.q3CogsPricing.pricingMethods, [
      'cost_plus_margin',
      'competitor_matching',
    ]);
    assert.deepEqual(validatedAllMulti.data.q4OperatingExpenses.cashflowClarities, [
      'rough_estimate',
      'good_sales_disappearing_cash',
    ]);
    assert.deepEqual(validatedAllMulti.data.q5OperationsManagement.secondaryGrowthBarriers, [
      'high_ad_costs',
      'no_time_manual_replies',
    ]);
    assert.deepEqual(validatedAllMulti.data.q6BudgetCapacity.primaryGoals, [
      'increase_net_profit',
      'automate_operations',
    ]);
  }

  const invalidMulti = structuredClone(multiSelectAllSteps);
  invalidMulti.q6BudgetCapacity.primaryGoals = ['invalid_goal' as unknown as 'increase_net_profit'];
  assert.equal(validateDiagnosticAnswers(invalidMulti).ok, false);


  console.table([
    {
      Scenario: 'A (Unit Economics + Returns)',
      Manual_VarCost: 97,
      Code_VarCost: scenarioA.costBreakdown.totalVariableCostPerUnitSar,
      Manual_Margin: 23,
      Code_Margin: scenarioA.profitability.contributionMarginPerUnitSar,
      Manual_BreakEven: 261,
      Code_BreakEven: scenarioA.breakEven.breakEvenUnits,
    },
    {
      Scenario: 'F1 (Financial Engine Verified)',
      Manual_VarCost: 35000,
      Code_VarCost: verifiedPeriodSummary.totalExpenses.value,
      Manual_Margin: 30,
      Code_Margin: verifiedPeriodSummary.netProfitMarginPercent.value,
      Manual_BreakEven: 20000,
      Code_BreakEven: verifiedPeriodSummary.breakEven.breakEvenRevenueSar,
    },
    {
      Scenario: 'Abaya Case Study (BEFORE/AFTER)',
      Manual_VarCost: 47.5,
      Code_VarCost: abayaAnalysis.beforeAfterSummary?.beforeNisab.totalKnownDirectCostSar,
      Manual_Margin: 12.5,
      Code_Margin: abayaAnalysis.beforeAfterSummary?.beforeNisab.apparentProfitBeforeUnrecordedSar,
      Manual_BreakEven: 79.31,
      Code_BreakEven: modeledBeforeAfter.afterNisab.suggestedSellingPriceSar,
    },
    {
      Scenario: 'Eval Gate (Sparse Store)',
      Manual_VarCost: 'insufficient_data',
      Code_VarCost: sparseAnalysis.evaluationResult?.evaluationStatus,
      Manual_Margin: 'null',
      Code_Margin: String(sparseAnalysis.evaluationResult?.finalScore),
      Manual_BreakEven: '0_problems_healthy',
      Code_BreakEven: `${healthyAnalysis.problemDetectionReport?.problemsCount}_problems`,
    },
    {
      Scenario: 'Strict Integrity (500 vs 50 -> Clarify -> 40)',
      Manual_VarCost: 'paused_pending_confirmation',
      Code_VarCost: costExceedsAnalysis.beforeAfterSummary?.status,
      Manual_Margin: '12.5',
      Code_Margin: String(
        recalculated.beforeAfterSummary?.beforeNisab.apparentProfitBeforeUnrecordedSar
      ),
      Manual_BreakEven: '0_repeated_clarifications',
      Code_BreakEven: `${secondAnomalies.length}_repeated`,
    },
  ]);

  console.log(
    'All NISAB Financial, Evaluation, Problem Detection, Conversational AI, Quota/Retry, Official Diagnostic, Strict Data Integrity, and Session Isolation tests passed!'
  );
}

void runTests();
