/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SECTOR_BENCHMARKS } from './benchmarks';
import {
  AiDiagnosticFinding,
  DataIntegrityReport,
  DetectedProblemRecord,
  DiagnosticConfidenceLevel,
  FinancialAnalysisReport,
  NisabDiagnosticAnswers,
  NisabEvaluationResult,
  ProblemDetectionReport,
  ProblemDomainArea,
  ProblemRelationship,
  ProblemRootCause,
  ProblemSeverityLevel,
  ProblemSupportingEvidence,
} from './types';

const DOMAIN_LABELS_AR: Record<ProblemDomainArea, string> = {
  sales_revenue: 'المبيعات والإيرادات',
  profitability_financial: 'الربحية والأداء المالي',
  expenses_cashflow: 'المصروفات والتدفق النقدي',
  inventory_management: 'إدارة المخزون',
  customer_retention: 'العملاء والاحتفاظ والرضا',
  marketing_effectiveness: 'فعالية التسويق',
  pricing_strategy: 'استراتيجية التسعير',
  operational_efficiency: 'الكفاءة التشغيلية',
  growth_sustainability: 'النمو والاستدامة',
};

function severityFromScore(score: number): ProblemSeverityLevel {
  if (score >= 85) return 'critical';
  if (score >= 65) return 'high';
  if (score >= 40) return 'medium';
  return 'low';
}

