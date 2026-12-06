/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  calculateUnitEconomics,
  UnitEconomicsInput,
  UnitEconomicsResult,
} from './financialCalculator';
import { buildSevenDayActionPlan, SevenDayPlanStep } from './sampleData';
import {
  BeforeAfterCalculationResult,
  DataIntegrityReport,
  DiagnosticConfidenceLevel,
  DigitalToolRecommendation,
  IdentifiedProblem,
  IntegrityReportSections,
  MaturitySummaryBreakdown,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  NisabSmartRead,
  RecommendationItem,
  TopActionableStep,
} from './types';

export interface DiagnosticPricingSummary {
  sellingPricePerOrderSar: number | null;
  sellingPriceSource: 'calculated_aov' | 'declared_asp' | 'missing';
  unitProductCostSar: number | null;
  unitProductCostSource: 'exact_cogs' | 'estimated_percent' | 'missing';
  adCostPerOrderSar: number | null;
  fixedOpexPerOrderSar: number | null;
  orderContributionSar: number | null;
  orderContributionPercent: number | null;
  orderContributionIsEstimate: boolean;
  grossMarginPercent: number | null;
  grossMarginIsEstimate: boolean;
  operatingNetMarginPercent: number | null;
  operatingNetProfitPerOrderSar: number | null;
  includesPackagingAndShippingInCost: 'yes' | 'partial' | 'no' | 'unknown';
  unmodeledUnitCostsWarningAr: string | null;
  missingPricingInputsAr: string[];
}

export interface NisabExecutiveReport {
  reportVersion: '1.2.0';
  generatedAt: string;
  isIncompleteOrPaused?: boolean;
  currencyCode?: string | null;
  integrityReport?: DataIntegrityReport;
  integritySections?: IntegrityReportSections;
  storeSummary: {
    storeName: string;
    sectorLabelAr: string;
    primaryChannelLabelAr: string;
    primaryGoalLabelAr: string;
    available90DayBudgetSar: number | null;
    monthlyToolsBudgetUsd: number | null;
    dataCompletenessPercent: number;
    missingDataLabels: string[];
  };
  smartRead?: NisabSmartRead;
  maturityAssessment: {
    totalScore: number | null;
    maxTotalScore: 100;
    isInsufficientData: boolean;
    confidenceLevel: DiagnosticConfidenceLevel;
    coveragePercent: number;
    formulaNoteAr: string;
    blockingMissingDataAr: string[];
    tierLabelAr: string;
    tierSummaryAr: string;
    dimensions: Array<{
      titleAr: string;
      score: number;
      maxScore: number;
      status: string;
    }>;
    breakdown?: MaturitySummaryBreakdown;
  };
  topTwoProblems: IdentifiedProblem[];
  pricingAnalysis: {
    pricingMethodLabelAr: string;
    includesPackagingAndShipping: string;
    diagnosticPricingSummary: DiagnosticPricingSummary;
    unitEconomics: UnitEconomicsResult;
    beforeAfterSummary?: BeforeAfterCalculationResult;
    pricingVerdictAr: string;
  };
  topThreeActions?: TopActionableStep[];
  recommendedTools: DigitalToolRecommendation[];
  sevenDayPlan: SevenDayPlanStep[];
  recommendations: RecommendationItem[];
}

const SECTOR_LABELS: Record<NisabDiagnosticAnswers['q1BusinessProfile']['sector'], string> = {
  fashion_apparel: 'الأزياء والملابس',
  electronics: 'الإلكترونيات والإكسسوارات',
  beauty_care: 'العناية والتجميل والعطور',
  food_beverage: 'الأغذية والمشروبات',
  digital_products: 'المنتجات الرقمية',
  home_lifestyle: 'المنزل والهدايا',
  services: 'الخدمات',
  other: 'نشاط تجاري آخر',
};

const CHANNEL_LABELS: Record<NisabDiagnosticAnswers['q1BusinessProfile']['primaryChannel'], string> = {
  standalone_store: 'متجر إلكتروني مستقل',
  social_dm: 'رسائل التواصل الاجتماعي',
  marketplace: 'منصات الأسواق الوسيطة',
  omnichannel: 'متعدد القنوات',
};

