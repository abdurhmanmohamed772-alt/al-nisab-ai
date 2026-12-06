/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { compareStoreToIndustryBenchmark } from './benchmarks';
import {
  AiDiagnosticFinding,
  DataIntegrityReport,
  DiagnosticConfidenceLevel,
  DimensionStatus,
  EvaluationEvidenceItem,
  EvaluationPillarCriterion,
  EvaluationPillarResult,
  EvaluationStatus,
  FinancialAnalysisReport,
  FinancialAnalysisSnapshot,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  NisabEvaluationResult,
} from './types';

function round1(val: number): number {
  return Math.round((val + Number.EPSILON) * 10) / 10;
}

function derivePillarConfidence(params: {
  missingCount: number;
  hasConfirmedFacts: boolean;
  hasOnlyEstimatesOrAiHypothesis: boolean;
}): DiagnosticConfidenceLevel {
  if (params.missingCount === 0 && params.hasConfirmedFacts && !params.hasOnlyEstimatesOrAiHypothesis) {
    return 'high';
  }
  if (params.missingCount <= 1 && (params.hasConfirmedFacts || !params.hasOnlyEstimatesOrAiHypothesis)) {
    return 'medium';
  }
  return 'low';
}

function summarizeAiCategoryPenalty(
  findings: AiDiagnosticFinding[],
  categories: AiDiagnosticFinding['category'][],
  maxPenalty: number
): { penalty: number; linkedIds: string[]; evidence: EvaluationEvidenceItem[] } {
  const matched = findings.filter((f) => categories.includes(f.category));
  if (matched.length === 0) {
    return { penalty: 0, linkedIds: [], evidence: [] };
  }

  // Confirmed/high-confidence AI findings weigh more than unconfirmed low-confidence hypotheses
  let rawPenalty = 0;
  const evidence: EvaluationEvidenceItem[] = [];
  for (const f of matched) {
    const step = f.confidenceLevel === 'high' ? 3 : f.confidenceLevel === 'medium' ? 2 : 1;
    rawPenalty += step;
    evidence.push({
      source: 'ai_diagnostic_finding',
      descriptionAr: `${f.titleAr} (${f.isFactVerified ? 'مؤكد بالبيانات' : 'مؤشر من المحادثة'} — ثقة: ${
        f.confidenceLevel === 'high' ? 'عالية' : f.confidenceLevel === 'medium' ? 'متوسطة' : 'أولية'
      })`,
      isConfirmedFact: f.isFactVerified,
    });
  }

  return {
    penalty: Math.min(rawPenalty, maxPenalty),
    linkedIds: matched.map((m) => m.id),
    evidence,
  };
}

/**
 * NISAB 7-Pillar Commercial Evaluation Engine (Total Weight = 100%):
 * 1. Profitability & Pricing (25%) — Core P&L cash generation & unit economics integrity
 * 2. Sales & Revenue (15%) — Top-line demand volume, AOV consistency & revenue trend
 * 3. Expenses & Cashflow (15%) — Fixed overhead discipline, cash runway & accounting control
 * 4. Marketing Effectiveness (15%) — Ad spend efficiency vs sector ceiling & ROI tracking
 * 5. Inventory Management (10%) — Stock tracking maturity & conversational inventory signals
 * 6. Customer Retention (10%) — Channel ownership & repeat/satisfaction/return signals
 * 7. Operations & Automation (10%) — Order fulfillment workflow & payment/shipping automation
 *
 * CRITICAL GUARDRAIL:
 * Refuses to grant a final numeric score (finalScore = null, evaluationStatus = 'insufficient_data')
 * whenever core financial inputs are missing or fewer than 4 pillars can be evaluated.
 */
