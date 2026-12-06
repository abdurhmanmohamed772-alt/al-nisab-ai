/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CriterionScore,
  DimensionScore,
  DimensionStatus,
  FinancialAnalysisSnapshot,
  MaturityScoreResult,
  MaturityTierId,
  NisabDiagnosticAnswers,
} from './types';

function resolveFactOrEstimateValue(
  snapshot: FinancialAnalysisSnapshot,
  factKey: string,
  estimateKey: string
): { value: number | null; isEstimate: boolean } {
  const fact = snapshot.calculatedFacts.find((f) => f.key === factKey);
  if (fact) {
    return { value: fact.value, isEstimate: false };
  }
  const estimate = snapshot.estimates.find((e) => e.key === estimateKey);
  if (estimate) {
    return { value: estimate.estimatedValue, isEstimate: true };
  }
  return { value: null, isEstimate: false };
}

function classifyMaturityTier(totalScore: number): {
  tierId: MaturityTierId;
  tierLabelAr: string;
  tierSummaryAr: string;
} {
  if (totalScore < 35) {
    return {
      tierId: 'critical_chaotic',
      tierLabelAr: 'مرحلة التأسيس العشوائي (حرج)',
      tierSummaryAr:
        'المتجر يفتقر إلى بيانات مالية أساسية أو ضوابط تسعير ورقابة رقمية؛ الأولوية الفورية لوقف أي نزيف خفي وضبط الأرقام.',
    };
  }
  if (totalScore < 60) {
    return {
      tierId: 'developing_vulnerable',
      tierLabelAr: 'مرحلة التشغيل النامي (بحاجة لضبط)',
      tierSummaryAr:
        'يوجد نشاط بيعي قائم لكن توجد فجوات مؤثرة في دقة التسعير أو تتبع المصاريف أو الأتمتة التشغيلية.',
    };
  }
  if (totalScore < 80) {
    return {
      tierId: 'stable_operational',
      tierLabelAr: 'مرحلة الاستقرار التشغيلي (جيد)',
      tierSummaryAr:
        'الأساس المالي والتشغيلي سليم عموماً، ويمكن رفع صافي الربح عبر تحسين الهوامش وأتمتة العمليات المتبقية.',
    };
  }
  return {
    tierId: 'mature_scalable',
    tierLabelAr: 'مرحلة النضج المالي والرقمي (متقدم)',
    tierSummaryAr:
      'المتجر يمتلك وضوحاً مالياً وبنية رقمية ناضجة تؤهله للتوسع التسويقي والربحي المحسوب.',
  };
}

/**
 * Computes the 100-point Financial & Digital Maturity Score across 5 transparent weighted dimensions.
 * Never awards performance points for missing financial data.
 */