const GOAL_LABELS: Record<NisabDiagnosticAnswers['q6BudgetCapacity']['primaryGoal'], string> = {
  increase_net_profit: 'رفع صافي الربح الفعلي',
  fix_pricing_and_costs: 'تصحيح التسعير وضبط التكاليف',
  grow_sales: 'زيادة المبيعات بربحية سليمة',
  automate_operations: 'أتمتة العمليات والتحول الرقمي',
};

const PRICING_METHOD_LABELS: Record<NisabDiagnosticAnswers['q3CogsPricing']['pricingMethod'], string> = {
  value_and_margin: 'التكلفة + هامش ربح + القيمة السوقية',
  cost_plus_margin: 'سعر الشراء + نسبة ربح ثابتة',
  competitor_matching: 'مقارنة وتقليد المنافسين',
  intuitive_guess: 'تقدير شخصي غير موثق',
  unknown: 'غير محدد',
};

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Computes transparent order-level pricing, cost, contribution margin, and profit margin
 * directly from the client's 6 diagnostic answers—never substituting hardcoded numbers.
 */
export function buildDiagnosticPricingSummary(
  answers: NisabDiagnosticAnswers,
  analysis: NisabAnalysisResult
): DiagnosticPricingSummary {
  const revenue = answers.q2SalesRevenue.monthlyRevenueSar;
  const orders = answers.q2SalesRevenue.monthlyOrdersCount;
  const declaredAsp =
    answers.q1BusinessProfile.averageOrderValueSar ??
    answers.q1BusinessProfile.averageSellingPriceSar;
  const exactCogs = answers.q3CogsPricing.monthlyCogsSar;
  const estCogsPct = answers.q3CogsPricing.estimatedCogsPercent;
  const fixedOpex = answers.q4OperatingExpenses.monthlyFixedOpexSar;
  const adSpend = answers.q4OperatingExpenses.monthlyMarketingSpendSar;

  const missingPricingInputsAr: string[] = [];

  let sellingPricePerOrderSar: number | null = null;
  let sellingPriceSource: DiagnosticPricingSummary['sellingPriceSource'] = 'missing';
  if (revenue !== null && revenue > 0 && orders !== null && orders > 0) {
    sellingPricePerOrderSar = round2(revenue / orders);
    sellingPriceSource = 'calculated_aov';
  } else if (declaredAsp !== null && declaredAsp > 0) {
    sellingPricePerOrderSar = round2(declaredAsp);
    sellingPriceSource = 'declared_asp';
  } else {
    missingPricingInputsAr.push('سعر البيع أو إجمالي المبيعات وعدد الطلبات');
  }

  let unitProductCostSar: number | null = null;
  let unitProductCostSource: DiagnosticPricingSummary['unitProductCostSource'] = 'missing';
  if (exactCogs !== null && orders !== null && orders > 0) {
    unitProductCostSar = round2(exactCogs / orders);
    unitProductCostSource = 'exact_cogs';
  } else if (estCogsPct !== null && sellingPricePerOrderSar !== null) {
    unitProductCostSar = round2((sellingPricePerOrderSar * estCogsPct) / 100);
    unitProductCostSource = 'estimated_percent';
  } else {
    missingPricingInputsAr.push('تكلفة المنتجات المباعة أو نسبتها');
  }

  const adCostPerOrderSar =
    adSpend !== null && orders !== null && orders > 0 ? round2(adSpend / orders) : null;
  if (adCostPerOrderSar === null) {
    missingPricingInputsAr.push('تكلفة الإعلان للطلب (ميزانية التسويق ÷ عدد الطلبات)');
  }

  const fixedOpexPerOrderSar =
    fixedOpex !== null && orders !== null && orders > 0 ? round2(fixedOpex / orders) : null;

  let orderContributionSar: number | null = null;
  let orderContributionPercent: number | null = null;
  let orderContributionIsEstimate = false;

  if (sellingPricePerOrderSar !== null && unitProductCostSar !== null) {
    const adPiece = adCostPerOrderSar ?? 0;
    orderContributionSar = round2(sellingPricePerOrderSar - unitProductCostSar - adPiece);
    orderContributionPercent = round2((orderContributionSar / sellingPricePerOrderSar) * 100);
    orderContributionIsEstimate =
      unitProductCostSource === 'estimated_percent' || adCostPerOrderSar === null;
  }

  const grossMarginFact = analysis.financialSnapshot.calculatedFacts.find(
    (f) => f.key === 'gross_margin_percent'
  );
  const grossMarginEst = analysis.financialSnapshot.estimates.find(
    (e) => e.key === 'estimated_gross_margin_percent'
  );
  const opMarginFact = analysis.financialSnapshot.calculatedFacts.find(
    (f) => f.key === 'operating_margin_percent'
  );
  const opNetFact = analysis.financialSnapshot.calculatedFacts.find(
    (f) => f.key === 'operating_net_profit'
  );

  const operatingNetProfitPerOrderSar =
    opNetFact && orders !== null && orders > 0 ? round2(opNetFact.value / orders) : null;

  const pkgStatus = answers.q3CogsPricing.includesPackagingAndShippingInCost;
  let unmodeledUnitCostsWarningAr: string | null = null;
  if (pkgStatus === 'no' || pkgStatus === 'unknown') {
    unmodeledUnitCostsWarningAr =
      'تنبيه: تكلفة التغليف والشحن المحمّل على المتجر ورسوم الدفع غير مدمجة في أرقام التكلفة أعلاه؛ لذا قد يكون الهامش الحقيقي أقل من الظاهر.';
  } else if (pkgStatus === 'partial') {
    unmodeledUnitCostsWarningAr =
      'ملاحظة: بعض بنود التغليف أو الشحن غير مدمجة بالكامل؛ استخدم حاسبة الوحدة التفصيلية لضبطها بدقة.';
  }

  return {
    sellingPricePerOrderSar,
    sellingPriceSource,
    unitProductCostSar,
    unitProductCostSource,
    adCostPerOrderSar,
    fixedOpexPerOrderSar,
    orderContributionSar,
    orderContributionPercent,
    orderContributionIsEstimate,
    grossMarginPercent: grossMarginFact?.value ?? grossMarginEst?.estimatedValue ?? null,
    grossMarginIsEstimate: !grossMarginFact && Boolean(grossMarginEst),
    operatingNetMarginPercent: opMarginFact?.value ?? null,
    operatingNetProfitPerOrderSar,
    includesPackagingAndShippingInCost: pkgStatus,
    unmodeledUnitCostsWarningAr,
    missingPricingInputsAr,
  };
}