function deduplicateEvidence(list: ProblemSupportingEvidence[]): ProblemSupportingEvidence[] {
  const seen = new Set<string>();
  const result: ProblemSupportingEvidence[] = [];
  for (const item of list) {
    const key = `${item.source}:${item.labelAr.trim()}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

function deduplicateStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

/**
 * Intelligent Problem Detection Engine:
 * Combines Financial Engine + Evaluation Engine + AI Diagnostic Engine + Diagnostic Answers.
 * - Detects problems across 9 business domains ONLY when backed by verified evidence.
 * - Separates visible symptoms from confirmed vs. possible root causes.
 * - Assigns rule-based Severity & Confidence levels (never arbitrary scores).
 * - Prevents duplicate findings & resolves/flags contradictions.
 */
export function runNisabProblemDetectionEngine(params: {
  answers: NisabDiagnosticAnswers;
  financialReport: FinancialAnalysisReport;
  evaluationResult: NisabEvaluationResult;
  aiFindings?: AiDiagnosticFinding[];
  integrityReport?: DataIntegrityReport;
}): ProblemDetectionReport {
  const { answers, financialReport, evaluationResult, aiFindings = [], integrityReport } = params;
  const problemsMap = new Map<string, DetectedProblemRecord>();
  const contradictionWarningsAr: string[] = [];
  const relationships: ProblemRelationship[] = [];

  const benchmark =
    SECTOR_BENCHMARKS[answers.q1BusinessProfile.sector] ?? SECTOR_BENCHMARKS.other;
  const rev = financialReport.currentPeriod.totalRevenue.value;
  const netProfit = financialReport.currentPeriod.netProfit.value;
  const netMargin = financialReport.currentPeriod.netProfitMarginPercent.value;
  const grossMargin = financialReport.currentPeriod.grossProfitMarginPercent.value;
  const fixedOpex = answers.q4OperatingExpenses.monthlyFixedOpexSar;
  const adSpend = answers.q4OperatingExpenses.monthlyMarketingSpendSar;
  const runway = answers.q6BudgetCapacity.cashRunwayMonths;

  const upsertProblem = (candidate: DetectedProblemRecord) => {
    const existing = problemsMap.get(candidate.id);
    if (!existing) {
      problemsMap.set(candidate.id, {
        ...candidate,
        supportingEvidence: deduplicateEvidence(candidate.supportingEvidence),
        missingInformationAr: deduplicateStrings(candidate.missingInformationAr),
        relatedProblemIds: deduplicateStrings(candidate.relatedProblemIds),
      });
      return;
    }

    // Merge non-destructively while avoiding duplicate entries
    const mergedSeverityScore = Math.max(existing.severityScore, candidate.severityScore);
    const mergedConfidence: DiagnosticConfidenceLevel =
      existing.confidenceLevel === 'high' || candidate.confidenceLevel === 'high'
        ? 'high'
        : existing.confidenceLevel === 'medium' || candidate.confidenceLevel === 'medium'
        ? 'medium'
        : 'low';

    const existingRootIds = new Set(existing.rootCauses.map((r) => r.id));
    const mergedRoots = [...existing.rootCauses];
    for (const rc of candidate.rootCauses) {
      if (!existingRootIds.has(rc.id)) {
        mergedRoots.push(rc);
      }
    }

    problemsMap.set(candidate.id, {
      ...existing,
      severityScore: mergedSeverityScore,
      severity: severityFromScore(mergedSeverityScore),
      confidenceLevel: mergedConfidence,
      rootCauses: mergedRoots,
      supportingEvidence: deduplicateEvidence([
        ...existing.supportingEvidence,
        ...candidate.supportingEvidence,
      ]),
      missingInformationAr: deduplicateStrings([
        ...existing.missingInformationAr,
        ...candidate.missingInformationAr,
      ]),
      relatedProblemIds: deduplicateStrings([
        ...existing.relatedProblemIds,
        ...candidate.relatedProblemIds,
      ]),
    });
  };

  // -------------------------------------------------------------------------
  // Contradiction Detection (Answers / AI vs Financial Math)
  // -------------------------------------------------------------------------
  if (
    answers.q3CogsPricing.pricingMethod === 'value_and_margin' &&
    grossMargin !== null &&
    grossMargin < 15
  ) {
    contradictionWarningsAr.push(
      `تعارض مرصود: أُشير في التسعير إلى الاعتماد على التكلفة والهامش المستهدف، بينما يكشف التحليل المالي أن الهامش الإجمالي الفعلي منخفض جداً (${grossMargin}%). يُعتمد الرقم المالي المحسوب كحقيقة مرجعية.`
    );
  }
  if (
    answers.q2SalesRevenue.revenueStability === 'steady' &&
    financialReport.periodComparison.revenueDeclineDetected
  ) {
    contradictionWarningsAr.push(
      `تعارض مرصود: وُصف الإيراد بأنه "مستقر"، بينما تُظهر مقارنة الفترات تراجعاً في الإيرادات بنسبة ${financialReport.periodComparison.revenueDeltaPercent}%.`
    );
  }
  if (integrityReport) {
    for (const clar of integrityReport.pendingClarifications) {
      if (!contradictionWarningsAr.includes(clar.issueExplanationAr)) {
        contradictionWarningsAr.push(clar.issueExplanationAr);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 1. Sales & Revenue Domain
  // -------------------------------------------------------------------------
  const aiDecliningSales = aiFindings.find((f) => f.category === 'declining_sales');
  if (
    rev === 0 ||
    financialReport.periodComparison.revenueDeclineDetected ||
    answers.q2SalesRevenue.revenueStability === 'volatile' ||
    aiDecliningSales
  ) {
    const evidence: ProblemSupportingEvidence[] = [];
    const rootCauses: ProblemRootCause[] = [];
    const missing: string[] = [];
    let sevScore = 50;

    if (rev === 0) {
      sevScore = 88;
      evidence.push({
        source: 'financial_engine',
        labelAr: 'المبيعات الشهرية المسجلة تساوي 0 ر.س.',
        isConfirmedFact: true,
      });
    }
    if (financialReport.periodComparison.revenueDeclineDetected) {
      sevScore = Math.max(sevScore, 80);
      evidence.push({
        source: 'financial_engine',
        labelAr: `تراجع الإيرادات بنسبة ${financialReport.periodComparison.revenueDeltaPercent}% مقارنة بالفترة السابقة.`,
        isConfirmedFact: true,
      });
    }
    if (answers.q2SalesRevenue.revenueStability === 'volatile') {
      sevScore = Math.max(sevScore, 58);
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: 'تصريح التاجر بأن المبيعات متقلبة وغير مستقرة.',
        isConfirmedFact: true,
      });
    }
    if (aiDecliningSales) {
      for (const ev of aiDecliningSales.evidence) {
        evidence.push({
          source: 'ai_diagnostic_engine',
          labelAr: ev,
          isConfirmedFact: aiDecliningSales.isFactVerified,
        });
      }
      missing.push(...aiDecliningSales.missingInformation);
    }

    if (answers.q4OperatingExpenses.tracksMarketingRoi === 'no') {
      rootCauses.push({
        id: 'rc_untracked_demand',
        causeAr: 'غياب قياس قنوات الجذب والتحويل (عدم تتبع عائد التسويق)',
        status: 'confirmed',
        explanationAr: 'عندما لا تُقاس الحملات، يتعذر معرفة أي قناة فقدت فعاليتها أو لماذا تراجع الطلب.',
        linkedSignals: ['q4OperatingExpenses.tracksMarketingRoi=no'],
      });
    }
    rootCauses.push({
      id: 'rc_demand_or_conversion_drop',
      causeAr: 'احتمال تراجع معدل التحويل في المتجر أو ضعف تكرار الطلب من العملاء الحاليين',
      status: 'possible',
      explanationAr:
        'تذبذب المبيعات هو عَرَض؛ السبب الجذري يكون إما في جودة الزيارات، صفحة المنتج، أو ضعف الاحتفاظ بالعملاء.',
      linkedSignals: ['sales_trend'],
    });
    missing.push('معدل التحويل (Conversion Rate) وعدد الزيارات الشهرية للفصل بين ضعف الترافيك وضعف الإقناع');

    const hasConfirmed = evidence.some((e) => e.isConfirmedFact);
    upsertProblem({
      id: 'prob_sales_decline_volatility',
      domain: 'sales_revenue',
      domainLabelAr: DOMAIN_LABELS_AR.sales_revenue,
      titleAr:
        rev === 0
          ? 'توقف المبيعات في الفترة الحالية'
          : 'تراجع أو تذبذب في المبيعات والإيرادات',
      symptomSummaryAr:
        rev === 0
          ? 'الإيرادات المحققة تساوي صفراً خلال الفترة المرصودة.'
          : 'عدم استقرار أو هبوط في حجم الإيرادات الشهرية يهدد تغطية التكاليف الثابتة.',
      severity: severityFromScore(sevScore),
      severityScore: sevScore,
      severityRuleAr:
        rev === 0
          ? 'حرج (88): إيراد = 0.'
          : financialReport.periodComparison.revenueDeclineDetected
          ? 'مرتفع (80): تراجع مؤكد ≥ 10% عن الفترة السابقة.'
          : 'متوسط (58): تذبذب بيعي مصرح به.',
      confidenceLevel: hasConfirmed ? 'high' : 'medium',
      confidenceRuleAr: hasConfirmed ? 'ثقة عالية لاعتماده على أرقام إيرادات أو إجابات مؤكدة.' : 'ثقة متوسطة من إشارات المحادثة.',
      businessImpactAr: 'انخفاض المبيعات يرفع نصيب كل طلب من المصاريف الثابتة ويضغط السيولة.',
      rootCauses,
      supportingEvidence: evidence,
      missingInformationAr: missing,
      relatedProblemIds: ['prob_marketing_ineffectiveness', 'prob_customer_retention_weakness'],
      recommendedActionAr: 'راجع قمع المبيعات (الزيارات ثم السلة ثم الدفع) واربط الحملات بتحويلات فعلية.',
    });
  }

  // -------------------------------------------------------------------------
  // 2. Pricing Strategy Domain
  // -------------------------------------------------------------------------
  const aiPricing = aiFindings.find((f) => f.category === 'pricing_problems');
  const weakPricingMethod =
    answers.q3CogsPricing.pricingMethod === 'competitor_matching' ||
    answers.q3CogsPricing.pricingMethod === 'intuitive_guess';
  const excludesUnitCosts =
    answers.q3CogsPricing.includesPackagingAndShippingInCost === 'no' ||
    answers.q3CogsPricing.includesPackagingAndShippingInCost === 'partial';

  if (weakPricingMethod || excludesUnitCosts || (grossMargin !== null && grossMargin < 25) || aiPricing) {
    const evidence: ProblemSupportingEvidence[] = [];
    const rootCauses: ProblemRootCause[] = [];
    const missing: string[] = [];
    let sevScore = 55;

    if (weakPricingMethod) {
      sevScore += 14;
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: `آلية التسعير المعتمدة (${answers.q3CogsPricing.pricingMethod}) لا تقوم على معادلة التكلفة والهامش.`,
        isConfirmedFact: true,
      });
      rootCauses.push({
        id: 'rc_non_cost_pricing',
        causeAr: 'تسعير المنتجات تقليداً للمنافسين أو بالتخمين دون حساب هيكل التكلفة الخاص بالمتجر',
        status: 'confirmed',
        explanationAr: 'تكلفة التوريد والشحن تختلف من متجر لآخر؛ تقليد سعر المنافس يمحو هامش الربح بصمت.',
        linkedSignals: [`q3CogsPricing.pricingMethod=${answers.q3CogsPricing.pricingMethod}`],
      });
    }
    if (excludesUnitCosts) {
      sevScore += 12;
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: `تكلفة التغليف والشحن المحمّل على المتجر غير مدمجة بالكامل (${answers.q3CogsPricing.includesPackagingAndShippingInCost}).`,
        isConfirmedFact: true,
      });
      rootCauses.push({
        id: 'rc_hidden_unit_costs',
        causeAr: 'إغفال التكاليف الخفية للطلب (التغليف، الشحن، رسوم الدفع، والمرتجعات) من تكلفة الوحدة',
        status: 'confirmed',
        explanationAr: 'إظهار هامش وهمي أعلى من الحقيقي يدفع التاجر لتقديم خصومات أو تمويل إعلانات خاسرة.',
        linkedSignals: [
          `q3CogsPricing.includesPackagingAndShippingInCost=${answers.q3CogsPricing.includesPackagingAndShippingInCost}`,
        ],
      });
    }
    if (grossMargin !== null && grossMargin < 25) {
      sevScore += grossMargin < 15 ? 16 : 8;
      evidence.push({
        source: 'financial_engine',
        labelAr: `الهامش الإجمالي المحسوب (${grossMargin}%) أضيق من أن يغطي التسويق والمصاريف الثابتة.`,
        isConfirmedFact: financialReport.currentPeriod.grossProfitMarginPercent.status === 'verified',
      });
    }
    if (aiPricing) {
      for (const ev of aiPricing.evidence) {
        evidence.push({
          source: 'ai_diagnostic_engine',
          labelAr: ev,
          isConfirmedFact: aiPricing.isFactVerified,
        });
      }
      missing.push(...aiPricing.missingInformation);
    }

    missing.push('تفصيل تكلفة التغليف والشحن ورسوم بوابة الدفع لكل طلب في حاسبة الوحدة');
    sevScore = Math.min(sevScore, 96);

    if (rootCauses.length === 0) {
      rootCauses.push({
        id: 'rc_low_gross_margin_structure',
        causeAr: 'ارتفاع تكلفة البضاعة المباعة (COGS) مقارنة بسعر البيع',
        status: 'confirmed',
        explanationAr: 'الهامش الإجمالي المنخفض يؤدي لتآكل الربحية قبل احتساب المصاريف التشغيلية.',
        linkedSignals: [`grossMargin=${grossMargin}%`],
      });
    }

    upsertProblem({
      id: 'prob_pricing_margin_erosion',
      domain: 'pricing_strategy',
      domainLabelAr: DOMAIN_LABELS_AR.pricing_strategy,
      titleAr: 'خلل في استراتيجية التسعير وتآكل هامش الوحدة',
      symptomSummaryAr: 'تآكل الهامش الإجمالي للطلب أو عدم تغطيته لتكاليف التجهيز والشحن والاستحواذ.',
      severity: severityFromScore(sevScore),
      severityScore: sevScore,
      severityRuleAr: 'تُحسب الخطورة من تراكم: التسعير العشوائي (+14)، إهمال التغليف/الشحن (+12)، وانخفاض الهامش الإجمالي دون 25%.',
      confidenceLevel: evidence.some((e) => e.isConfirmedFact) ? 'high' : 'medium',
      confidenceRuleAr: 'موثقة بإجابات التسعير الصريحة وبيانات الهامش.',
      businessImpactAr: 'كل طلب إضافي بهامش متآكل يسرّع الخسائر أو يمنع تغطية المصاريف الثابتة.',
      rootCauses,
      supportingEvidence: evidence,
      missingInformationAr: missing,
      relatedProblemIds: ['prob_profitability_deficit'],
      recommendedActionAr: 'أعد تسعير المنتجات باستخدام التكلفة المتغيرة الشاملة وهامش مساهمة مستهدف ≥ 25%.',
    });
  }

  // -------------------------------------------------------------------------
  // 3. Profitability & Financial Performance Domain
  // -------------------------------------------------------------------------
  const aiLowProfit = aiFindings.find((f) => f.category === 'low_profitability');
  if (
    (netProfit !== null && netProfit <= 0) ||
    (grossMargin !== null && grossMargin < benchmark.healthyGrossMarginPercent - 12) ||
    aiLowProfit
  ) {
    const evidence: ProblemSupportingEvidence[] = [];
    const rootCauses: ProblemRootCause[] = [];
    const missing: string[] = [];
    let sevScore = 60;

    if (netProfit !== null && netProfit < 0) {
      sevScore = 92;
      evidence.push({
        source: 'financial_engine',
        labelAr: `صافي الربح التشغيلي سالب (${netProfit} ر.س، هامش ${netMargin ?? 0}%).`,
        isConfirmedFact: financialReport.currentPeriod.netProfit.status === 'verified',
      });
    } else if (netProfit === 0) {
      sevScore = 72;
      evidence.push({
        source: 'financial_engine',
        labelAr: 'صافي الربح التشغيلي يساوي صفراً (نقطة تعادل دون فائض).',
        isConfirmedFact: financialReport.currentPeriod.netProfit.status === 'verified',
      });
    }
    if (grossMargin !== null && grossMargin < benchmark.healthyGrossMarginPercent - 12) {
      sevScore = Math.max(sevScore, 76);
      evidence.push({
        source: 'evaluation_engine',
        labelAr: `الهامش الإجمالي (${grossMargin}%) أقل من معيار قطاع ${benchmark.labelAr} (${benchmark.healthyGrossMarginPercent}%).`,
        isConfirmedFact: financialReport.currentPeriod.grossProfitMarginPercent.status === 'verified',
      });
    }
    if (aiLowProfit) {
      for (const ev of aiLowProfit.evidence) {
        evidence.push({
          source: 'ai_diagnostic_engine',
          labelAr: ev,
          isConfirmedFact: aiLowProfit.isFactVerified,
        });
      }
      missing.push(...aiLowProfit.missingInformation);
    }

    if (problemsMap.has('prob_pricing_margin_erosion')) {
      rootCauses.push({
        id: 'rc_pricing_driven_loss',
        causeAr: 'انضغاط الهامش من المصدر بسبب التسعير الناقص أو ارتفاع تكلفة البضاعة',
        status: 'confirmed',
        explanationAr: 'العَرَض هو الخسارة الصافية، والسبب الأولي يبدأ من ضعف هامش الوحدة قبل المصاريف الثابتة.',
        linkedSignals: ['prob_pricing_margin_erosion'],
      });
    } else {
      rootCauses.push({
        id: 'rc_overhead_or_ad_drag',
        causeAr: 'التهام المصاريف الثابتة أو الإعلانية لكامل إجمالي الربح رغم مقبولية هامش المنتج',
        status: financialReport.currentPeriod.netProfit.status === 'verified' ? 'confirmed' : 'possible',
        explanationAr: 'الربح الإجمالي لا يكفي لتغطية هيكل المصاريف الثابتة وحجم الإنفاق التسويقي.',
        linkedSignals: ['operating_expenses'],
      });
    }

    if (financialReport.currentPeriod.netProfit.status !== 'verified') {
      missing.push('فواتير COGS الفعلية والمصاريف الثابتة لتأكيد صافي الربح دون تقدير');
    }

    upsertProblem({
      id: 'prob_profitability_deficit',
      domain: 'profitability_financial',
      domainLabelAr: DOMAIN_LABELS_AR.profitability_financial,
      titleAr:
        netProfit !== null && netProfit < 0
          ? 'عجز تشغيلي وخسارة في صافي الربح'
          : 'ضعف الربحية الصافية وتآكل العائد',
      symptomSummaryAr: 'الإيرادات لا تولّد فائضاً صافياً مجدياً بعد خصم التكاليف المباشرة والتشغيلية.',
      severity: severityFromScore(sevScore),
      severityScore: sevScore,
      severityRuleAr:
        netProfit !== null && netProfit < 0
          ? 'حرج (92): صافي ربح تشغيلي سالب.'
          : 'مرتفع (72–76): فجوة ربحية حادة عن معيار القطاع أو تعادل صفري.',
      confidenceLevel:
        financialReport.currentPeriod.netProfit.status === 'verified' ? 'high' : 'medium',
      confidenceRuleAr:
        financialReport.currentPeriod.netProfit.status === 'verified'
          ? 'ثقة عالية لأن صافي الربح محسوب من مدخلات فعلية.'
          : 'ثقة متوسطة لوجود بنود تقديرية أو إشارات محادثة.',
      businessImpactAr: 'استمرار البيع بصافي سالب أو هامش منخفض يستنزف رأس المال العامل.',
      rootCauses,
      supportingEvidence: evidence,
      missingInformationAr: missing,
      relatedProblemIds: ['prob_pricing_margin_erosion', 'prob_expenses_cashflow_pressure'],
      recommendedActionAr: 'أوقف المنتجات أو الحملات الخاسرة، واضبط السعر والمصاريف قبل زيادة حجم الطلبات.',
    });
  }

  // -------------------------------------------------------------------------
  // 4. Expenses & Cash Flow Domain
  // -------------------------------------------------------------------------
  const aiHighOpex = aiFindings.find((f) => f.category === 'high_operating_expenses');
  const heavyFixedOpex =
    financialReport.currentPeriod.grossProfit.value !== null &&
    financialReport.currentPeriod.grossProfit.value > 0 &&
    fixedOpex !== null &&
    fixedOpex >= financialReport.currentPeriod.grossProfit.value * 0.75;

  if (
    heavyFixedOpex ||
    financialReport.periodComparison.unusualExpenseSpikeDetected ||
    (runway !== null && runway < 2) ||
    aiHighOpex
  ) {
    const evidence: ProblemSupportingEvidence[] = [];
    const rootCauses: ProblemRootCause[] = [];
    const missing: string[] = [];
    let sevScore = 62;

    if (heavyFixedOpex) {
      sevScore = Math.max(sevScore, 80);
      evidence.push({
        source: 'financial_engine',
        labelAr: `المصاريف الثابتة (${fixedOpex} ر.س) تستهلك ≥ 75% من إجمالي الربح.`,
        isConfirmedFact: financialReport.currentPeriod.grossProfit.status === 'verified',
      });
      rootCauses.push({
        id: 'rc_fixed_overhead_mismatch',
        causeAr: 'تضخم الالتزامات الثابتة مقارنة بحجم المبيعات وإجمالي الربح الحالي',
        status: 'confirmed',
        explanationAr: 'تكاليف ثابتة مرتفعة (رواتب/إيجار/اشتراكات) قبل وصول حجم الطلبات إلى نقطة التعادل.',
        linkedSignals: ['q4OperatingExpenses.monthlyFixedOpexSar'],
      });
    }
    if (financialReport.periodComparison.unusualExpenseSpikeDetected) {
      sevScore = Math.max(sevScore, 78);
      evidence.push({
        source: 'financial_engine',
        labelAr: `قفزة في المصروفات بنسبة +${financialReport.periodComparison.expensesDeltaPercent}% عن الفترة السابقة.`,
        isConfirmedFact: true,
      });
    }
    if (runway !== null && runway < 2) {
      sevScore = Math.max(sevScore, runway < 1 ? 90 : 75);
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: `الأمان النقدي يكفي لـ ${runway} شهر فقط.`,
        isConfirmedFact: true,
      });
      rootCauses.push({
        id: 'rc_low_cash_buffer',
        causeAr: 'غياب احتياطي السيولة أو تباطؤ التحصيل النقدي مقارنة بدورة الصرف',
        status: 'confirmed',
        explanationAr: 'العمل بأقل من شهرين سيولة يجعل المتجر عاجزاً عن امتصاص أي صدمة بيعية.',
        linkedSignals: ['q6BudgetCapacity.cashRunwayMonths'],
      });
    }
    if (aiHighOpex) {
      for (const ev of aiHighOpex.evidence) {
        evidence.push({
          source: 'ai_diagnostic_engine',
          labelAr: ev,
          isConfirmedFact: aiHighOpex.isFactVerified,
        });
      }
      missing.push(...aiHighOpex.missingInformation);
    }

    missing.push('تفصيل بنود المصاريف الثابتة الشهرية (الإيجار، الرواتب، التطبيقات) ومواعيد تحصيل الدفع عند الاستلام');

    upsertProblem({
      id: 'prob_expenses_cashflow_pressure',
      domain: 'expenses_cashflow',
      domainLabelAr: DOMAIN_LABELS_AR.expenses_cashflow,
      titleAr: 'ضغط المصاريف التشغيلية وحساسية السيولة النقدية',
      symptomSummaryAr: 'ثقل الالتزامات الثابتة أو ارتفاع المصروفات مع ضيق هامش الأمان النقدي.',
      severity: severityFromScore(sevScore),
      severityScore: sevScore,
      severityRuleAr: 'حرج (90) عند سيولة < شهر واحد؛ مرتفع (75–80) عند التهام الثابت ≥75% من الربح الإجمالي أو قفزة مصاريف ≥15%.',
      confidenceLevel: evidence.some((e) => e.isConfirmedFact) ? 'high' : 'medium',
      confidenceRuleAr: 'مبنية على بيانات المصاريف الثابتة وعدد أشهر الأمان النقدي.',
      businessImpactAr: 'تعرض المتجر لأزمة سيولة تمنع تجديد المخزون أو سداد الالتزامات الدورية.',
      rootCauses,
      supportingEvidence: evidence,
      missingInformationAr: missing,
      relatedProblemIds: ['prob_profitability_deficit'],
      recommendedActionAr: 'قلّص البنود الثابتة غير المرتبطة بالمبيعات المباشرة واحمِ احتياطي السيولة لشهرين فأكثر.',
    });
  }

  // -------------------------------------------------------------------------
  // 5. Marketing Effectiveness Domain
  // -------------------------------------------------------------------------
  const aiMarketing = aiFindings.find((f) => f.category === 'ineffective_marketing');
  const adRatio =
    rev !== null && rev > 0 && adSpend !== null ? (adSpend / rev) * 100 : null;
  if (
    answers.q4OperatingExpenses.tracksMarketingRoi === 'no' ||
    (adRatio !== null && adRatio > benchmark.healthyMarketingRatioPercent + 7) ||
    aiMarketing
  ) {
    const evidence: ProblemSupportingEvidence[] = [];
    const rootCauses: ProblemRootCause[] = [];
    const missing: string[] = [];
    let sevScore = 58;

    if (answers.q4OperatingExpenses.tracksMarketingRoi === 'no') {
      sevScore = Math.max(sevScore, 74);
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: 'عدم تتبع عائد الإنفاق الإعلاني (ROAS) أو تكلفة الاستحواذ.',
        isConfirmedFact: true,
      });
      rootCauses.push({
        id: 'rc_missing_roas_attribution',
        causeAr: 'إنفاق إعلاني بدون ربط تتبع التحويلات (Pixel/Attribution) بصافي الربح',
        status: 'confirmed',
        explanationAr: 'استمرار صرف الميزانية على إعلانات غير مقاسة يؤدي لهدر المال على حملات خاسرة.',
        linkedSignals: ['q4OperatingExpenses.tracksMarketingRoi=no'],
      });
    }
    if (adRatio !== null && adRatio > benchmark.healthyMarketingRatioPercent + 7) {
      sevScore = Math.max(sevScore, adRatio > 30 ? 86 : 75);
      evidence.push({
        source: 'financial_engine',
        labelAr: `نسبة التسويق إلى الإيراد (${Math.round(adRatio * 10) / 10}%) تتجاوز سقف القطاع (${benchmark.healthyMarketingRatioPercent}%).`,
        isConfirmedFact: true,
      });
      rootCauses.push({
        id: 'rc_high_cpa_vs_margin',
        causeAr: 'ارتفاع تكلفة الاستحواذ (CPA) أو ضعف متوسط السلة مقارنة بإنفاق الإعلانات',
        status: 'possible',
        explanationAr: 'قد يكون السبب ضعف استهداف الحملات أو انخفاض معدل تحويل صفحة الهبوط.',
        linkedSignals: ['marketing_spend_to_revenue_percent'],
      });
    }
    if (aiMarketing) {
      for (const ev of aiMarketing.evidence) {
        evidence.push({
          source: 'ai_diagnostic_engine',
          labelAr: ev,
          isConfirmedFact: aiMarketing.isFactVerified,
        });
      }
      missing.push(...aiMarketing.missingInformation);
    }
    missing.push('عائد الإنفاق الإعلاني (ROAS) وتكلفة الاستحواذ لكل قناة إعلانية على حدة');

    upsertProblem({
      id: 'prob_marketing_ineffectiveness',
      domain: 'marketing_effectiveness',
      domainLabelAr: DOMAIN_LABELS_AR.marketing_effectiveness,
      titleAr: 'ضعف فعالية التسويق وهدر الميزانية الإعلانية',
      symptomSummaryAr: 'إنفاق تسويقي مرتفع نسبياً أو غير مربوط بقياس عائد الشراء الفعلي.',
      severity: severityFromScore(sevScore),
      severityScore: sevScore,
      severityRuleAr: 'حرج (86) إذا تجاوزت نسبة الإعلان 30% من الإيراد؛ مرتفع (74–75) عند غياب تتبع ROAS أو تجاوز سقف القطاع.',
      confidenceLevel: evidence.some((e) => e.isConfirmedFact) ? 'high' : 'medium',
      confidenceRuleAr: 'موثقة بنسبة الإنفاق الإعلاني وغياب تتبع العائد.',
      businessImpactAr: 'تآكل صافي المساهمة للطلب واستنزاف السيولة على زيارات غير مربحة.',
      rootCauses,
      supportingEvidence: evidence,
      missingInformationAr: missing,
      relatedProblemIds: ['prob_profitability_deficit', 'prob_sales_decline_volatility'],
      recommendedActionAr: 'أوقف الحملات غير المقاسة واضبط سقف تكلفة الاستحواذ بما لا يتجاوز 50% من هامش الطلب قبل الإعلان.',
    });
  }

  // -------------------------------------------------------------------------
  // 6. Inventory Management Domain (Evidence-Gated!)
  // -------------------------------------------------------------------------
  const aiInventory = aiFindings.find((f) => f.category === 'poor_inventory_management');
  if (aiInventory) {
    const sevScore = aiInventory.confidenceLevel === 'high' ? 76 : 60;
    upsertProblem({
      id: 'prob_inventory_mismanagement',
      domain: 'inventory_management',
      domainLabelAr: DOMAIN_LABELS_AR.inventory_management,
      titleAr: aiInventory.titleAr || 'خلل في إدارة المخزون وتوازن التوريد',
      symptomSummaryAr: 'تكدس مخزون بطيء الحركة يجمد السيولة أو نفاد متكرر في الأصناف المطلوبة.',
      severity: severityFromScore(sevScore),
      severityScore: sevScore,
      severityRuleAr: 'مرتفع (76) عند تأكد المشكلة من بيانات المخزون؛ متوسط (60) عند رصدها كمؤشر أولي في المحادثة.',
      confidenceLevel: aiInventory.confidenceLevel,
      confidenceRuleAr: 'يعتمد مستوى الثقة على وجود أرقام جرد/دوران فعلية مقابل وصف أولي في المحادثة.',
      businessImpactAr: 'تجميد رأس المال العامل في أصناف راكدة أو ضياع مبيعات محققة بسبب النفاد.',
      rootCauses: [
        {
          id: 'rc_no_sku_velocity_tracking',
          causeAr: 'غياب ربط نقاط إعادة الطلب بسرعة دوران كل صنف (SKU)',
          status: aiInventory.isFactVerified ? 'confirmed' : 'possible',
          explanationAr: aiInventory.explanation,
          linkedSignals: ['ai_diagnostic_finding.poor_inventory_management'],
        },
      ],
      supportingEvidence: aiInventory.evidence.map((ev) => ({
        source: 'ai_diagnostic_engine',
        labelAr: ev,
        isConfirmedFact: aiInventory.isFactVerified,
      })),
      missingInformationAr: deduplicateStrings([
        ...aiInventory.missingInformation,
        'قيمة المخزون الراكد وأيام تغطية المخزون لكل فئة',
      ]),
      relatedProblemIds: ['prob_expenses_cashflow_pressure'],
      recommendedActionAr: 'صفِّ الأصناف الراكدة لتحرير السيولة واربط تنبيهات الحد الأدنى للمخزون.',
    });
  }

  // -------------------------------------------------------------------------
  // 7. Customer Retention & Satisfaction Domain (Evidence-Gated!)
  // -------------------------------------------------------------------------
  const aiRetention = aiFindings.find((f) => f.category === 'weak_customer_retention');
  if (aiRetention || answers.q1BusinessProfile.primaryChannel === 'social_dm') {
    const evidence: ProblemSupportingEvidence[] = [];
    const missing: string[] = [];
    let sevScore = 48;

    if (answers.q1BusinessProfile.primaryChannel === 'social_dm') {
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: 'البيع محصور في الرسائل المباشرة دون قاعدة بيانات عملاء منظمة لإعادة الاستهداف.',
        isConfirmedFact: true,
      });
    }
    if (aiRetention) {
      sevScore = aiRetention.confidenceLevel === 'high' ? 75 : 62;
      for (const ev of aiRetention.evidence) {
        evidence.push({
          source: 'ai_diagnostic_engine',
          labelAr: ev,
          isConfirmedFact: aiRetention.isFactVerified,
        });
      }
      missing.push(...aiRetention.missingInformation);
    }
    missing.push('معدل تكرار الشراء (Repeat Purchase Rate) ونسبة المرتجعات وشكاوى العملاء');

    upsertProblem({
      id: 'prob_customer_retention_weakness',
      domain: 'customer_retention',
      domainLabelAr: DOMAIN_LABELS_AR.customer_retention,
      titleAr: 'ضعف الاحتفاظ بالعملاء واعتماد مفرط على الاستحواذ الجديد',
      symptomSummaryAr: 'انخفاض عودة العملاء للشراء مرة أخرى أو غياب نظام منظم لمتابعة قاعدة العملاء.',
      severity: severityFromScore(sevScore),
      severityScore: sevScore,
      severityRuleAr: 'مرتفع (75) عند وجود دليل على انخفاض تكرار الشراء/ارتفاع الشكاوى؛ متوسط (48–62) عند الاعتماد على المحادثات فقط.',
      confidenceLevel: aiRetention?.confidenceLevel ?? 'low',
      confidenceRuleAr: 'يتطلب أرقام تكرار الشراء والمرتجعات لرفع الثقة إلى عالية.',
      businessImpactAr: 'يرفع تكلفة النمو لأن المتجر يدفع تكلفة إعلان جديدة مقابل كل عملية بيع.',
      rootCauses: [
        {
          id: 'rc_no_crm_lifecycle',
          causeAr: 'غياب مسار ما بعد البيع وحفظ بيانات العملاء لإعادة التسويق',
          status: answers.q1BusinessProfile.primaryChannel === 'social_dm' ? 'confirmed' : 'possible',
          explanationAr:
            aiRetention?.explanation ??
            'الاعتماد على قنوات غير مملوكة أو محادثات فردية يمنع بناء ولاء متكرر قابل للقياس.',
          linkedSignals: [`q1BusinessProfile.primaryChannel=${answers.q1BusinessProfile.primaryChannel}`],
        },
      ],
      supportingEvidence: evidence,
      missingInformationAr: missing,
      relatedProblemIds: ['prob_marketing_ineffectiveness', 'prob_sales_decline_volatility'],
      recommendedActionAr: 'اجمع بيانات العملاء في متجر مستقل وفعّل رسائل إعادة الشراء وقياس سبب المرتجعات.',
    });
  }

  // -------------------------------------------------------------------------
  // 8. Operational Efficiency Domain
  // -------------------------------------------------------------------------
  const aiOps = aiFindings.find((f) => f.category === 'operational_inefficiencies');
  const isManualOps =
    answers.q5OperationsManagement.operationsSystem === 'manual_chat' ||
    answers.q5OperationsManagement.operationsSystem === 'spreadsheets' ||
    answers.q5OperationsManagement.paymentAndShippingAutomation === 'manual';

  if (isManualOps || aiOps) {
    const evidence: ProblemSupportingEvidence[] = [];
    const rootCauses: ProblemRootCause[] = [];
    let sevScore = 55;

    if (answers.q5OperationsManagement.operationsSystem === 'manual_chat') {
      sevScore = 76;
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: 'إدارة الطلبات والمخزون تتم يدوياً عبر المحادثات.',
        isConfirmedFact: true,
      });
    } else if (answers.q5OperationsManagement.operationsSystem === 'spreadsheets') {
      sevScore = 58;
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: 'الاعتماد على جداول يدوية لمتابعة الطلبات.',
        isConfirmedFact: true,
      });
    }
    if (answers.q5OperationsManagement.paymentAndShippingAutomation === 'manual') {
      sevScore = Math.max(sevScore, 68);
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: 'إجراءات الدفع وبوليصات الشحن غير مؤتمتة.',
        isConfirmedFact: true,
      });
    }
    if (aiOps) {
      for (const ev of aiOps.evidence) {
        evidence.push({
          source: 'ai_diagnostic_engine',
          labelAr: ev,
          isConfirmedFact: aiOps.isFactVerified,
        });
      }
    }

    rootCauses.push({
      id: 'rc_manual_fulfillment_pipeline',
      causeAr: 'عدم ربط الطلب بالدفع الإلكتروني وبوابات الشحن والمخزون آلياً',
      status: 'confirmed',
      explanationAr: 'نقل البيانات يدوياً بين المحادثات والشحن يسبب أخطاء التجهيز وتأخير التسليم.',
      linkedSignals: [
        `q5OperationsManagement.operationsSystem=${answers.q5OperationsManagement.operationsSystem}`,
        `q5OperationsManagement.paymentAndShippingAutomation=${answers.q5OperationsManagement.paymentAndShippingAutomation}`,
      ],
    });

    upsertProblem({
      id: 'prob_operational_bottleneck',
      domain: 'operational_efficiency',
      domainLabelAr: DOMAIN_LABELS_AR.operational_efficiency,
      titleAr: 'بطء وأخطاء التشغيل اليدوي وضعف الأتمتة',
      symptomSummaryAr: 'استنزاف الوقت التشغيلي وارتفاع احتمالية أخطاء التجهيز والشحن.',
      severity: severityFromScore(sevScore),
      severityScore: sevScore,
      severityRuleAr: 'مرتفع (68–76) عند العمل اليدوي عبر المحادثات أو انعدام أتمتة الدفع والشحن؛ متوسط (58) مع الجداول.',
      confidenceLevel: 'high',
      confidenceRuleAr: 'موثقة بإجابات التشغيل والأتمتة الصريحة.',
      businessImpactAr: 'يقيّد قدرة المتجر على استيعاب زيادة الطلبات دون توظيف إضافي أو أخطاء مرتجعات.',
      rootCauses,
      supportingEvidence: evidence,
      missingInformationAr: aiOps?.missingInformation ?? [],
      relatedProblemIds: ['prob_growth_sustainability_cap'],
      recommendedActionAr: 'انتقل لصفحة طلب موحدة واربط الدفع المسبق وإصدار البوليصات آلياً.',
    });
  }

  // -------------------------------------------------------------------------
  // 9. Business Growth & Sustainability Domain
  // -------------------------------------------------------------------------
  const noAccounting =
    answers.q5OperationsManagement.accountingLevel === 'none' ||
    answers.q5OperationsManagement.accountingLevel === 'basic_notes';
  const lowCoverageOrInsufficient =
    evaluationResult.evaluationStatus === 'insufficient_data' ||
    financialReport.dataCompletenessPercent < 60;

  if (noAccounting || lowCoverageOrInsufficient) {
    const evidence: ProblemSupportingEvidence[] = [];
    const rootCauses: ProblemRootCause[] = [];
    let sevScore = 52;

    if (noAccounting) {
      sevScore = answers.q5OperationsManagement.accountingLevel === 'none' ? 76 : 60;
      evidence.push({
        source: 'diagnostic_answer',
        labelAr: `مستوى الرقابة المحاسبية الحالي (${answers.q5OperationsManagement.accountingLevel}) لا يكفي للتخطيط والنمو الآمن.`,
        isConfirmedFact: true,
      });
      rootCauses.push({
        id: 'rc_no_financial_visibility_system',
        causeAr: 'غياب فصل الحساب البنكي التجاري ونظام تسجيل التدفقات المالية الدورية',
        status: 'confirmed',
        explanationAr: 'التوسع بدون نظام محاسبي يخلط بين السيولة المتوفرة وصافي الربح الحقيقي.',
        linkedSignals: [
          `q5OperationsManagement.accountingLevel=${answers.q5OperationsManagement.accountingLevel}`,
        ],
      });
    }
    if (lowCoverageOrInsufficient) {
      sevScore = Math.max(sevScore, 70);
      evidence.push({
        source: 'evaluation_engine',
        labelAr: `اكتمال البيانات المالية الأساسية ${financialReport.dataCompletenessPercent}% فقط (${evaluationResult.ratingLabelAr}).`,
        isConfirmedFact: true,
      });
    }

    upsertProblem({
      id: 'prob_growth_sustainability_cap',
      domain: 'growth_sustainability',
      domainLabelAr: DOMAIN_LABELS_AR.growth_sustainability,
      titleAr: 'هشاشة قابلية النمو والاستدامة وضعف الرؤية المحاسبية',
      symptomSummaryAr: 'اتخاذ قرارات توسع دون سجل محاسبي منضبط أو اكتمال للمؤشرات المالية الأساسية.',
      severity: severityFromScore(sevScore),
      severityScore: sevScore,
      severityRuleAr: 'مرتفع (70–76) عند انعدام النظام المحاسبي أو نقص البيانات دون 60%.',
      confidenceLevel: 'high',
      confidenceRuleAr: 'موثقة بنسبة اكتمال البيانات ومستوى المحاسبة المعلن.',
      businessImpactAr: 'أي حملة توسع قبل ضبط السجل المالي والبيانات تضاعف خطر نفاد السيولة.',
      rootCauses,
      supportingEvidence: evidence,
      missingInformationAr: financialReport.missingInformationAr,
      relatedProblemIds: ['prob_expenses_cashflow_pressure', 'prob_operational_bottleneck'],
      recommendedActionAr: 'افصل الحساب البنكي للمتجر واستكمل جرد آخر 30 يوماً قبل أي استثمار توسعي.',
    });
  }

  // -------------------------------------------------------------------------
  // Build Verified Cross-Problem Causal Relationships
  // -------------------------------------------------------------------------
  if (problemsMap.has('prob_pricing_margin_erosion') && problemsMap.has('prob_profitability_deficit')) {
    relationships.push({
      sourceProblemId: 'prob_pricing_margin_erosion',
      targetProblemId: 'prob_profitability_deficit',
      relationshipType: 'drives',
      explanationAr: 'أخطاء التسعير وتجاهل تكلفة التغليف والشحن تسببان مباشرة تآكل صافي الربح.',
    });
  }
  if (
    problemsMap.has('prob_marketing_ineffectiveness') &&
    problemsMap.has('prob_profitability_deficit')
  ) {
    relationships.push({
      sourceProblemId: 'prob_marketing_ineffectiveness',
      targetProblemId: 'prob_profitability_deficit',
      relationshipType: 'amplifies',
      explanationAr: 'الإنفاق التسويقي غير المقاس يضاعف نزيف الربحية ويستهلك هامش المساهمة.',
    });
  }
  if (
    problemsMap.has('prob_inventory_mismanagement') &&
    problemsMap.has('prob_expenses_cashflow_pressure')
  ) {
    relationships.push({
      sourceProblemId: 'prob_inventory_mismanagement',
      targetProblemId: 'prob_expenses_cashflow_pressure',
      relationshipType: 'constrains',
      explanationAr: 'تكدس المخزون الراكد يجمد السيولة النقدية ويضيّق أشهر الأمان التشغيلي.',
    });
  }
  if (
    problemsMap.has('prob_operational_bottleneck') &&
    problemsMap.has('prob_growth_sustainability_cap')
  ) {
    relationships.push({
      sourceProblemId: 'prob_operational_bottleneck',
      targetProblemId: 'prob_growth_sustainability_cap',
      relationshipType: 'constrains',
      explanationAr: 'التشغيل اليدوي يعيق مضاعفة الطلبات دون أخطاء أو زيادة حادة في المصاريف.',
    });
  }

  const problems = Array.from(problemsMap.values()).sort(
    (a, b) => b.severityScore - a.severityScore
  );

  const globalMissingInformationAr = deduplicateStrings([
    ...financialReport.missingInformationAr,
    ...problems.flatMap((p) => p.missingInformationAr),
  ]);

  return {
    engineVersion: '1.0.0',
    analyzedAt: new Date().toISOString(),
    problemsCount: problems.length,
    healthyStoreMessageAr:
      problems.length === 0
        ? 'لم تُرصد مشكلات حرجة أو تشغيلية بناءً على البيانات الموثقة الحالية؛ مؤشرات المتجر متوازنة.'
        : null,
    contradictionWarningsAr,
    problems,
    relationships,
    globalMissingInformationAr,
  };
}
