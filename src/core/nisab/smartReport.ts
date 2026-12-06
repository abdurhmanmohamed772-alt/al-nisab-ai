/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BeforeAfterCalculationResult,
  FinancialAnalysisSnapshot,
  GrowthBarrier,
  IdentifiedProblem,
  MaturityScoreResult,
  MaturitySummaryBreakdown,
  NisabDiagnosticAnswers,
  NisabSmartRead,
  TopActionableStep,
} from './types';

const BARRIER_LABELS_AR: Record<GrowthBarrier, string> = {
  lack_of_marketing_knowledge: 'نقص الخبرة التسويقية والوعي بالعلامة',
  high_ad_costs: 'ارتفاع تكلفة الإعلانات مقارنة بالهامش',
  no_time_manual_replies: 'ضيق الوقت بسبب الرد اليدوي وتنسيق الطلبات',
  insufficient_working_capital: 'محدودية رأس المال العامل لتوفير مخزون جاهز',
};

function resolveEffectiveMonthlyUsdBudget(answers: NisabDiagnosticAnswers): number | null {
  if (typeof answers.q6BudgetCapacity.monthlyToolsBudgetUsd === 'number') {
    return answers.q6BudgetCapacity.monthlyToolsBudgetUsd;
  }
  switch (answers.q6BudgetCapacity.monthlyToolsBudgetTier) {
    case 'free_only':
      return 0;
    case 'under_30_usd':
      return 29;
    case 'between_30_100_usd':
      return 60;
    case 'over_100_usd':
      return 120;
    default:
      return null;
  }
}

/**
 * Produces transparent Strong Areas, Weak Areas, and Missing Information for the Maturity Gauge
 * strictly grounded in the store's actual answers—never inventing missing metrics.
 */