/**
 * Derives optional UnitEconomicsInput from the 6 diagnostic answers (or uses explicit calculator overrides).
 * Never invents missing unit numbers; passes null if unavailable.
 */
export function deriveUnitEconomicsFromAnswers(
  answers: NisabDiagnosticAnswers,
  overrides?: Partial<UnitEconomicsInput>
): UnitEconomicsInput {
  const revenue = answers.q2SalesRevenue.monthlyRevenueSar;
  const orders = answers.q2SalesRevenue.monthlyOrdersCount;
  const derivedAov =
    revenue !== null && orders !== null && orders > 0
      ? Math.round((revenue / orders) * 100) / 100
      : (answers.q1BusinessProfile.averageOrderValueSar ??
        answers.q1BusinessProfile.averageSellingPriceSar);

  const exactCogs = answers.q3CogsPricing.monthlyCogsSar;
  const derivedUnitProductCost =
    exactCogs !== null && orders !== null && orders > 0
      ? Math.round((exactCogs / orders) * 100) / 100
      : answers.q3CogsPricing.estimatedCogsPercent !== null && derivedAov !== null
      ? Math.round(((derivedAov * answers.q3CogsPricing.estimatedCogsPercent) / 100) * 100) / 100
      : null;

  const adSpend = answers.q4OperatingExpenses.monthlyMarketingSpendSar;
  const derivedAdPerSale =
    adSpend !== null && orders !== null && orders > 0
      ? Math.round((adSpend / orders) * 100) / 100
      : null;

  return {
    currencyCode: answers.currencyCode ?? answers.q1BusinessProfile.currencyCode ?? 'SAR',
    sellingPriceSar:
      overrides && 'sellingPriceSar' in overrides
        ? (overrides.sellingPriceSar ?? null)
        : (derivedAov ?? null),
    productCostSar:
      overrides && 'productCostSar' in overrides
        ? (overrides.productCostSar ?? null)
        : derivedUnitProductCost,
    packagingCostSar: overrides?.packagingCostSar ?? null,
    shippingCostSar: overrides?.shippingCostSar ?? null,
    paymentFeePercent: overrides?.paymentFeePercent ?? null,
    paymentFixedFeeSar: overrides?.paymentFixedFeeSar ?? null,
    adCostPerSaleSar:
      overrides && 'adCostPerSaleSar' in overrides
        ? (overrides.adCostPerSaleSar ?? null)
        : derivedAdPerSale,
    otherCostsSar: overrides?.otherCostsSar ?? null,
    returnRatePercent: overrides?.returnRatePercent ?? null,
    returnHandlingCostPerReturnSar: overrides?.returnHandlingCostPerReturnSar ?? null,
    monthlyFixedOpexSar:
      overrides && 'monthlyFixedOpexSar' in overrides
        ? (overrides.monthlyFixedOpexSar ?? null)
        : answers.q4OperatingExpenses.monthlyFixedOpexSar,
    targetContributionMarginPercent:
      overrides && 'targetContributionMarginPercent' in overrides
        ? (overrides.targetContributionMarginPercent ?? null)
        : 30,
  };
}