export function calculateMaturityScore(
  answers: NisabDiagnosticAnswers,
  snapshot: FinancialAnalysisSnapshot
): MaturityScoreResult {
  const dimensions: DimensionScore[] = [];

  // ---------------------------------------------------------------------------
  // 1. Pricing & Unit Economics (25 pts)
  // ---------------------------------------------------------------------------
  const pricingMethodMap: Record<
    NisabDiagnosticAnswers['q3CogsPricing']['pricingMethod'],
    { pts: number; reasonAr: string }
  > = {
    value_and_margin: {
      pts: 10,
      reasonAr: 'تسعير مبني على التكلفة الفعلية والهامش المستهدف والقيمة السوقية.',
    },
    cost_plus_margin: {
      pts: 9,
      reasonAr: 'تسعير منضبط مبني على التكلفة وإضافة هامش ربح واضح.',
    },
    competitor_matching: {
      pts: 3,
      reasonAr: 'الاعتماد على أسعار المنافسين دون ضمان تغطية تكاليفك الخاصة.',
    },
    intuitive_guess: {
      pts: 1,
      reasonAr: 'تسعير تقديري عشوائي يعرض المتجر لخسائر غير مرئية.',
    },
    unknown: {
      pts: 0,
      reasonAr: 'آلية التسعير غير محددة.',
    },
  };
  const pricingScore = pricingMethodMap[answers.q3CogsPricing.pricingMethod];

  const unitCostMap: Record<
    NisabDiagnosticAnswers['q3CogsPricing']['includesPackagingAndShippingInCost'],
    { pts: number; reasonAr: string }
  > = {
    yes: {
      pts: 8,
      reasonAr: 'التكلفة تشمل المنتج والتغليف والشحن المحمّل على المتجر بالكامل.',
    },
    partial: {
      pts: 4,
      reasonAr: 'يتم احتساب جزء من التكاليف المرافقة فقط، ما قد يضغط الهامش الفعلي.',
    },
    no: {
      pts: 0,
      reasonAr: 'عدم إدراج التغليف أو الشحن ضمن تكلفة الوحدة يشوه حساب الربحية.',
    },
    unknown: {
      pts: 0,
      reasonAr: 'غير معروف هل تشمل التكلفة التغليف والشحن أم لا.',
    },
  };
  const unitCostScore = unitCostMap[answers.q3CogsPricing.includesPackagingAndShippingInCost];

  const marginLookup = resolveFactOrEstimateValue(
    snapshot,
    'gross_margin_percent',
    'estimated_gross_margin_percent'
  );
  let grossMarginCriterion: CriterionScore;
  if (marginLookup.value === null) {
    grossMarginCriterion = {
      key: 'gross_margin_health',
      labelAr: 'سلامة هامش الربح الإجمالي',
      earned: 0,
      max: 7,
      reasonAr: 'لم تُمنح نقاط لأن بيانات المبيعات أو تكلفة المنتجات ناقصة (لا اختلاق للأرقام).',
    };
  } else if (marginLookup.value >= 35) {
    grossMarginCriterion = {
      key: 'gross_margin_health',
      labelAr: 'سلامة هامش الربح الإجمالي',
      earned: marginLookup.isEstimate ? 5 : 7,
      max: 7,
      reasonAr: marginLookup.isEstimate
        ? `هامش تقديري مرتفع (${marginLookup.value}%) — مُنحت نقاط منقوصة لكون التكلفة نسبة تقديرية.`
        : `هامش ربح إجمالي صحي (${marginLookup.value}%).`,
    };
  } else if (marginLookup.value >= 20) {
    grossMarginCriterion = {
      key: 'gross_margin_health',
      labelAr: 'سلامة هامش الربح الإجمالي',
      earned: marginLookup.isEstimate ? 4 : 5,
      max: 7,
      reasonAr: `هامش إجمالي متوسط (${marginLookup.value}%) يحتاج مراقبة مع تكاليف الإعلانات.`,
    };
  } else if (marginLookup.value >= 10) {
    grossMarginCriterion = {
      key: 'gross_margin_health',
      labelAr: 'سلامة هامش الربح الإجمالي',
      earned: 2,
      max: 7,
      reasonAr: `هامش إجمالي ضعيف (${marginLookup.value}%) لا يتحمل مصاريف تسويق مرتفعة.`,
    };
  } else {
    grossMarginCriterion = {
      key: 'gross_margin_health',
      labelAr: 'سلامة هامش الربح الإجمالي',
      earned: 0,
      max: 7,
      reasonAr: `هامش إجمالي حرج أو سالب (${marginLookup.value}%).`,
    };
  }

  const dim1Criteria: CriterionScore[] = [
    {
      key: 'pricing_method',
      labelAr: 'منهجية التسعير',
      earned: pricingScore.pts,
      max: 10,
      reasonAr: pricingScore.reasonAr,
    },
    {
      key: 'unit_cost_completeness',
      labelAr: 'شمولية تكلفة الوحدة (التغليف والشحن)',
      earned: unitCostScore.pts,
      max: 8,
      reasonAr: unitCostScore.reasonAr,
    },
    grossMarginCriterion,
  ];
  const dim1Score = dim1Criteria.reduce((acc, c) => acc + c.earned, 0);
  const dim1Status: DimensionStatus =
    marginLookup.value === null
      ? 'partial_data'
      : marginLookup.isEstimate
      ? 'partial_data'
      : 'evaluated';

  dimensions.push({
    id: 'pricing_and_unit_economics',
    titleAr: 'اقتصاديات التسعير وتكلفة المنتج',
    weightPercent: 25,
    score: dim1Score,
    maxScore: 25,
    status: dim1Status,
    criteria: dim1Criteria,
  });

  // ---------------------------------------------------------------------------
  // 2. Financial Health & Operating Margins (25 pts)
  // ---------------------------------------------------------------------------
  const hasFixedOpex = answers.q4OperatingExpenses.monthlyFixedOpexSar !== null;
  const hasAdSpend = answers.q4OperatingExpenses.monthlyMarketingSpendSar !== null;
  const opexVisibilityCriterion: CriterionScore = {
    key: 'opex_visibility',
    labelAr: 'وضوح المصاريف التشغيلية والتسويقية',
    earned: hasFixedOpex && hasAdSpend ? 8 : hasFixedOpex || hasAdSpend ? 4 : 0,
    max: 8,
    reasonAr:
      hasFixedOpex && hasAdSpend
        ? 'تم الإفصاح بوضوح عن المصاريف الثابتة وميزانية التسويق.'
        : hasFixedOpex || hasAdSpend
        ? 'أحد بنود المصاريف (التشغيلية أو التسويقية) غير محدد.'
        : 'المصاريف التشغيلية والتسويقية غير معروفة حالياً.',
  };

  let opProfitCriterion: CriterionScore;
  const exactOpMargin = snapshot.calculatedFacts.find(
    (f) => f.key === 'operating_margin_percent'
  );
  const estOpNet = snapshot.estimates.find(
    (e) => e.key === 'estimated_operating_net_profit'
  );

  if (exactOpMargin) {
    if (exactOpMargin.value >= 15) {
      opProfitCriterion = {
        key: 'operating_profitability',
        labelAr: 'توازن الربحية التشغيلية',
        earned: 10,
        max: 10,
        reasonAr: `هامش صافي تشغيلي قوي (${exactOpMargin.value}%).`,
      };
    } else if (exactOpMargin.value > 0) {
      opProfitCriterion = {
        key: 'operating_profitability',
        labelAr: 'توازن الربحية التشغيلية',
        earned: 6,
        max: 10,
        reasonAr: `صافي ربح تشغيلي موجب لكنه محدود (${exactOpMargin.value}%).`,
      };
    } else {
      opProfitCriterion = {
        key: 'operating_profitability',
        labelAr: 'توازن الربحية التشغيلية',
        earned: 1,
        max: 10,
        reasonAr: `عجز تشغيلي فعلي (${exactOpMargin.value}%) يتطلب مراجعة المصاريف أو التسعير.`,
      };
    }
  } else if (estOpNet) {
    opProfitCriterion = {
      key: 'operating_profitability',
      labelAr: 'توازن الربحية التشغيلية',
      earned: estOpNet.estimatedValue > 0 ? 4 : 1,
      max: 10,
      reasonAr:
        estOpNet.estimatedValue > 0
          ? 'المؤشر التقديري يظهر فائضاً تشغيلياً، بانتظار أرقام COGS فعلية لتأكيده.'
          : 'المؤشر التقديري ينبه إلى عجز تشغيلي محتمل.',
    };
  } else {
    opProfitCriterion = {
      key: 'operating_profitability',
      labelAr: 'توازن الربحية التشغيلية',
      earned: 0,
      max: 10,
      reasonAr: 'لا يمكن تقييم الربحية التشغيلية لغياب بيانات المبيعات أو التكاليف.',
    };
  }

  const roasMap: Record<
    NisabDiagnosticAnswers['q4OperatingExpenses']['tracksMarketingRoi'],
    { pts: number; reasonAr: string }
  > = {
    yes: { pts: 7, reasonAr: 'يتم قياس عائد الإنفاق الإعلاني وتكلفة الاستحواذ بانتظام.' },
    partial: { pts: 3, reasonAr: 'متابعة جزئية للأداء الإعلاني بدون ربط مباشر بصافي الربح.' },
    no: { pts: 0, reasonAr: 'غياب قياس عائد الإعلانات يعرض الميزانية للهدر.' },
  };
  const roasScore = roasMap[answers.q4OperatingExpenses.tracksMarketingRoi];

  const dim2Criteria: CriterionScore[] = [
    opexVisibilityCriterion,
    opProfitCriterion,
    {
      key: 'marketing_roi_tracking',
      labelAr: 'قياس عائد الإنفاق التسويقي (ROAS)',
      earned: roasScore.pts,
      max: 7,
      reasonAr: roasScore.reasonAr,
    },
  ];
  const dim2Score = dim2Criteria.reduce((acc, c) => acc + c.earned, 0);
  const dim2Status: DimensionStatus =
    !exactOpMargin && !estOpNet
      ? hasFixedOpex || hasAdSpend
        ? 'partial_data'
        : 'insufficient_data'
      : exactOpMargin
      ? 'evaluated'
      : 'partial_data';

  dimensions.push({
    id: 'financial_health_and_margins',
    titleAr: 'السلامة المالية والمصاريف التشغيلية',
    weightPercent: 25,
    score: dim2Score,
    maxScore: 25,
    status: dim2Status,
    criteria: dim2Criteria,
  });

  // ---------------------------------------------------------------------------
  // 3. Digital Operations Maturity (20 pts)
  // ---------------------------------------------------------------------------
  const opsSystemMap: Record<
    NisabDiagnosticAnswers['q5OperationsManagement']['operationsSystem'],
    { pts: number; reasonAr: string }
  > = {
    integrated_erp: { pts: 10, reasonAr: 'ربط متكامل بين المتجر والمخزون والمحاسبة.' },
    ecommerce_platform: { pts: 8, reasonAr: 'إدارة الطلبات عبر منصة تجارة إلكترونية مخصصة.' },
    spreadsheets: { pts: 5, reasonAr: 'الاعتماد على الجداول اليدوية يرفع الجهد واحتمال الخطأ.' },
    manual_chat: { pts: 2, reasonAr: 'إدارة الطلبات بالمحادثات اليدوية تعيق التوسع.' },
  };
  const opsScore = opsSystemMap[answers.q5OperationsManagement.operationsSystem];

  const automationMap: Record<
    NisabDiagnosticAnswers['q5OperationsManagement']['paymentAndShippingAutomation'],
    { pts: number; reasonAr: string }
  > = {
    automated: { pts: 5, reasonAr: 'الدفع الإلكتروني وبوليصات الشحن مربوطة آلياً.' },
    semi_automated: { pts: 3, reasonAr: 'أتمتة جزئية في الدفع أو الشحن.' },
    manual: { pts: 1, reasonAr: 'إجراءات الدفع والشحن يدوية وتستهلك وقت التشغيل.' },
  };
  const autoScore = automationMap[answers.q5OperationsManagement.paymentAndShippingAutomation];

  const channelMap: Record<
    NisabDiagnosticAnswers['q1BusinessProfile']['primaryChannel'],
    { pts: number; reasonAr: string }
  > = {
    omnichannel: { pts: 5, reasonAr: 'تنوع مدروس في قنوات البيع يقلل مخاطر الاعتماد على مصدر واحد.' },
    standalone_store: { pts: 4, reasonAr: 'متجر إلكتروني مستقل يسهّل جمع البيانات وبناء الولاء.' },
    marketplace: { pts: 3, reasonAr: 'البيع عبر الأسواق الوسيطة يرفع العمولات ويقلل التحكم بالعميل.' },
    social_dm: { pts: 1, reasonAr: 'حصر البيع في رسائل التواصل يعيق الأتمتة وقياس التحويل.' },
  };
  const channelScore = channelMap[answers.q1BusinessProfile.primaryChannel];

  const dim3Criteria: CriterionScore[] = [
    {
      key: 'orders_inventory_system',
      labelAr: 'نظام إدارة الطلبات والمخزون',
      earned: opsScore.pts,
      max: 10,
      reasonAr: opsScore.reasonAr,
    },
    {
      key: 'payment_shipping_automation',
      labelAr: 'أتمتة الدفع والشحن',
      earned: autoScore.pts,
      max: 5,
      reasonAr: autoScore.reasonAr,
    },
    {
      key: 'sales_channel_maturity',
      labelAr: 'نضج قناة البيع الرقمية',
      earned: channelScore.pts,
      max: 5,
      reasonAr: channelScore.reasonAr,
    },
  ];
  dimensions.push({
    id: 'digital_operations_maturity',
    titleAr: 'إدارة المتجر والتحول الرقمي',
    weightPercent: 20,
    score: dim3Criteria.reduce((acc, c) => acc + c.earned, 0),
    maxScore: 20,
    status: 'evaluated',
    criteria: dim3Criteria,
  });

  // ---------------------------------------------------------------------------
  // 4. Accounting & Data Discipline (15 pts)
  // ---------------------------------------------------------------------------
  const accountingMap: Record<
    NisabDiagnosticAnswers['q5OperationsManagement']['accountingLevel'],
    { pts: number; reasonAr: string }
  > = {
    accounting_software: { pts: 9, reasonAr: 'استخدام برنامج محاسبي منظم لفصل الإيرادات والمصروفات.' },
    structured_sheets: { pts: 6, reasonAr: 'سجلات مالية منظمة في جداول إلكترونية.' },
    basic_notes: { pts: 3, reasonAr: 'تدوين أولي متفرق غير كافٍ لإعداد قوائم مالية موثوقة.' },
    none: { pts: 0, reasonAr: 'لا يوجد تتبع محاسبي منظم للتدفقات المالية.' },
  };
  const accScore = accountingMap[answers.q5OperationsManagement.accountingLevel];

  const completenessPoints = Math.round((snapshot.dataCompletenessPercent / 100) * 6);
  const dim4Criteria: CriterionScore[] = [
    {
      key: 'accounting_system',
      labelAr: 'مستوى التتبع المحاسبي',
      earned: accScore.pts,
      max: 9,
      reasonAr: accScore.reasonAr,
    },
    {
      key: 'diagnostic_data_completeness',
      labelAr: 'اكتمال البيانات المالية الأساسية',
      earned: completenessPoints,
      max: 6,
      reasonAr: `نسبة توفر البيانات الرقمية الأساسية في الإجابات: ${snapshot.dataCompletenessPercent}%.`,
    },
  ];
  dimensions.push({
    id: 'accounting_and_data_discipline',
    titleAr: 'الرقابة المحاسبية وجودة البيانات',
    weightPercent: 15,
    score: dim4Criteria.reduce((acc, c) => acc + c.earned, 0),
    maxScore: 15,
    status: snapshot.dataCompletenessPercent === 100 ? 'evaluated' : 'partial_data',
    criteria: dim4Criteria,
  });

  // ---------------------------------------------------------------------------
  // 5. Budget & Growth Readiness (15 pts)
  // ---------------------------------------------------------------------------
  const budgetVal = answers.q6BudgetCapacity.available90DayBudgetSar;
  const budgetCriterion: CriterionScore =
    budgetVal === null
      ? {
          key: 'budget_clarity',
          labelAr: 'وضوح ميزانية الـ 90 يوماً',
          earned: 0,
          max: 6,
          reasonAr: 'الميزانية المتاحة غير محددة.',
        }
      : budgetVal > 0
      ? {
          key: 'budget_clarity',
          labelAr: 'وضوح ميزانية الـ 90 يوماً',
          earned: 6,
          max: 6,
          reasonAr: `تم تحديد ميزانية واضحة (${budgetVal} ر.س) تتيح تخطيط الأولويات بدقة.`,
        }
      : {
          key: 'budget_clarity',
          labelAr: 'وضوح ميزانية الـ 90 يوماً',
          earned: 3,
          max: 6,
          reasonAr: 'الميزانية المعلنة صفرية؛ هذا واضح تشخيصياً لكنه يقيد خيارات التوسع المدفوع.',
        };

  const runway = answers.q6BudgetCapacity.cashRunwayMonths;
  const runwayCriterion: CriterionScore =
    runway === null
      ? {
          key: 'cash_runway_safety',
          labelAr: 'هامش الأمان النقدي',
          earned: 0,
          max: 5,
          reasonAr: 'عدد أشهر الأمان النقدي غير معروف.',
        }
      : runway >= 3
      ? {
          key: 'cash_runway_safety',
          labelAr: 'هامش الأمان النقدي',
          earned: 5,
          max: 5,
          reasonAr: `تغطية نقدية جيدة (${runway} أشهر).`,
        }
      : runway >= 1
      ? {
          key: 'cash_runway_safety',
          labelAr: 'هامش الأمان النقدي',
          earned: 3,
          max: 5,
          reasonAr: `تغطية نقدية محدودة (${runway} شهر) تتطلب حذراً في الالتزامات.`,
        }
      : {
          key: 'cash_runway_safety',
          labelAr: 'هامش الأمان النقدي',
          earned: 1,
          max: 5,
          reasonAr: 'هامش الأمان النقدي أقل من شهر واحد (مخاطرة سيولة عالية).',
        };

  const goalCriterion: CriterionScore = {
    key: 'goal_clarity',
    labelAr: 'وضوح الأولوية الاستراتيجية',
    earned: 4,
    max: 4,
    reasonAr: 'تم تحديد الهدف الأساسي للـ 90 يوماً القادمة.',
  };

  const dim5Criteria: CriterionScore[] = [budgetCriterion, runwayCriterion, goalCriterion];
  dimensions.push({
    id: 'budget_and_growth_readiness',
    titleAr: 'الميزانية والجاهزية للنمو',
    weightPercent: 15,
    score: dim5Criteria.reduce((acc, c) => acc + c.earned, 0),
    maxScore: 15,
    status: budgetVal !== null && runway !== null ? 'evaluated' : 'partial_data',
    criteria: dim5Criteria,
  });

  const totalScore = dimensions.reduce((acc, d) => acc + d.score, 0);
  const tier = classifyMaturityTier(totalScore);

  return {
    totalScore,
    maxTotalScore: 100,
    tierId: tier.tierId,
    tierLabelAr: tier.tierLabelAr,
    tierSummaryAr: tier.tierSummaryAr,
    dimensions,
  };
}