export function buildMaturityBreakdown(
  answers: NisabDiagnosticAnswers,
  snapshot: FinancialAnalysisSnapshot,
  maturityScore: MaturityScoreResult
): MaturitySummaryBreakdown {
  const strongAreasAr: string[] = [];
  const weakAreasAr: string[] = [];
  const missingInfoAr: string[] = snapshot.missingData.map((m) => m.labelAr);

  // Strong signals grounded in answers
  const unit = answers.q3CogsPricing.unitExample;
  if (unit && unit.productCostSar !== null && unit.sellingPriceSar !== null) {
    const direct =
      (unit.productCostSar ?? 0) +
      (unit.packagingCostSar ?? 0) +
      (unit.deliveryCostSar ?? 0);
    if (unit.sellingPriceSar > direct) {
      strongAreasAr.push(
        `معرفة واضحة للتكاليف المباشرة للوحدة (${direct}) وتحقيق هامش ظاهري أولي موجب قبل المصاريف الخفية.`
      );
    }
  }
  if (
    answers.q3CogsPricing.pricingMethod === 'value_and_margin' ||
    answers.q3CogsPricing.pricingMethod === 'cost_plus_margin'
  ) {
    strongAreasAr.push('وجود قاعدة تسعير واضحة مبنية على التكلفة بدلاً من التخمين العشوائي.');
  }
  if (
    answers.q1BusinessProfile.primaryChannel === 'standalone_store' ||
    answers.q1BusinessProfile.primaryChannel === 'omnichannel'
  ) {
    strongAreasAr.push('توفر قناة بيع رقمية منظمة قابلة للربط البرمجي وقياس التحويلات.');
  }
  if (
    answers.q5OperationsManagement.accountingLevel === 'accounting_software' ||
    answers.q5OperationsManagement.accountingLevel === 'structured_sheets'
  ) {
    strongAreasAr.push('انضباط محاسبي واضح في توثيق الإيرادات والمصروفات.');
  }
  if (
    answers.q6BudgetCapacity.monthlyToolsBudgetUsd !== undefined &&
    answers.q6BudgetCapacity.monthlyToolsBudgetUsd !== null
  ) {
    strongAreasAr.push(
      `وضوح سقف ميزانية الأدوات الرقمية الشهرية (${answers.q6BudgetCapacity.monthlyToolsBudgetUsd} دولار/شهر) مما يتيح تخطيطاً واقعياً.`
    );
  } else if (answers.q6BudgetCapacity.available90DayBudgetSar !== null) {
    strongAreasAr.push(
      `تحديد واضح لميزانية التحسين للـ 90 يوماً القادمة (${answers.q6BudgetCapacity.available90DayBudgetSar} ر.س).`
    );
  }

  // Weak areas grounded in answers
  if (answers.q1BusinessProfile.primaryChannel === 'social_dm') {
    weakAreasAr.push('الاعتماد على رسائل التواصل المباشرة يربط كل طلب بمجهود يدوي ويعيق الأتمتة.');
  }
  if (
    answers.q2SalesRevenue.teamSize === 'solo' &&
    (answers.q2SalesRevenue.trackingMethod === 'paper_notebook' ||
      answers.q2SalesRevenue.trackingMethod === 'mobile_notes' ||
      answers.q5OperationsManagement.operationsSystem === 'manual_chat')
  ) {
    weakAreasAr.push(
      'تشغيل المشروع منفرداً مع دفتر ورقي أو ملاحظات الجوال يستهلك الوقت ويخفي حركة المخزون والربح اللحظي.'
    );
  }
  if (
    answers.q3CogsPricing.costInclusionScope === 'goods_and_packaging_only' ||
    answers.q3CogsPricing.includesPackagingAndShippingInCost !== 'yes'
  ) {
    weakAreasAr.push(
      'هيكل التسعير الحالي لا يدرج كافة التكاليف (مثل الإعلانات والهالك ورسوم الدفع) ضمن تكلفة الوحدة.'
    );
  }
  if (answers.q4OperatingExpenses.cashflowClarity === 'good_sales_disappearing_cash') {
    weakAreasAr.push(
      'انخفاض وضوح السيولة نهاية الشهر رغم المبيعات الجيدة (تسرّب أرباح أو تجميد نقد في المخزون).'
    );
  }
  if (answers.q4OperatingExpenses.tracksMarketingRoi === 'no') {
    weakAreasAr.push('غياب قياس عائد الإعلانات (ROAS) وتكلفة الاستحواذ الفعلية للطلب.');
  }
  if (
    answers.q5OperationsManagement.accountingLevel === 'none' ||
    answers.q5OperationsManagement.accountingLevel === 'basic_notes'
  ) {
    weakAreasAr.push('ضعف التوثيق المحاسبي المنظم وفصل التدفقات النقدية.');
  }

  if (strongAreasAr.length === 0) {
    strongAreasAr.push('تمتلك وضوحاً أولياً في هوية النشاط والأولوية الاستراتيجية للمرحلة القادمة.');
  }
  if (weakAreasAr.length === 0 && maturityScore.totalScore < 80) {
    weakAreasAr.push('توجد فرص لتحسين الأتمتة ورفع كفاءة الهوامش في المحاور ذات الدرجات المتوسطة.');
  }

  return {
    strongAreasAr,
    weakAreasAr,
    missingInfoAr,
    scoreMethodologySummaryAr:
      'يُحتسب مؤشر النضج من 100 نقطة عبر 5 أوزان موثقة: اقتصاديات التسعير (25)، السلامة المالية (25)، التشغيل الرقمي (20)، الضبط المحاسبي والبيانات (15)، والميزانية والجاهزية (15). لا تُمنح أي نقاط أداء لحقول ناقصة.',
  };
}

/**
 * Generates the official "قراءة نِصاب الذكية (NISAB Smart Read)" executive synthesis
 * connecting pricing, manual solo load, cashflow disappearance, working capital, and marketing.
 */