/**
 * Generates the structured Executive Report containing:
 * 1. Store Summary
 * 2. Maturity Score out of 100
 * 3. Top 2 Problems + Solutions
 * 4. Pricing Analysis & Suggested Target Price
 * 5. 2-3 Budget-Matched Digital Tools
 * 6. 7-Day Action Plan (Task + Reason + Expected Result)
 * 7. Actionable Recommendations
 */
export function generateNisabExecutiveReport(params: {
  answers: NisabDiagnosticAnswers;
  analysis: NisabAnalysisResult;
  unitEconomicsOverrides?: Partial<UnitEconomicsInput>;
}): NisabExecutiveReport {
  const { answers, analysis, unitEconomicsOverrides } = params;

  const unitInput = deriveUnitEconomicsFromAnswers(answers, unitEconomicsOverrides);
  const unitEconomics = calculateUnitEconomics(unitInput);
  const diagnosticPricingSummary = buildDiagnosticPricingSummary(answers, analysis);
  const sevenDayPlan = buildSevenDayActionPlan(answers, analysis);

  let pricingVerdictAr = '';
  if (unitEconomics.status === 'complete' || unitEconomics.status === 'partial_without_returns') {
    if (unitEconomics.profitability.isSellingAtLoss) {
      pricingVerdictAr = `تحذير حرج: السعر الحالي (${unitEconomics.profitability.sellingPriceSar} ر.س) أقل من التكلفة المتغيرة للطلب (${unitEconomics.costBreakdown.totalVariableCostPerUnitSar} ر.س)، ما يسبب خسارة صافية في كل طلب. السعر المقترح لتحقيق هامش ${unitEconomics.targetPricing.targetMarginPercent}% هو ${unitEconomics.targetPricing.recommendedSellingPriceSar} ر.س.`;
    } else if (
      unitEconomics.targetPricing.priceDeltaSar !== null &&
      unitEconomics.targetPricing.priceDeltaSar > 0
    ) {
      pricingVerdictAr = `السعر الحالي يحقق مساهمة موجبة (${unitEconomics.profitability.contributionMarginPerUnitSar} ر.س، بنسبة ${unitEconomics.profitability.contributionMarginPercent}%) لكنه أقل من الهامش المستهدف (${unitEconomics.targetPricing.targetMarginPercent}%). السعر المقترح هو ${unitEconomics.targetPricing.recommendedSellingPriceSar} ر.س.`;
    } else {
      pricingVerdictAr = `التسعير الحالي سليم ويحقق هامش مساهمة ${unitEconomics.profitability.contributionMarginPercent}% (${unitEconomics.profitability.contributionMarginPerUnitSar} ر.س للطلب).`;
    }
  } else if (
    unitEconomics.status === 'invalid_input' ||
    unitEconomics.status === 'paused_pending_confirmation'
  ) {
    pricingVerdictAr =
      unitEconomics.pausedReasonAr ??
      'يرجى مراجعة القيم المدخلة في حاسبة الوحدة قبل اعتماد حكم التسعير.';
  } else if (diagnosticPricingSummary.orderContributionSar !== null) {
    const label = diagnosticPricingSummary.orderContributionIsEstimate
      ? 'صافي المساهمة الأولي التقديري'
      : 'صافي المساهمة الأولي المحسوب';
    pricingVerdictAr = `${label} للطلب قبل التغليف والشحن التفصيلي هو ${diagnosticPricingSummary.orderContributionSar} ر.س (${diagnosticPricingSummary.orderContributionPercent}%). لإصدار سعر مستهدف دقيق للوحدة، أدخل بنود التغليف والشحن في حاسبة الوحدة.`;
  } else {
    pricingVerdictAr = `لا يمكن إصدار حكم رقمي نهائي على سعر البيع لعدم توفر: ${diagnosticPricingSummary.missingPricingInputsAr.join('، ')}.`;
  }

  const isIncompleteOrPaused =
    Boolean(analysis.integrityReport?.isIncompleteOrPaused) ||
    analysis.evaluationResult?.evaluationStatus === 'insufficient_data' ||
    analysis.financialSnapshot.missingData.length > 0;

  const evalRes = analysis.evaluationResult;
  const isScoreBlocked =
    Boolean(analysis.integrityReport?.hasBlockingIssues) ||
    !analysis.financialSnapshot.hasSufficientFinancialData ||
    (evalRes ? evalRes.evaluationStatus === 'insufficient_data' || evalRes.finalScore === null : false);

  return {
    reportVersion: '1.2.0',
    generatedAt: new Date().toISOString(),
    isIncompleteOrPaused,
    currencyCode: analysis.integrityReport?.currencyCode ?? answers.currencyCode ?? 'SAR',
    integrityReport: analysis.integrityReport,
    integritySections: analysis.integrityReport?.reportSections,
    storeSummary: {
      storeName: answers.q1BusinessProfile.storeName?.trim() || 'متجر إلكتروني ناشئ',
      sectorLabelAr: SECTOR_LABELS[answers.q1BusinessProfile.sector],
      primaryChannelLabelAr:
        answers.q1BusinessProfile.salesChannels && answers.q1BusinessProfile.salesChannels.length > 0
          ? answers.q1BusinessProfile.salesChannels
              .map((ch) => CHANNEL_LABELS[ch])
              .filter(Boolean)
              .join(' + ')
          : CHANNEL_LABELS[answers.q1BusinessProfile.primaryChannel],
      primaryGoalLabelAr: GOAL_LABELS[answers.q6BudgetCapacity.primaryGoal],
      available90DayBudgetSar: answers.q6BudgetCapacity.available90DayBudgetSar,
      monthlyToolsBudgetUsd: answers.q6BudgetCapacity.monthlyToolsBudgetUsd ?? null,
      dataCompletenessPercent: analysis.financialSnapshot.dataCompletenessPercent,
      missingDataLabels: analysis.financialSnapshot.missingData.map((m) => m.labelAr),
    },
    smartRead: analysis.smartRead,
    maturityAssessment: {
      totalScore: isScoreBlocked ? null : (evalRes?.finalScore ?? analysis.maturityScore.totalScore),
      maxTotalScore: 100,
      isInsufficientData: isScoreBlocked,
      confidenceLevel: evalRes?.overallConfidence ?? (isScoreBlocked ? 'low' : 'medium'),
      coveragePercent: evalRes?.coveragePercent ?? analysis.financialSnapshot.dataCompletenessPercent,
      formulaNoteAr:
        evalRes?.methodologyNoteAr ??
        'يُحتسب التقييم من مجموع نقاط المحاور المُقيَّمة مقسوماً على مجموع أوزانها ثم الضرب في 100.',
      blockingMissingDataAr: evalRes?.blockingMissingDataAr ?? [],
      tierLabelAr: isScoreBlocked
        ? (evalRes?.ratingLabelAr ?? 'بيانات غير كافية لمنح تقييم نهائي')
        : (evalRes?.ratingLabelAr ?? analysis.maturityScore.tierLabelAr),
      tierSummaryAr: isScoreBlocked
        ? (evalRes?.ratingSummaryAr ??
          'حفاظاً على المصداقية، لن يمنح نِصاب درجة نهائية من 100 قبل استكمال البيانات الأساسية.')
        : (evalRes?.ratingSummaryAr ?? analysis.maturityScore.tierSummaryAr),
      dimensions: analysis.maturityScore.dimensions.map((d) => ({
        titleAr: d.titleAr,
        score: d.score,
        maxScore: d.maxScore,
        status: d.status,
      })),
      breakdown: analysis.maturityBreakdown,
    },
    topTwoProblems: analysis.topTwoProblems,
    pricingAnalysis: {
      pricingMethodLabelAr: PRICING_METHOD_LABELS[answers.q3CogsPricing.pricingMethod],
      includesPackagingAndShipping: answers.q3CogsPricing.includesPackagingAndShippingInCost,
      diagnosticPricingSummary,
      unitEconomics,
      beforeAfterSummary: analysis.beforeAfterSummary,
      pricingVerdictAr,
    },
    topThreeActions: analysis.topThreeActions,
    recommendedTools: analysis.recommendedTools ?? [],
    sevenDayPlan,
    recommendations: analysis.recommendations,
  };
}