export function runNisabEvaluationEngine(params: {
  answers: NisabDiagnosticAnswers;
  financialSnapshot: FinancialAnalysisSnapshot;
  financialReport: FinancialAnalysisReport;
  legacyMaturityAnalysis: NisabAnalysisResult;
  aiFindings?: AiDiagnosticFinding[];
  integrityReport?: DataIntegrityReport;
}): NisabEvaluationResult {
  const {
    answers,
    financialSnapshot,
    financialReport,
    legacyMaturityAnalysis,
    aiFindings = [],
    integrityReport,
  } = params;

  const benchmark = compareStoreToIndustryBenchmark(answers, legacyMaturityAnalysis);
  const pillars: EvaluationPillarResult[] = [];

  // -------------------------------------------------------------------------
  // Pillar 1: Profitability & Pricing (25%)
  // -------------------------------------------------------------------------
  {
    const maxWeight = 25;
    const criteria: EvaluationPillarCriterion[] = [];
    const evidence: EvaluationEvidenceItem[] = [];
    const missingData: string[] = [];

    const gm = financialReport.currentPeriod.grossProfitMarginPercent;
    const np = financialReport.currentPeriod.netProfitMarginPercent;
    const pricingMethod = answers.q3CogsPricing.pricingMethod;
    const includesUnitCosts = answers.q3CogsPricing.includesPackagingAndShippingInCost;

    // Criterion 1A: Gross Margin vs Sector Benchmark (10 pts)
    let gmEarned: number | null = null;
    if (gm.value === null) {
      missingData.push('إجمالي المبيعات وتكلفة البضاعة لاحتساب الهامش الإجمالي');
    } else {
      const targetGm = benchmark.profile.healthyGrossMarginPercent;
      const ratio = gm.value / Math.max(targetGm, 1);
      gmEarned =
        ratio >= 1
          ? 10
          : ratio >= 0.8
          ? 7
          : ratio >= 0.55
          ? 4
          : gm.value > 0
          ? 2
          : 0;
      if (gm.status === 'estimated' && gmEarned > 7) gmEarned = 7; // Discounted max when COGS is estimated
      evidence.push({
        source: gm.status === 'estimated' ? 'financial_estimate' : 'calculated_fact',
        descriptionAr: `هامش الربح الإجمالي ${gm.value}% مقارنة بمتوسط القطاع ${targetGm}%.`,
        isConfirmedFact: gm.status === 'verified',
      });
    }
    criteria.push({
      key: 'gross_margin_vs_sector',
      labelAr: 'كفاءة الهامش الإجمالي مقابل القطاع',
      earned: gmEarned,
      max: 10,
      ruleAr: '10 نقاط عند بلوغ معيار القطاع، 7 عند ≥80% منه، 4 عند ≥55%، 0 للهامش الصفري/السالب.',
      evidenceAr: gm.value !== null ? `${gm.value}% (المعيار ${benchmark.profile.healthyGrossMarginPercent}%)` : 'غير متوفر',
    });

    // Criterion 1B: Pricing Methodology & Unit Cost Inclusion (10 pts)
    const methodPts =
      pricingMethod === 'value_and_margin'
        ? 5
        : pricingMethod === 'cost_plus_margin'
        ? 4
        : pricingMethod === 'competitor_matching'
        ? 2
        : 0;
    const costPts =
      includesUnitCosts === 'yes' ? 5 : includesUnitCosts === 'partial' ? 2 : 0;
    criteria.push({
      key: 'pricing_discipline',
      labelAr: 'انضباط منهجية التسعير وشمول تكلفة الوحدة',
      earned: methodPts + costPts,
      max: 10,
      ruleAr: '5 نقاط للتسعير المبني على التكلفة والهامش + 5 نقاط لإدراج التغليف والشحن بالتكلفة.',
      evidenceAr: `منهجية التسعير: ${pricingMethod}، شمول التغليف والشحن: ${includesUnitCosts}.`,
    });
    evidence.push({
      source: 'diagnostic_answer',
      descriptionAr: `آلية التسعير (${pricingMethod}) وإدراج التغليف والشحن (${includesUnitCosts}).`,
      isConfirmedFact: true,
    });

    // Criterion 1C: Net Profitability Health (5 pts)
    let npEarned: number | null = null;
    if (np.value === null) {
      missingData.push('المصاريف الثابتة والتسويقية لاحتساب صافي الربح');
    } else {
      npEarned =
        np.value >= benchmark.profile.healthyNetMarginPercent
          ? 5
          : np.value > 0
          ? 3
          : 0;
      evidence.push({
        source: np.status === 'estimated' ? 'financial_estimate' : 'calculated_fact',
        descriptionAr: `هامش صافي الربح ${np.value}% مقابل هدف القطاع ${benchmark.profile.healthyNetMarginPercent}%.`,
        isConfirmedFact: np.status === 'verified',
      });
    }
    criteria.push({
      key: 'net_margin_health',
      labelAr: 'صافي الربح التشغيلي',
      earned: npEarned,
      max: 5,
      ruleAr: '5 نقاط عند بلوغ صافي القطاع المستهدف، 3 للربح الموجب، 0 للخسارة أو التعادل الصفري.',
      evidenceAr: np.value !== null ? `${np.value}%` : 'غير متوفر',
    });

    const aiSync = summarizeAiCategoryPenalty(
      aiFindings,
      ['low_profitability', 'pricing_problems'],
      3
    );
    evidence.push(...aiSync.evidence);

    const hasCoreProfitabilityData = gmEarned !== null;
    const pillarStatus: DimensionStatus = !hasCoreProfitabilityData
      ? 'insufficient_data'
      : npEarned === null || gm.status === 'estimated'
      ? 'partial_data'
      : 'evaluated';

    const rawScore = hasCoreProfitabilityData
      ? Math.max(0, (gmEarned ?? 0) + methodPts + costPts + (npEarned ?? 0) - aiSync.penalty)
      : null;

    pillars.push({
      id: 'profitability_pricing',
      titleAr: 'الربحية والتسعير',
      weightPercent: maxWeight,
      weightRationaleAr:
        'الوزن الأعلى (25%) لأن سلامة الهامش والتسعير تتحكم في جدوى كل طلب قبل أي توسع.',
      score: rawScore,
      maxScore: maxWeight,
      normalizedPercent: rawScore !== null ? round1((rawScore / maxWeight) * 100) : null,
      status: pillarStatus,
      confidenceLevel: derivePillarConfidence({
        missingCount: missingData.length,
        hasConfirmedFacts: gm.status === 'verified',
        hasOnlyEstimatesOrAiHypothesis: gm.status === 'estimated',
      }),
      criteria,
      evidence,
      missingData,
      aiFindingsLinked: aiSync.linkedIds,
      summaryAr:
        rawScore === null
          ? 'بيانات الإيرادات وتكلفة البضاعة غير كافية لتقييم الربحية.'
          : `حصل محور الربحية والتسعير على ${rawScore} من ${maxWeight} بناءً على الهامش ومنهجية التسعير.`,
    });
  }

  // -------------------------------------------------------------------------
  // Pillar 2: Sales & Revenue (15%)
  // -------------------------------------------------------------------------
  {
    const maxWeight = 15;
    const rev = answers.q2SalesRevenue.monthlyRevenueSar;
    const orders = answers.q2SalesRevenue.monthlyOrdersCount;
    const stability = answers.q2SalesRevenue.revenueStability;
    const criteria: EvaluationPillarCriterion[] = [];
    const evidence: EvaluationEvidenceItem[] = [];
    const missingData: string[] = [];

    if (rev === null) missingData.push('إجمالي المبيعات الشهرية');
    if (orders === null) missingData.push('عدد الطلبات الشهرية');

    const aiSync = summarizeAiCategoryPenalty(aiFindings, ['declining_sales'], 3);
    evidence.push(...aiSync.evidence);

    let pillarStatus: DimensionStatus = 'evaluated';
    let score: number | null = null;

    if (rev === null) {
      pillarStatus = 'insufficient_data';
      criteria.push({
        key: 'revenue_presence',
        labelAr: 'توفر وحجم المبيعات الشهرية',
        earned: null,
        max: 10,
        ruleAr: 'يتطلب إدخال إجمالي المبيعات لتقييم النشاط البيعي.',
        evidenceAr: 'المبيعات الشهرية غير مدخلة.',
      });
    } else {
      const volPts = rev === 0 ? 0 : orders !== null && orders >= 30 ? 7 : orders !== null && orders > 0 ? 5 : 4;
      const stabPts =
        stability === 'steady' ? 5 : stability === 'seasonal' ? 3 : stability === 'volatile' ? 1 : 1;
      const trendPenalty = financialReport.periodComparison.revenueDeclineDetected ? 3 : 0;

      criteria.push({
        key: 'sales_volume_aov',
        labelAr: 'حجم المبيعات وانتظام الطلبات',
        earned: volPts,
        max: 10,
        ruleAr: '7 نقاط عند توفر مبيعات > 0 و>= 30 طلباً شهرياً، 0 عند انعدام المبيعات.',
        evidenceAr: `المبيعات: ${rev} ر.س، الطلبات: ${orders ?? 'غير محدد'}.`,
      });
      criteria.push({
        key: 'revenue_stability_trend',
        labelAr: 'استقرار المبيعات واتجاه النمو',
        earned: Math.max(0, stabPts - trendPenalty),
        max: 5,
        ruleAr: '5 نقاط للاستقرار الثابت، 3 للموسمي، خصم 3 عند رصد تراجع >= 10% عن الفترة السابقة.',
        evidenceAr: `استقرار الإيرادات: ${stability}${
          financialReport.periodComparison.revenueDeclineDetected ? ' + تراجع مسجل عن الفترة السابقة' : ''
        }.`,
      });

      evidence.push({
        source: 'calculated_fact',
        descriptionAr: `إجمالي الإيرادات = ${rev} ر.س${orders !== null ? ` عبر ${orders} طلب` : ''}.`,
        isConfirmedFact: true,
      });

      pillarStatus = orders === null || stability === 'unknown' ? 'partial_data' : 'evaluated';
      score = Math.max(0, volPts + Math.max(0, stabPts - trendPenalty) - aiSync.penalty);
    }

    pillars.push({
      id: 'sales_revenue',
      titleAr: 'المبيعات ونمو الإيرادات',
      weightPercent: maxWeight,
      weightRationaleAr:
        'وزن 15% لقياس تدفق الطلب واستقرار الإيرادات كأساس لتغطية المصاريف.',
      score,
      maxScore: maxWeight,
      normalizedPercent: score !== null ? round1((score / maxWeight) * 100) : null,
      status: pillarStatus,
      confidenceLevel: derivePillarConfidence({
        missingCount: missingData.length,
        hasConfirmedFacts: rev !== null,
        hasOnlyEstimatesOrAiHypothesis: false,
      }),
      criteria,
      evidence,
      missingData,
      aiFindingsLinked: aiSync.linkedIds,
      summaryAr:
        score === null
          ? 'يتعذر تقييم أداء المبيعات لغياب رقم المبيعات الشهرية.'
          : `سجّل محور المبيعات ${score} من ${maxWeight} استناداً إلى حجم المبيعات واستقرارها.`,
    });
  }

  // -------------------------------------------------------------------------
  // Pillar 3: Expenses & Cashflow (15%)
  // -------------------------------------------------------------------------
  {
    const maxWeight = 15;
    const fixedOpex = answers.q4OperatingExpenses.monthlyFixedOpexSar;
    const runway = answers.q6BudgetCapacity.cashRunwayMonths;
    const acc = answers.q5OperationsManagement.accountingLevel;
    const criteria: EvaluationPillarCriterion[] = [];
    const evidence: EvaluationEvidenceItem[] = [];
    const missingData: string[] = [];

    if (fixedOpex === null) missingData.push('المصاريف التشغيلية الثابتة');
    if (runway === null) missingData.push('أشهر الأمان النقدي');

    const aiSync = summarizeAiCategoryPenalty(aiFindings, ['high_operating_expenses'], 2);
    evidence.push(...aiSync.evidence);

    if (fixedOpex === null && runway === null) {
      pillars.push({
        id: 'expenses_cashflow',
        titleAr: 'المصروفات والانضباط المالي',
        weightPercent: maxWeight,
        weightRationaleAr: 'وزن 15% لقياس ثقل المصاريف الثابتة وقدرة السيولة والرقابة المحاسبية.',
        score: null,
        maxScore: maxWeight,
        normalizedPercent: null,
        status: 'insufficient_data',
        confidenceLevel: 'low',
        criteria: [],
        evidence,
        missingData,
        aiFindingsLinked: aiSync.linkedIds,
        summaryAr: 'بيانات المصاريف الثابتة والأمان النقدي غير متوفرة للتقييم.',
      });
    } else {
      const gpVal = financialReport.currentPeriod.grossProfit.value;
      let opexBurdenPts: number | null = null;
      if (fixedOpex !== null && gpVal !== null && gpVal > 0) {
        const burdenRatio = fixedOpex / gpVal;
        opexBurdenPts = burdenRatio <= 0.4 ? 6 : burdenRatio <= 0.7 ? 4 : burdenRatio < 1 ? 2 : 0;
      } else if (fixedOpex !== null) {
        opexBurdenPts = fixedOpex === 0 ? 5 : 3;
      }

      const runwayPts =
        runway === null ? null : runway >= 3 ? 5 : runway >= 1 ? 3 : 1;
      const accPts =
        acc === 'accounting_software' ? 4 : acc === 'structured_sheets' ? 3 : acc === 'basic_notes' ? 1 : 0;

      criteria.push({
        key: 'opex_burden',
        labelAr: 'تناسب المصاريف الثابتة مع الربح',
        earned: opexBurdenPts,
        max: 6,
        ruleAr: '6 نقاط عندما لا تتجاوز المصاريف الثابتة 40% من إجمالي الربح.',
        evidenceAr: fixedOpex !== null ? `${fixedOpex} ر.س` : 'غير متوفر',
      });
      criteria.push({
        key: 'cash_runway',
        labelAr: 'هامش الأمان النقدي',
        earned: runwayPts,
        max: 5,
        ruleAr: '5 نقاط لتغطية ≥3 أشهر، 3 نقاط لـ 1–2 شهر، نقطة واحدة لأقل من شهر.',
        evidenceAr: runway !== null ? `${runway} شهر` : 'غير متوفر',
      });
      criteria.push({
        key: 'accounting_control',
        labelAr: 'مستوى الضبط المحاسبي',
        earned: accPts,
        max: 4,
        ruleAr: '4 نقاط للبرنامج المحاسبي، 3 للجداول المنظمة، 0 لغياب المحاسبة.',
        evidenceAr: acc,
      });

      evidence.push({
        source: 'diagnostic_answer',
        descriptionAr: `المستوى المحاسبي: ${acc}${runway !== null ? `، الأمان النقدي: ${runway} شهر` : ''}.`,
        isConfirmedFact: true,
      });

      const spikePenalty = financialReport.periodComparison.unusualExpenseSpikeDetected ? 2 : 0;
      const earned = Math.max(
        0,
        (opexBurdenPts ?? 0) + (runwayPts ?? 0) + accPts - spikePenalty - aiSync.penalty
      );
      const status: DimensionStatus =
        fixedOpex !== null && runway !== null && gpVal !== null ? 'evaluated' : 'partial_data';

      pillars.push({
        id: 'expenses_cashflow',
        titleAr: 'المصروفات والانضباط المالي',
        weightPercent: maxWeight,
        weightRationaleAr: 'وزن 15% لقياس ثقل المصاريف الثابتة وقدرة السيولة والرقابة المحاسبية.',
        score: earned,
        maxScore: maxWeight,
        normalizedPercent: round1((earned / maxWeight) * 100),
        status,
        confidenceLevel: derivePillarConfidence({
          missingCount: missingData.length,
          hasConfirmedFacts: fixedOpex !== null,
          hasOnlyEstimatesOrAiHypothesis: false,
        }),
        criteria,
        evidence,
        missingData,
        aiFindingsLinked: aiSync.linkedIds,
        summaryAr: `سجّل محور المصروفات والسيولة ${earned} من ${maxWeight}.`,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Pillar 4: Marketing Effectiveness (15%)
  // -------------------------------------------------------------------------
  {
    const maxWeight = 15;
    const adSpend = answers.q4OperatingExpenses.monthlyMarketingSpendSar;
    const tracksRoi = answers.q4OperatingExpenses.tracksMarketingRoi;
    const rev = answers.q2SalesRevenue.monthlyRevenueSar;
    const criteria: EvaluationPillarCriterion[] = [];
    const evidence: EvaluationEvidenceItem[] = [];
    const missingData: string[] = [];

    if (adSpend === null) missingData.push('ميزانية التسويق والإعلانات الشهرية');

    const aiSync = summarizeAiCategoryPenalty(aiFindings, ['ineffective_marketing'], 3);
    evidence.push(...aiSync.evidence);

    if (adSpend === null && tracksRoi === 'no') {
      // We still know ROI tracking is 'no', so evaluate partially unless adSpend is strictly required for ratio
    }

    const roiPts = tracksRoi === 'yes' ? 7 : tracksRoi === 'partial' ? 3 : 0;
    let ratioPts: number | null = null;
    if (adSpend !== null && rev !== null && rev > 0) {
      const ratioPct = round1((adSpend / rev) * 100);
      const healthyCeiling = benchmark.profile.healthyMarketingRatioPercent;
      ratioPts =
        ratioPct <= healthyCeiling
          ? 8
          : ratioPct <= healthyCeiling + 7
          ? 5
          : ratioPct <= healthyCeiling + 15
          ? 2
          : 0;
      evidence.push({
        source: 'sector_benchmark',
        descriptionAr: `نسبة التسويق إلى الإيراد ${ratioPct}% مقابل معيار القطاع ${healthyCeiling}%.`,
        isConfirmedFact: true,
      });
    } else if (adSpend === null) {
      missingData.push('نسبة الإنفاق الإعلاني إلى الإيرادات');
    }

    criteria.push({
      key: 'marketing_roi_tracking',
      labelAr: 'قياس عائد الإعلانات (ROAS / CPA)',
      earned: roiPts,
      max: 7,
      ruleAr: '7 نقاط للقياس المنتظم، 3 للجزئي، 0 عند غياب القياس.',
      evidenceAr: `تتبع العائد: ${tracksRoi}.`,
    });
    criteria.push({
      key: 'marketing_spend_ratio',
      labelAr: 'كفاءة نسبة التسويق مقارنة بالقطاع',
      earned: ratioPts,
      max: 8,
      ruleAr: '8 نقاط ضمن معيار القطاع، 5 أعلى بـ ≤7 نقاط، 0 عند التجاوز الحاد.',
      evidenceAr: ratioPts !== null ? `تم التقييم مقارنة بـ ${benchmark.profile.healthyMarketingRatioPercent}%` : 'بيان ناقص',
    });

    const isInsufficient = adSpend === null && rev === null;
    const score = isInsufficient
      ? null
      : Math.max(0, roiPts + (ratioPts ?? 0) - aiSync.penalty);

    pillars.push({
      id: 'marketing_effectiveness',
      titleAr: 'التسويق وكفاءة الاستحواذ',
      weightPercent: maxWeight,
      weightRationaleAr:
        'وزن 15% لضبط كفاءة الاستحواذ ومنع نزيف الميزانية الإعلانية غير المقاسة.',
      score,
      maxScore: maxWeight,
      normalizedPercent: score !== null ? round1((score / maxWeight) * 100) : null,
      status: isInsufficient ? 'insufficient_data' : ratioPts === null ? 'partial_data' : 'evaluated',
      confidenceLevel: derivePillarConfidence({
        missingCount: missingData.length,
        hasConfirmedFacts: ratioPts !== null,
        hasOnlyEstimatesOrAiHypothesis: false,
      }),
      criteria,
      evidence,
      missingData,
      aiFindingsLinked: aiSync.linkedIds,
      summaryAr:
        score === null
          ? 'بيانات المبيعات والميزانية التسويقية ناقصة لتقييم فعالية التسويق.'
          : `حصل محور التسويق على ${score} من ${maxWeight}.`,
    });
  }

  // -------------------------------------------------------------------------
  // Pillar 5: Inventory Management (10%)
  // -------------------------------------------------------------------------
  {
    const maxWeight = 10;
    const opsSys = answers.q5OperationsManagement.operationsSystem;
    const sector = answers.q1BusinessProfile.sector;
    const aiSync = summarizeAiCategoryPenalty(aiFindings, ['poor_inventory_management'], 4);
    const evidence: EvaluationEvidenceItem[] = [
      {
        source: 'diagnostic_answer',
        descriptionAr: `نظام تتبع الطلبات والمخزون المستخدم: ${opsSys}.`,
        isConfirmedFact: true,
      },
      ...aiSync.evidence,
    ];
    const missingData: string[] = [];

    if (sector === 'digital_products' || sector === 'services') {
      pillars.push({
        id: 'inventory_management',
        titleAr: 'إدارة المخزون',
        weightPercent: maxWeight,
        weightRationaleAr: 'وزن 10% لحماية رأس المال العامل ومنع تكدس أو نفاد الأصناف.',
        score: 8,
        maxScore: maxWeight,
        normalizedPercent: 80,
        status: 'evaluated',
        confidenceLevel: 'medium',
        criteria: [
          {
            key: 'digital_no_physical_stock',
            labelAr: 'طبيعة المخزون في النشاط الرقمي/الخدمي',
            earned: 8,
            max: 10,
            ruleAr: 'الأنشطة الرقمية والخدمية لا تواجه تجميد سيولة في مخزون مادي.',
            evidenceAr: `القطاع: ${sector}.`,
          },
        ],
        evidence,
        missingData: ['بيانات الطاقة الاستيعابية إن وجدت'],
        aiFindingsLinked: aiSync.linkedIds,
        summaryAr: 'طبيعة النشاط الرقمي/الخدمي تقلل مخاطر تكدس المخزون المادي.',
      });
    } else {
      const sysPts =
        opsSys === 'integrated_erp'
          ? 8
          : opsSys === 'ecommerce_platform'
          ? 6
          : opsSys === 'spreadsheets'
          ? 4
          : 1;
      missingData.push('معدل دوران المخزون ونسبة الأصناف الراكدة أو النافدة (يُجمع عبر المحادثة التشخيصية)');
      const score = Math.max(0, sysPts - aiSync.penalty);

      pillars.push({
        id: 'inventory_management',
        titleAr: 'إدارة المخزون',
        weightPercent: maxWeight,
        weightRationaleAr: 'وزن 10% لحماية رأس المال العامل ومنع تكدس أو نفاد الأصناف.',
        score,
        maxScore: maxWeight,
        normalizedPercent: round1((score / maxWeight) * 100),
        status: aiSync.linkedIds.length > 0 ? 'evaluated' : 'partial_data',
        confidenceLevel: aiSync.linkedIds.length > 0 ? 'medium' : 'low',
        criteria: [
          {
            key: 'inventory_tracking_system',
            labelAr: 'أداة تتبع المخزون والكميات',
            earned: sysPts,
            max: 10,
            ruleAr: '8 نقاط لنظام ERP متكامل، 6 لمنصة متجر، 4 للجداول، 1 للمحادثات اليدوية.',
            evidenceAr: `نظام التشغيل: ${opsSys}.`,
          },
        ],
        evidence,
        missingData,
        aiFindingsLinked: aiSync.linkedIds,
        summaryAr:
          aiSync.linkedIds.length > 0
            ? `تم تقييم المخزون بـ ${score} من ${maxWeight} مع دمج مؤشرات المحادثة التشخيصية.`
            : `تقييم أولي (${score}/${maxWeight}) استناداً لنظام إدارة المخزون؛ ينقصه معدل الدوران أو المخزون الراكد.`,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Pillar 6: Customer Retention & Experience (10%)
  // -------------------------------------------------------------------------
  {
    const maxWeight = 10;
    const channel = answers.q1BusinessProfile.primaryChannel;
    const aiSync = summarizeAiCategoryPenalty(aiFindings, ['weak_customer_retention'], 4);
    const evidence: EvaluationEvidenceItem[] = [
      {
        source: 'diagnostic_answer',
        descriptionAr: `قناة البيع الأساسية ومدى امتلاك بيانات العميل: ${channel}.`,
        isConfirmedFact: true,
      },
      ...aiSync.evidence,
    ];
    const missingData = [
      'معدل تكرار الشراء ونسبة المرتجعات أو شكاوى العملاء الفعلية',
    ];

    const channelOwnershipPts =
      channel === 'omnichannel'
        ? 7
        : channel === 'standalone_store'
        ? 6
        : channel === 'marketplace'
        ? 3
        : 2;
    const score = Math.max(0, channelOwnershipPts - aiSync.penalty);

    pillars.push({
      id: 'customer_retention',
      titleAr: 'العملاء والاحتفاظ بهم',
      weightPercent: maxWeight,
      weightRationaleAr: 'وزن 10% لأن تكرار الشراء وامتلاك قاعدة العملاء يقللان الاعتماد على الإعلانات.',
      score,
      maxScore: maxWeight,
      normalizedPercent: round1((score / maxWeight) * 100),
      status: aiSync.linkedIds.length > 0 ? 'evaluated' : 'partial_data',
      confidenceLevel: aiSync.linkedIds.length > 0 ? 'medium' : 'low',
      criteria: [
        {
          key: 'customer_channel_ownership',
          labelAr: 'امتلاك علاقة العميل وبناء الولاء',
          earned: channelOwnershipPts,
          max: 10,
          ruleAr: '7 نقاط لتعدد القنوات، 6 للمتجر المستقل، 3 للأسواق الوسيطة، 2 للرسائل المباشرة.',
          evidenceAr: `قناة البيع: ${channel}.`,
        },
      ],
      evidence,
      missingData,
      aiFindingsLinked: aiSync.linkedIds,
      summaryAr: `تقييم أولي (${score}/${maxWeight}) لملكية قناة العميل${
        aiSync.linkedIds.length > 0 ? ' بعد خصم مؤشرات ضعف الاحتفاظ من المحادثة' : ''
      }.`,
    });
  }

  // -------------------------------------------------------------------------
  // Pillar 7: Operations & Automation (10%)
  // -------------------------------------------------------------------------
  {
    const maxWeight = 10;
    const opsSys = answers.q5OperationsManagement.operationsSystem;
    const auto = answers.q5OperationsManagement.paymentAndShippingAutomation;
    const aiSync = summarizeAiCategoryPenalty(aiFindings, ['operational_inefficiencies'], 3);

    const opsPts =
      opsSys === 'integrated_erp'
        ? 5
        : opsSys === 'ecommerce_platform'
        ? 4
        : opsSys === 'spreadsheets'
        ? 2
        : 1;
    const autoPts = auto === 'automated' ? 5 : auto === 'semi_automated' ? 3 : 1;
    const score = Math.max(0, opsPts + autoPts - aiSync.penalty);

    pillars.push({
      id: 'operations_automation',
      titleAr: 'التشغيل والأتمتة',
      weightPercent: maxWeight,
      weightRationaleAr: 'وزن 10% لتقليل الأخطاء اليدوية وهدر الوقت التشغيلي.',
      score,
      maxScore: maxWeight,
      normalizedPercent: round1((score / maxWeight) * 100),
      status: 'evaluated',
      confidenceLevel: 'high',
      criteria: [
        {
          key: 'ops_workflow',
          labelAr: 'نظام تنفيذ الطلبات',
          earned: opsPts,
          max: 5,
          ruleAr: '5 لنظام ERP، 4 لمنصة متجر، 2 للجداول، 1 للمحادثات اليدوية.',
          evidenceAr: opsSys,
        },
        {
          key: 'payment_shipping_auto',
          labelAr: 'أتمتة الدفع وبوليصات الشحن',
          earned: autoPts,
          max: 5,
          ruleAr: '5 للأتمتة الكاملة، 3 للجزئية، 1 لليدوية.',
          evidenceAr: auto,
        },
      ],
      evidence: [
        {
          source: 'diagnostic_answer',
          descriptionAr: `نظام التشغيل: ${opsSys}، مستوى الأتمتة: ${auto}.`,
          isConfirmedFact: true,
        },
        ...aiSync.evidence,
      ],
      missingData: [],
      aiFindingsLinked: aiSync.linkedIds,
      summaryAr: `حصل محور التشغيل والأتمتة على ${score} من ${maxWeight}.`,
    });
  }

  // -------------------------------------------------------------------------
  // Data Sufficiency Gate & Final Overall Score
  // -------------------------------------------------------------------------
  const assessedPillars = pillars.filter((p) => p.status !== 'insufficient_data' && p.score !== null);
  const assessedWeightTotal = assessedPillars.reduce((sum, p) => sum + p.weightPercent, 0);
  const coveragePercent = Math.round((assessedWeightTotal / 100) * 100);

  const profitabilityPillar = pillars.find((p) => p.id === 'profitability_pricing');
  const salesPillar = pillars.find((p) => p.id === 'sales_revenue');

  const blockingMissingDataAr: string[] = [];
  if (!financialSnapshot.hasSufficientFinancialData) {
    blockingMissingDataAr.push(
      'عدم توفر الحد الأدنى للبيانات المالية الأساسية (المبيعات الشهرية، تكلفة البضاعة أو نسبتها، والمصاريف الثابتة)'
    );
  }
  if (financialSnapshot.dataCompletenessPercent < 50) {
    blockingMissingDataAr.push(
      `نسبة اكتمال البيانات الأساسية (${financialSnapshot.dataCompletenessPercent}%) أقل من الحد الأدنى المطلوب (50%)`
    );
  }
  if (assessedPillars.length < 4) {
    blockingMissingDataAr.push(
      `عدد المحاور القابلة للتقييم (${assessedPillars.length} من 7) أقل من الحد الأدنى (4 محاور)`
    );
  }
  if (
    profitabilityPillar?.status === 'insufficient_data' ||
    salesPillar?.status === 'insufficient_data'
  ) {
    blockingMissingDataAr.push('تعذر تقييم محوري الربحية والمبيعات الأساسيين');
  }
  if (
    integrityReport &&
    (integrityReport.hasBlockingIssues ||
      integrityReport.pausedCalculations.includes('evaluation_score'))
  ) {
    for (const reason of integrityReport.pausedReasonsAr) {
      if (!blockingMissingDataAr.includes(reason)) {
        blockingMissingDataAr.push(reason);
      }
    }
    if (blockingMissingDataAr.length === 0) {
      blockingMissingDataAr.push(
        'توجد مدخلات مالية غير مؤكدة أو متعارضة تتطلب توضيحاً من التاجر قبل إصدار التقييم النهائي'
      );
    }
  }

  let evaluationStatus: EvaluationStatus;
  let finalScore: number | null;
  let ratingLabelAr: string;
  let ratingSummaryAr: string;

  if (blockingMissingDataAr.length > 0) {
    evaluationStatus = 'insufficient_data';
    finalScore = null;
    ratingLabelAr = 'بيانات غير كافية لمنح تقييم نهائي';
    ratingSummaryAr =
      'حفاظاً على المصداقية ومنعاً لأي أرقام وهمية، لن يمنح نِصاب درجة نهائية من 100 قبل استكمال البيانات المالية الأساسية المذكورة أدناه.';
  } else {
    const rawEarned = assessedPillars.reduce((sum, p) => sum + (p.score ?? 0), 0);
    // Normalize strictly across assessed weight so unassessed secondary pillars neither inflate nor silently count as zero performance
    finalScore =
      assessedWeightTotal > 0 ? Math.round((rawEarned / assessedWeightTotal) * 100) : null;

    const allFullEvaluated = pillars.every((p) => p.status === 'evaluated');
    evaluationStatus = allFullEvaluated ? 'complete' : 'provisional';

    if (finalScore === null) {
      evaluationStatus = 'insufficient_data';
      ratingLabelAr = 'بيانات غير كافية لمنح تقييم نهائي';
      ratingSummaryAr = 'يتعذر احتساب درجة نهائية موثوقة من المدخلات الحالية.';
    } else if (finalScore < 40) {
      ratingLabelAr =
        evaluationStatus === 'provisional'
          ? 'تقييم أولي: وضع حرج يحتاج معالجة فورية'
          : 'وضع حرج يحتاج معالجة فورية';
      ratingSummaryAr =
        'تُظهر المؤشرات الموثقة فجوات حادة في الربحية أو المصاريف أو التشغيل تتطلب تصحيحاً عاجلاً قبل التوسع.';
    } else if (finalScore < 65) {
      ratingLabelAr =
        evaluationStatus === 'provisional'
          ? 'تقييم أولي: تشغيل نامٍ بفجوات مؤثرة'
          : 'تشغيل نامٍ بفجوات مؤثرة';
      ratingSummaryAr =
        'المتجر قائم ويعمل لكن هناك فرصاً واضحة لاسترداد الأرباح الضائعة في التسعير والتسويق والتشغيل.';
    } else if (finalScore < 82) {
      ratingLabelAr =
        evaluationStatus === 'provisional'
          ? 'تقييم أولي: أداء مستقر وقابل للتحسين'
          : 'أداء مستقر وقابل للتحسين';
      ratingSummaryAr =
        'الأساس المالي والتشغيلي سليم مع وجود محاور محددة يمكن تحسينها لرفع صافي الربح.';
    } else {
      ratingLabelAr =
        evaluationStatus === 'provisional'
          ? 'تقييم أولي: متجر ناضج وجاهز للتوسع'
          : 'متجر ناضج وجاهز للتوسع';
      ratingSummaryAr =
        'الهوامش والانضباط المالي والتشغيلي في مستوى متقدم يسمح بالتوسع المحسوب.';
    }
  }

  const highConfCount = assessedPillars.filter((p) => p.confidenceLevel === 'high').length;
  const lowConfCount = pillars.filter((p) => p.confidenceLevel === 'low').length;
  const overallConfidence: DiagnosticConfidenceLevel =
    evaluationStatus === 'insufficient_data' || lowConfCount >= 4
      ? 'low'
      : highConfCount >= 4 && financialSnapshot.dataCompletenessPercent >= 75
      ? 'high'
      : 'medium';

  return {
    engineVersion: '1.0.0',
    evaluatedAt: new Date().toISOString(),
    evaluationStatus,
    finalScore,
    maxScore: 100,
    assessedWeightTotal,
    coveragePercent,
    overallConfidence,
    ratingLabelAr,
    ratingSummaryAr,
    blockingMissingDataAr,
    methodologyNoteAr:
      'تُوزَّع الأوزان وفق منهجية الأثر المالي والتشغيلي: الربحية والتسعير 25%، المبيعات 15%، المصروفات والسيولة 15%، التسويق 15%، المخزون 10%، العملاء 10%، والتشغيل والأتمتة 10%. لا تُمنح درجة نهائية إذا كانت البيانات الأساسية غير كافية.',
    pillars,
  };
}