export function buildNisabSmartRead(
  answers: NisabDiagnosticAnswers,
  params: {
    financialSnapshot: FinancialAnalysisSnapshot;
    topTwoProblems: IdentifiedProblem[];
    beforeAfterSummary?: BeforeAfterCalculationResult;
  }
): NisabSmartRead {
  const { financialSnapshot, topTwoProblems, beforeAfterSummary } = params;
  const storeName = answers.q1BusinessProfile.storeName?.trim() || 'متجرك';
  const isSolo = answers.q2SalesRevenue.teamSize === 'solo';
  const tracking = answers.q2SalesRevenue.trackingMethod;
  const isManualTracking =
    tracking === 'paper_notebook' ||
    tracking === 'mobile_notes' ||
    answers.q5OperationsManagement.operationsSystem === 'manual_chat';
  const isSocialDm = answers.q1BusinessProfile.primaryChannel === 'social_dm';
  const disappearingCash =
    answers.q4OperatingExpenses.cashflowClarity === 'good_sales_disappearing_cash';
  const barrier = answers.q5OperationsManagement.growthBarrier;
  const secondaryBarriers = answers.q5OperationsManagement.secondaryGrowthBarriers ?? [];
  const hasCapitalConstraint =
    barrier === 'insufficient_working_capital' ||
    secondaryBarriers.includes('insufficient_working_capital');
  const hasMarketingConstraint =
    barrier === 'lack_of_marketing_knowledge' ||
    barrier === 'high_ad_costs' ||
    secondaryBarriers.includes('lack_of_marketing_knowledge') ||
    secondaryBarriers.includes('high_ad_costs');

  const connectedSignalsAr: string[] = [];

  if (
    beforeAfterSummary?.status === 'calculated' &&
    beforeAfterSummary.beforeNisab.apparentProfitBeforeUnrecordedSar !== null
  ) {
    const b = beforeAfterSummary.beforeNisab;
    connectedSignalsAr.push(
      `التسعير الظاهري: التكلفة المباشرة المعروفة ${b.totalKnownDirectCostSar} من سعر بيع ${b.sellingPriceSar} تترك ربحاً ظاهرياً ${b.apparentProfitBeforeUnrecordedSar} فقط قبل خصم ${b.unrecordedCostItemsAr.length} بنود غير مسجلة.`
    );
  }

  if (isSolo && (isManualTracking || isSocialDm)) {
    connectedSignalsAr.push(
      'العبء التشغيلي: إدارة المتجر منفرداً عبر المحادثات والدفاتر/الملاحظات تستهلك وقت المؤسس في الردود والتنسيق وتمنع متابعة المخزون لحظياً.'
    );
  }

  if (disappearingCash) {
    connectedSignalsAr.push(
      'السيولة المختفية: الشعور بقوة المبيعات مع اختفاء النقد آخر الشهر ينتج عن فجوة بين الربح الظاهري للقطعة والمصاريف غير المدمجة أو تجميد السيولة.'
    );
  }

  if (hasCapitalConstraint) {
    connectedSignalsAr.push(
      'قيد رأس المال العامل: ضعف السيولة لتوفير مخزون جاهز يفرض تقليص الأصناف الراكدة وتوجيه النقد فقط للمنتجات الأعلى دوراناً وهامشاً.'
    );
  }

  if (hasMarketingConstraint) {
    connectedSignalsAr.push(
      'القيود التسويقية: أي حملة إعلانية دون تسعير يستوعب تكلفة الاستحواذ ودون مسار طلب منظم ستضغط الهامش بدلاً من مضاعفة الأرباح.'
    );
  }

  // Determine the #1 Primary Bottleneck dynamically
  let primaryBottleneckTitleAr = topTwoProblems[0]?.titleAr || 'اختناق الربحية والتشغيل';
  let primaryBottleneckReasonAr =
    topTwoProblems[0]?.businessImpactAr ||
    'غياب توثيق التكاليف الكاملة يستهلك السيولة النقدية.';

  if (
    disappearingCash &&
    beforeAfterSummary?.status === 'calculated' &&
    isSolo &&
    isManualTracking
  ) {
    primaryBottleneckTitleAr =
      'الحلقة المفرغة بين الرد اليدوي والربح الظاهري غير المحصّن';
    primaryBottleneckReasonAr =
      `اعتمادك كشخص واحد على المحادثات والدفتر يخفي التكاليف غير المسجلة في هامش (${beforeAfterSummary.beforeNisab.apparentProfitBeforeUnrecordedSar})، ومع كل طلب جديد يتشتت وقتك وتختفي السيولة دون أن تتحول إلى فائض واضح لتجديد المخزون أو التسويق.`;
  } else if (barrier) {
    primaryBottleneckTitleAr = `الاختناق الأول: ${BARRIER_LABELS_AR[barrier]}`;
    primaryBottleneckReasonAr =
      topTwoProblems[0]?.businessImpactAr ??
      'هذا القيد يمنع تحويل المبيعات الحالية إلى نمو متكرر وربحية مستقرة.';
  }

  const summaryAr =
    `تُظهر قراءة نِصاب لحالة "${storeName}" ترابطاً مباشراً بين ${
      beforeAfterSummary?.status === 'calculated'
        ? `الربح الظاهري المحدود (${beforeAfterSummary.beforeNisab.apparentProfitBeforeUnrecordedSar} قبل الإعلان والهالك والرسوم)`
        : 'هيكل التسعير والتكاليف'
    }${isSolo ? ' وإدارة المشروع منفرداً' : ''}${
      disappearingCash ? ' وظاهرة تسرّب السيولة آخر الشهر' : ''
    }. الخطوة الأعلى أثراً هي فك الاختناق الأول قبل ضخ ميزانية إضافية في الإعلانات أو المخزون.`;

  const financialIntegrityNoteAr =
    financialSnapshot.missingData.length > 0
      ? `تم رصد ${financialSnapshot.missingData.length} بيانات شهرية ناقصة (${financialSnapshot.missingData
          .slice(0, 3)
          .map((m) => m.labelAr)
          .join('، ')}) ولم يفترض نِصاب أي أرقام مفقودة لإكمال التقرير.`
      : 'جميع البيانات المالية الأساسية متوفرة وموثقة في هذه القراءة.';

  return {
    headlineAr: 'قراءة نِصاب الذكية: تشخيص العلاقة بين التسعير والتشغيل والسيولة',
    summaryAr,
    primaryBottleneckTitleAr,
    primaryBottleneckReasonAr,
    connectedSignalsAr,
    financialIntegrityNoteAr,
  };
}