/**
 * Formats a clean, readable Arabic Markdown executive report suitable for export or UI display.
 */
export function formatExecutiveReportMarkdown(report: NisabExecutiveReport): string {
  const {
    storeSummary,
    maturityAssessment,
    topTwoProblems,
    pricingAnalysis,
    recommendedTools,
    sevenDayPlan,
  } = report;
  const ue = pricingAnalysis.unitEconomics;
  const dps = pricingAnalysis.diagnosticPricingSummary;

  const lines: string[] = [
    `# التقرير التشخيصي التنفيذي — Al-Nisab AI | نِصاب`,
    ``,
    `## 1. ملخص المتجر`,
    `- **اسم المتجر:** ${storeSummary.storeName}`,
    `- **مجال النشاط:** ${storeSummary.sectorLabelAr}`,
    `- **قناة البيع الأساسية:** ${storeSummary.primaryChannelLabelAr}`,
    `- **الأولوية الحالية:** ${storeSummary.primaryGoalLabelAr}`,
    `- **الميزانية المتاحة (90 يوماً):** ${
      storeSummary.available90DayBudgetSar !== null
        ? `${storeSummary.available90DayBudgetSar} ر.س`
        : 'غير محددة'
    }`,
    `- **نسبة اكتمال البيانات:** ${storeSummary.dataCompletenessPercent}%`,
    storeSummary.missingDataLabels.length > 0
      ? `- **البيانات الناقصة المرصودة:** ${storeSummary.missingDataLabels.join('، ')}`
      : `- **البيانات الناقصة:** لا توجد بيانات أساسية ناقصة`,
    ``,
    `## 2. تقييم النضج المالي والرقمي (${
      maturityAssessment.totalScore !== null
        ? `${maturityAssessment.totalScore} / 100`
        : 'غير مقيّم نهائياً — بيانات غير كافية'
    })`,
    `- **التصنيف:** ${maturityAssessment.tierLabelAr}`,
    `- **مستوى الثقة وتغطية المحاور:** ${
      maturityAssessment.confidenceLevel === 'high'
        ? 'عالية'
        : maturityAssessment.confidenceLevel === 'medium'
          ? 'متوسطة'
          : 'أولية'
    } (تغطية ${maturityAssessment.coveragePercent}%)`,
    `- **منهجية الاحتساب:** ${maturityAssessment.formulaNoteAr}`,
    `- **التفسير:** ${maturityAssessment.tierSummaryAr}`,
    ...(maturityAssessment.isInsufficientData
      ? maturityAssessment.blockingMissingDataAr.map((b) => `- **مانع التقييم:** ${b}`)
      : maturityAssessment.dimensions.map(
          (d) => `- ${d.titleAr}: **${d.score} / ${d.maxScore}**`
        )),
    ``,
    `## 3. أخطر مشكلتين وحلهما`,
    ...topTwoProblems.flatMap((p) => [
      `### المشكلة #${p.rank}: ${p.titleAr} (الخطورة: ${p.severityScore}/100)`,
      ...p.evidenceAr.map((e) => `- ${e}`),
      `- **الأثر التجاري:** ${p.businessImpactAr}`,
      `- **الحل المقترح:** ${p.solutionSummaryAr}`,
      ...p.solutionStepsAr.map((s, idx) => `  ${idx + 1}. ${s}`),
      `- **النتيجة المتوقعة للحل:** ${p.expectedFixOutcomeAr}`,
    ]),
    ``,
    `## 4. تحليل السعر والتكلفة والأرقام الفعلية مقابل التقديرات والتكاليف الخفية`,
    `- **آلية التسعير الحالية:** ${pricingAnalysis.pricingMethodLabelAr}`,
    `- **متوسط سعر البيع للطلب:** ${dps.sellingPricePerOrderSar !== null ? `${dps.sellingPricePerOrderSar} ر.س` : 'غير متوفر'}`,
    `- **تكلفة المنتج للطلب:** ${dps.unitProductCostSar !== null ? `${dps.unitProductCostSar} ر.س (${dps.unitProductCostSource === 'exact_cogs' ? 'فعلي' : dps.unitProductCostSource === 'estimated_percent' ? 'تقدير' : 'ناقص'})` : 'غير متوفر'}`,
    `- **تكلفة الإعلان للطلب:** ${dps.adCostPerOrderSar !== null ? `${dps.adCostPerOrderSar} ر.س` : 'غير متوفر'}`,
    `- **صافي المساهمة للطلب:** ${dps.orderContributionSar !== null ? `${dps.orderContributionSar} ر.س (${dps.orderContributionPercent}% — ${dps.orderContributionIsEstimate ? 'تقديري/أولي' : 'فعلي'})` : 'غير محسوب'}`,
    `- **النتيجة:** ${pricingAnalysis.pricingVerdictAr}`,
  ];

  if (dps.unmodeledUnitCostsWarningAr) {
    lines.push(`- **تكاليف خفية أو غير مدمجة:** ${dps.unmodeledUnitCostsWarningAr}`);
  }
  if (pricingAnalysis.beforeAfterSummary?.beforeNisab.unrecordedCostItemsAr.length) {
    lines.push(
      `- **بنود التكاليف الخفية قبل نِصاب:** ${pricingAnalysis.beforeAfterSummary.beforeNisab.unrecordedCostItemsAr.join('، ')}`
    );
  }
  if (pricingAnalysis.beforeAfterSummary?.status === 'calculated') {
    const ba = pricingAnalysis.beforeAfterSummary;
    lines.push(
      `- **مقارنة الوحدة (الربح الظاهري الفعلي الأولي مقابل السعر النموذجي المقترح):** الظاهر قبل نِصاب ${ba.beforeNisab.apparentProfitBeforeUnrecordedSar} ر.س (${ba.beforeNisab.apparentMarginPercent}%) عند سعر ${ba.beforeNisab.sellingPriceSar} ر.س، والسعر المقترح بعد استيعاب التكاليف ${ba.afterNisab.suggestedSellingPriceSar ?? '—'} ر.س.`
    );
  }

  if (ue.status === 'complete' || ue.status === 'partial_without_returns') {
    lines.push(
      `- **التكلفة المتغيرة الإجمالية التفصيلية للطلب:** ${ue.costBreakdown.totalVariableCostPerUnitSar} ر.س`,
      `- **صافي المساهمة التفصيلي:** ${ue.profitability.contributionMarginPerUnitSar} ر.س (${ue.profitability.contributionMarginPercent}%)`,
      `- **نقطة التعادل:** ${ue.breakEven.noteAr}`,
      `- **السعر المقترح (${ue.targetPricing.targetMarginPercent}% هامش مستهدف):** ${
        ue.targetPricing.recommendedSellingPriceSar !== null
          ? `${ue.targetPricing.recommendedSellingPriceSar} ر.س`
          : 'غير متاح'
      }`
    );
  }

  lines.push(
    ``,
    `## 5. الأدوات الرقمية المرشحة حسب الميزانية (${recommendedTools.length})`,
    ...recommendedTools.map(
      (t, idx) =>
        `${idx + 1}. **${t.nameAr}** (${t.categoryAr}) — ${t.estimatedCostAr}: ${t.whyRecommendedAr} (الأثر: ${t.expectedImpactAr})`
    ),
    ``,
    `## 6. خطة العمل التنفيذية لمدة 7 أيام`,
    ...sevenDayPlan.flatMap((d) => [
      `### ${d.dayLabelAr}: ${d.taskTitleAr}`,
      `- **المهمة:** ${d.actionDetailAr}`,
      `- **السبب:** ${d.reasonAr}`,
      `- **النتيجة المتوقعة:** ${d.expectedResultAr}`,
    ])
  );

  if (report.smartRead) {
    lines.push(
      ``,
      `## 7. ${report.smartRead.headlineAr}`,
      `- ${report.smartRead.summaryAr}`,
      `- **الاختناق الرئيسي:** ${report.smartRead.primaryBottleneckTitleAr} — ${report.smartRead.primaryBottleneckReasonAr}`,
      `- **الضبط المنهجي:** ${report.smartRead.financialIntegrityNoteAr}`
    );
  }

  if (report.topThreeActions && report.topThreeActions.length > 0) {
    lines.push(
      ``,
      `## 8. أهم 3 خطوات تنفيذية عملية`,
      ...report.topThreeActions.flatMap((a) => [
        `### #${a.rank}: ${a.titleAr}`,
        `- **المشكلة المعالجة:** ${a.problemAddressedAr}`,
        `- **لماذا تهم:** ${a.whyItMattersAr}`,
        `- **الإجراء المطلوب:** ${a.ownerActionAr}`,
        `- **النتيجة المتوقعة:** ${a.expectedOutcomeAr}`,
        ...(a.estimatedCostAr ? [`- **التكلفة التقديرية:** ${a.estimatedCostAr}`] : []),
      ])
    );
  }

  if (report.integritySections) {
    const s = report.integritySections;
    lines.push(
      ``,
      `## 9. مصفوفة نزاهة البيانات والتفريق الصارم للحقائق`,
      report.isIncompleteOrPaused
        ? `> **تنبيه حالة التقرير:** هذا التقرير غير مكتمل أو يحتوي على حسابات متوقفة بانتظار تأكيد أو استكمال بيانات.`
        : `> **حالة التقرير:** بيانات محققة ومكتملة.`,
      `### أ) النتائج المالية المؤكدة`,
      ...(s.confirmedFinancialResultsAr.length > 0
        ? s.confirmedFinancialResultsAr.map((x) => `- ${x}`)
        : [`- لا توجد نتائج مالية مؤكدة مكتملة حتى الآن.`]),
      `### ب) المؤشرات المحسوبة`,
      ...(s.calculatedIndicatorsAr.length > 0
        ? s.calculatedIndicatorsAr.map((x) => `- ${x}`)
        : [`- لا توجد مؤشرات محسوبة متوفرة.`]),
      `### ج) التقديرات الاسترشادية`,
      ...(s.estimatesAr.length > 0
        ? s.estimatesAr.map((x) => `- ${x}`)
        : [`- لم تُستخدم أي تقديرات نسبية.`]),
      `### د) المشكلات المحتملة والمرصودة`,
      ...(s.potentialProblemsAr.length > 0
        ? s.potentialProblemsAr.map((x) => `- ${x}`)
        : [`- لم تُرصد مشكلات موثقة.`]),
      `### هـ) المدخلات غير المؤكدة والافتراضات المعلقة`,
      ...(s.unverifiedInputsAndPendingAssumptionsAr.length > 0
        ? s.unverifiedInputsAndPendingAssumptionsAr.map((x) => `- ${x}`)
        : [`- لا توجد مدخلات معلّقة أو غير مؤكدة.`]),
      `### و) البيانات الناقصة`,
      ...(s.missingDataAr.length > 0
        ? s.missingDataAr.map((x) => `- ${x}`)
        : [`- لا توجد بيانات ناقصة.`])
    );
  }

  return lines.join('\n');
}