/**
 * Builds the strictly prioritized Top 3 Actionable Steps constrained to the owner's actual
 * team capacity and declared budget. Omits cost estimates (null) when no budget/cost basis exists.
 */
export function buildTopThreeActionableSteps(
  answers: NisabDiagnosticAnswers,
  params: {
    financialSnapshot: FinancialAnalysisSnapshot;
    beforeAfterSummary?: BeforeAfterCalculationResult;
  }
): TopActionableStep[] {
  const { financialSnapshot, beforeAfterSummary } = params;
  const isSolo = answers.q2SalesRevenue.teamSize === 'solo';
  const monthlyUsd = resolveEffectiveMonthlyUsdBudget(answers);
  const budget90Sar = answers.q6BudgetCapacity.available90DayBudgetSar;
  const hasKnownBudget = monthlyUsd !== null || budget90Sar !== null;
  const isZeroBudget =
    (monthlyUsd !== null && monthlyUsd === 0) ||
    (budget90Sar !== null && budget90Sar === 0 && monthlyUsd === null);

  const budgetConstraintNoteAr =
    monthlyUsd !== null
      ? monthlyUsd === 0
        ? 'متوافق مع ميزانية مجانية بالكامل (0 دولار/شهرياً)'
        : `ضمن سقف ميزانيتك المعلنة (${monthlyUsd} دولار/شهرياً)`
      : budget90Sar !== null
      ? `ضمن ميزانيتك المتاحة (${budget90Sar} ر.س / 90 يوماً)`
      : 'الميزانية غير محددة — خيارات مجانية أو بدون تقدير تكلفة';

  const capacitySuffix = isSolo
    ? ' (مصممة لتنفيذها بمفردك خلال أقل من ساعة يومياً دون فريق إضافي)'
    : '';

  const apparentProfit = beforeAfterSummary?.beforeNisab.apparentProfitBeforeUnrecordedSar;
  const apparentUnitText =
    apparentProfit !== null && apparentProfit !== undefined
      ? `الربح الظاهري الحالي (${apparentProfit}) قبل الإعلانات والهالك`
      : 'الربح الظاهري الحالي للقطعة';

  // Step 1: Pricing & Cost Ledger Separation (Always $0 / Free Sheet + Calculator)
  const step1Cost: string | null = hasKnownBudget
    ? '0 دولار / مجاني بالكامل (عبر حاسبة نِصاب ونموذج جدول مجاني)'
    : null;

  const step1: TopActionableStep = {
    rank: 1,
    priority: 'P1_عاجل',
    titleAr: 'إعادة ضبط التسعير وفصل تكلفة الوحدة عن السيولة المختلطة',
    problemAddressedAr: `ضبابية التسعير واختفاء السيولة رغم المبيعات (${apparentUnitText})`,
    whyItMattersAr:
      'كل طلب يُباع بسعر لا يغطي الإعلان والهالك ورسوم التحصيل يستنزف رأس المال العامل بدلاً من بناء أرباح قابلة للتوسع.',
    ownerActionAr:
      `ادخل بيانات أعلى 3 منتجات مبيعاً في حاسبة "بعد نِصاب" لتحديد السعر المستهدف، وابدأ اليوم سجل تدفقات بسيط في Google Sheets لفصل الإيراد عن البضاعة والتغليف والتوصيل والإعلان${capacitySuffix}.`,
    expectedOutcomeAr:
      'كشف الأرباح الحقيقية لكل طلب خلال 48 ساعة وإيقاف أي منتج يستهلك السيولة دون عائد صافي.',
    estimatedCostAr: step1Cost,
    budgetConstraintNoteAr,
  };

  // Step 2: Order Intake Automation / Streamlining within exact budget & solo load
  const needsStorefront =
    answers.q1BusinessProfile.primaryChannel === 'social_dm' ||
    answers.q2SalesRevenue.trackingMethod === 'paper_notebook' ||
    answers.q2SalesRevenue.trackingMethod === 'mobile_notes' ||
    answers.q5OperationsManagement.operationsSystem === 'manual_chat';

  const step2Cost: string | null = !hasKnownBudget
    ? null
    : isZeroBudget
    ? '0 دولار (نموذج طلب منظم مجاني + قوالب ردود جاهزة)'
    : monthlyUsd !== null && monthlyUsd <= 30
    ? `ضمن سقف ${monthlyUsd} دولار/شهرياً (باقة متجر اقتصادية أو رابط طلب موحد)`
    : 'باقة أساسية ضمن الميزانية المعلنة';

  const step2: TopActionableStep = needsStorefront
    ? {
        rank: 2,
        priority: 'P1_عاجل',
        titleAr: 'نقل استقبال الطلبات من الدفتر والمحادثات إلى مسار طلب موحد',
        problemAddressedAr: isSolo
          ? 'استنزاف وقت المؤسس في الرد اليدوي وأخطاء تسجيل الطلبات والمخزون'
          : 'تشتت استقبال الطلبات في الرسائل والدفاتر اليدوية',
        whyItMattersAr:
          'تجهيز الطلب الواحد عبر 10 رسائل متفرقة يمنعك من التسويق أو تطوير المنتجات ويرفع نسبة الأخطاء والطلبات الضائعة.',
        ownerActionAr:
          isZeroBudget
            ? `أنشئ رابط طلب موحد مجاني مع قوالب ردود جاهزة على واتساب وإنستغرام تحتوي السعر والمقاس وطريقة الدفع والتوصيل لتأكيد الطلب برسالة واحدة${capacitySuffix}.`
            : `فعّل متجراً بسيطاً بباقة اقتصادية ضمن ميزانيتك (سلة/زد الأساسية) واربطه مباشرة في البايو ورسائل الترحيب ليتسلم العميل الطلب ويدفع دون تدخل يدوي في كل خطوة${capacitySuffix}.`,
        expectedOutcomeAr:
          'توفير 50%–70% من وقت الرد اليدوي يومياً وتسجيل تلقائي للطلبات والمخزون.',
        estimatedCostAr: step2Cost,
        budgetConstraintNoteAr,
      }
    : {
        rank: 2,
        priority: 'P2_مهم',
        titleAr: 'تفعيل المطابقة الأسبوعية للمخزون والطلبات المرتجعة',
        problemAddressedAr: 'تجميد النقد في أصناف بطيئة أو تسرّب تكاليف الشحن والمرتجعات',
        whyItMattersAr:
          'تحرير السيولة المجمدة في المخزون البطيء يعالج نقص رأس المال العامل أسرع من الاقتراض أو ضخ نقد جديد.',
        ownerActionAr:
          `افرز المخزون أسبوعياً إلى (سريع الدوران / بطيء الحركة) وركّز إعادة الشراء فقط على الأصناف سريعة الدوران ذات الهامش الصافي الموجب${capacitySuffix}.`,
        expectedOutcomeAr:
          'تحسين دوران رأس المال العامل وتقليص المصاريف غير المنتجة.',
        estimatedCostAr: hasKnownBudget ? '0 دولار / بدون تكلفة إضافية' : null,
        budgetConstraintNoteAr,
      };

  // Step 3: Focused Marketing & Cashflow Guardrail (respects working capital & ROI gap)
  const needsMissingPnl = financialSnapshot.missingData.length >= 3;
  const step3Cost: string | null = !hasKnownBudget
    ? null
    : '0 دولار للأداة (تطبيق عملي قبل أي إنفاق إعلاني جديد)';

  const step3: TopActionableStep = {
    rank: 3,
    priority: 'P2_مهم',
    titleAr: needsMissingPnl
      ? 'تثبيت أرقام الشهر القادم ووضع سقف لتكلفة الاستحواذ قبل التسويق المدفوع'
      : 'إطلاق عرض باقات (Bundles) لرفع قيمة السلة مع تتبع عائد كل حملة',
    problemAddressedAr:
      answers.q5OperationsManagement.growthBarrier
        ? BARRIER_LABELS_AR[answers.q5OperationsManagement.growthBarrier]
        : 'ضعف فعالية التسويق ومحدودية رأس المال العامل',
    whyItMattersAr:
      'رفع متوسط قيمة الطلب وتحديد الحد الأقصى لتكلفة الإعلان يحمي السيولة من الضياع في حملات غير مربحة.',
    ownerActionAr:
      `بعد تطبيق السعر المحدّث على أفضل منتجين، جهّز باقة من قطعتين أو عرض تغليف مميز لرفع متوسط السلة، وحدد سقفاً لا يتجاوز 35%–45% من هامش الربح كتكلفة تسويق للطلب مع تسجيل مبيعات كل منشور أو إعلان أسبوعياً${capacitySuffix}.`,
    expectedOutcomeAr:
      'زيادة صافي الربح لكل عميل وتحويل السيولة الفائضة تدريجياً إلى مخزون جاهز.',
    estimatedCostAr: step3Cost,
    budgetConstraintNoteAr,
  };

  return [step1, step2, step3];
}
