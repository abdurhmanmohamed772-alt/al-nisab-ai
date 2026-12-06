/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  FinancialAnalysisSnapshot,
  IdentifiedProblem,
  MaturityScoreResult,
  NisabDiagnosticAnswers,
  RecommendationItem,
} from './types';

/**
 * Converts diagnostic answers, missing data, maturity score, and top-2 problems
 * into concrete, budget-aware Arabic recommendations.
 */
export function generateActionableRecommendations(
  answers: NisabDiagnosticAnswers,
  snapshot: FinancialAnalysisSnapshot,
  maturity: MaturityScoreResult,
  topTwoProblems: IdentifiedProblem[]
): RecommendationItem[] {
  const recommendations: RecommendationItem[] = [];
  const availableBudget = answers.q6BudgetCapacity.available90DayBudgetSar;
  const zeroOrLowBudget = availableBudget !== null && availableBudget <= 1000;

  // Rule 1: If critical financial data is missing, ALWAYS prioritize data collection first.
  if (snapshot.missingData.length > 0) {
    const missingNames = snapshot.missingData.slice(0, 4).map((m) => m.labelAr);
    recommendations.push({
      id: 'rec_collect_missing_financials',
      priority: 'P1_عاجل',
      targetArea: 'استكمال البيانات المالية الناقصة',
      titleAr: 'حصر الأرقام المالية الناقصة قبل اتخاذ أي قرار تسعيري أو إعلاني',
      rationaleAr: `نسبة اكتمال البيانات الحالية ${snapshot.dataCompletenessPercent}%، ولا يصح بناء قرارات مالية أو إعلانية على تقديرات غير موثقة.`,
      actionStepsAr: [
        `اجمع القيم الفعلية لآخر 30 يوماً لكل من: ${missingNames.join('، ')}.`,
        'افصل فواتير شراء المنتجات وتكاليف التغليف والشحن عن المصاريف الثابتة والرواتب.',
        'أعد تشغيل تشخيص نِصاب بعد إدخال الأرقام الحقيقية للحصول على صافي ربح دقيق.',
      ],
      expectedOutcomeAr: 'إزالة الضبابية المالية ومنع تسعير المنتجات بالخسارة.',
      timeframeDays: 7,
    });
  }

  // Rule 2: Map each of the top 2 problems into concrete action plans
  for (const problem of topTwoProblems) {
    if (
      problem.id === 'pricing_and_margin_erosion' &&
      !recommendations.some((r) => r.id === 'rec_fix_unit_economics')
    ) {
      recommendations.push({
        id: 'rec_fix_unit_economics',
        priority: 'P1_عاجل',
        targetArea: 'تصحيح التسعير وهيكلة التكاليف',
        titleAr: 'إعادة تسعير المنتجات وفق التكلفة الشاملة للوحدة',
        rationaleAr: problem.evidenceAr.join(' '),
        actionStepsAr: [
          'احسب تكلفة كل منتج شاملة: (سعر الشراء/التصنيع + التغليف + رسوم بوابة الدفع + متوسط الشحن المحمّل على المتجر).',
          'طبّق معادلة التسعير الدنيا: السعر = التكلفة الشاملة ÷ (1 - الهامش المستهدف)، مع استهداف هامش إجمالي لا يقل عن 30%–35%.',
          'أوقف الخصومات العشوائية على المنتجات ذات الهامش الأقل من 20% واستبدلها بباقات منتجات (Bundles) لرفع قيمة السلة.',
        ],
        expectedOutcomeAr: 'حماية هامش الربح الإجمالي ومنع الخسارة الصامتة مع كل طلب.',
        timeframeDays: 10,
      });
    }

    if (
      problem.id === 'opex_and_marketing_bleed' &&
      !recommendations.some((r) => r.id === 'rec_control_opex_roas')
    ) {
      recommendations.push({
        id: 'rec_control_opex_roas',
        priority: 'P1_عاجل',
        targetArea: 'ضبط المصاريف وعائد الإعلانات',
        titleAr: 'وضع سقف لتكلفة الاستحواذ وربط الإعلانات بالهامش الفعلي',
        rationaleAr: problem.evidenceAr.join(' '),
        actionStepsAr: [
          'أوقف أي حملة إعلانية لا يمكن قياس مبيعاتها المباشرة خلال 48 ساعة، وفعّل تتبع التحويلات.',
          'حدد الحد الأقصى المسموح لتكلفة استحواذ الطلب الواحد بحيث لا يتجاوز 40%–50% من هامش الربح الإجمالي للطلب.',
          'راجع الاشتراكات والتطبيقات الشهرية غير الضرورية لخفض المصاريف الثابتة فوراً.',
        ],
        expectedOutcomeAr: 'تحويل الإنفاق الإعلاني والتشغيلي من استنزاف للسيولة إلى استثمار قابل للقياس.',
        timeframeDays: 14,
      });
    }

    if (
      problem.id === 'manual_operations_bottleneck' &&
      !recommendations.some((r) => r.id === 'rec_digitize_operations')
    ) {
      recommendations.push({
        id: 'rec_digitize_operations',
        priority: zeroOrLowBudget ? 'P1_عاجل' : 'P2_مهم',
        targetArea: 'التحول الرقمي وأتمتة الطلبات',
        titleAr: 'الانتقال من الإدارة اليدوية إلى مسار طلبات وشحن مؤتمت',
        rationaleAr: problem.evidenceAr.join(' '),
        actionStepsAr: [
          zeroOrLowBudget
            ? 'فعّل صفحة طلب موحدة أو باقة متجر إلكتروني منخفضة التكلفة بدلاً من استقبال الطلبات في المحادثات.'
            : 'انقل كامل دورة الطلب والمخزون إلى منصة متجر إلكتروني متكاملة مرتبطة بالمخزون.',
          'اربط المتجر ببوابة دفع إلكتروني وشركة شحن لإصدار البوليصات تلقائياً وتقليل الدفع عند الاستلام غير المؤكد.',
          'أنشئ قاعدة تحديث آلي للمخزون لتفادي بيع منتجات غير متوفرة.',
        ],
        expectedOutcomeAr: 'توفير ساعات العمل اليدوي اليومية وتقليل أخطاء الشحن والمخزون.',
        timeframeDays: 21,
      });
    }

    if (
      problem.id === 'missing_accounting_discipline' &&
      !recommendations.some((r) => r.id === 'rec_accounting_setup')
    ) {
      recommendations.push({
        id: 'rec_accounting_setup',
        priority: 'P2_مهم',
        targetArea: 'الرقابة المحاسبية',
        titleAr: 'فصل الحساب البنكي للمتجر وتأسيس دفتر تدفقات أسبوعي',
        rationaleAr: problem.evidenceAr.join(' '),
        actionStepsAr: [
          'افصل الحساب البنكي الخاص بالمتجر عن المصاريف الشخصية تماماً.',
          zeroOrLowBudget
            ? 'اعتمد جدول تتبع مالي أسبوعي موحد (الإيراد، COGS، الإعلانات، المصاريف الثابتة، الصافي).'
            : 'اشترك في نظام محاسبي سحابي مرتبط بمنصة المتجر لتسجيل الفواتير والمصروفات آلياً.',
          'حدد موعداً أسبوعياً ثابتاً لمطابقة التحصيلات من شركات الشحن وبوابات الدفع.',
        ],
        expectedOutcomeAr: 'وضوح لحظي للسيولة الفعلية ومنع تآكل رأس المال العامل.',
        timeframeDays: 14,
      });
    }

    if (
      problem.id === 'tight_cash_runway' &&
      !recommendations.some((r) => r.id === 'rec_protect_cashflow')
    ) {
      recommendations.push({
        id: 'rec_protect_cashflow',
        priority: 'P1_عاجل',
        targetArea: 'حماية السيولة النقدية',
        titleAr: 'تأمين السيولة قصيرة الأجل وتجميد أي توسع عالي المخاطرة',
        rationaleAr: problem.evidenceAr.join(' '),
        actionStepsAr: [
          'جمّد شراء المخزون بطيء الحركة وحوّل الأصناف الراكدة إلى سيولة عبر عروض تصفية محسوبة.',
          'ركّز الإنفاق التسويقي حصراً على المنتجات الأعلى هامشاً والأسرع دوراناً.',
          'تجنب الالتزام بمصاريف ثابتة جديدة قبل رفع تغطية الأمان النقدي إلى 3 أشهر على الأقل.',
        ],
        expectedOutcomeAr: 'تخفيف ضغط السيولة وحماية استمرارية المتجر.',
        timeframeDays: 15,
      });
    }
  }

  // Rule 3: Align one strategic recommendation with the founder's declared primaryGoal
  if (
    answers.q6BudgetCapacity.primaryGoal === 'grow_sales' &&
    maturity.totalScore >= 55 &&
    !recommendations.some((r) => r.id === 'rec_goal_growth')
  ) {
    recommendations.push({
      id: 'rec_goal_growth',
      priority: 'P3_تحسيني',
      targetArea: 'تحقيق هدف النمو في المبيعات',
      titleAr: 'رفع معدل الشراء المتكرر ومتوسط قيمة السلة قبل ضخ ميزانية إضافية',
      rationaleAr: 'توسيع المبيعات من العملاء الحاليين ورفع قيمة السلة أقل تكلفة من جلب عملاء جدد.',
      actionStepsAr: [
        'فعّل شحناً مجانياً مشروطاً بحد أدنى لقيمة السلة أعلى بـ 20% من متوسط طلبك الحالي.',
        'أطلق حملة إعادة استهداف عبر البريد أو الواتساب الرسمي للعملاء السابقين بعرض مكمّل.',
      ],
      expectedOutcomeAr: 'زيادة الإيرادات الشهرية مع الحفاظ على ربحية الاستحواذ.',
      timeframeDays: 30,
    });
  } else if (
    !recommendations.some((r) => r.id === 'rec_monthly_review_cadence') &&
    recommendations.length < 4
  ) {
    recommendations.push({
      id: 'rec_monthly_review_cadence',
      priority: 'P3_تحسيني',
      targetArea: 'الاستمرارية والتطوير',
      titleAr: 'اعتماد مراجعة شهرية لمؤشرات التسعير والربحية خلال الـ 90 يوماً القادمة',
      rationaleAr: `تصنيف المتجر الحالي هو "${maturity.tierLabelAr}" (${maturity.totalScore}/100)، والمراجعة الدورية تضمن ترسيخ التحسن.`,
      actionStepsAr: [
        'راقب تغيّر تكلفة الشحن والموردين شهرياً وحدّث أسعار المنتجات فور أي ارتفاع.',
        'أعد تقييم نِصاب كل 30 يوماً لقياس ارتفاع درجة النضج المالي والرقمي.',
      ],
      expectedOutcomeAr: 'نمو تدريجي ومستدام في درجة النضج المالي والرقمي.',
      timeframeDays: 30,
    });
  }

  // Sort by priority order: P1 -> P2 -> P3
  const priorityOrder: Record<RecommendationItem['priority'], number> = {
    P1_عاجل: 1,
    P2_مهم: 2,
    P3_تحسيني: 3,
  };

  return recommendations.sort(
    (a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]
  );
}

/**
 * Deterministically recommends 2 to 3 digital tools strictly suited to the store's
 * declared 90-day budget (or prioritizes zero-cost tools when budget is missing/low)
 * and actual operational/financial gaps.
 */
export function recommendDigitalTools(
  answers: NisabDiagnosticAnswers,
  snapshot: FinancialAnalysisSnapshot,
  topTwoProblems: IdentifiedProblem[]
): import('./types').DigitalToolRecommendation[] {
  const budget = answers.q6BudgetCapacity.available90DayBudgetSar;
  const monthlyUsd = answers.q6BudgetCapacity.monthlyToolsBudgetUsd;
  const usdTier = answers.q6BudgetCapacity.monthlyToolsBudgetTier;
  const effectiveMonthlyUsd =
    typeof monthlyUsd === 'number'
      ? monthlyUsd
      : usdTier === 'free_only'
      ? 0
      : usdTier === 'under_30_usd'
      ? 29
      : usdTier === 'between_30_100_usd'
      ? 60
      : usdTier === 'over_100_usd'
      ? 120
      : null;

  const isUnknownBudget = budget === null && effectiveMonthlyUsd === null;
  const isZeroOrLowBudget =
    isUnknownBudget ||
    (budget !== null && budget <= 1500) ||
    (effectiveMonthlyUsd !== null && effectiveMonthlyUsd <= 35);
  const isMediumBudget =
    !isZeroOrLowBudget &&
    ((budget !== null && budget > 1500 && budget <= 6000) ||
      (effectiveMonthlyUsd !== null && effectiveMonthlyUsd > 35 && effectiveMonthlyUsd <= 100));

  const budgetLabel = isUnknownBudget
    ? 'حل مجاني / منخفض التكلفة (الميزانية غير محددة)'
    : effectiveMonthlyUsd !== null && budget === null
    ? effectiveMonthlyUsd === 0
      ? 'حل مجاني بالكامل (ميزانية 0 دولار/شهر)'
      : effectiveMonthlyUsd <= 35
      ? `مناسب لميزانية أدوات محدودة (${effectiveMonthlyUsd} دولار/شهرياً)`
      : effectiveMonthlyUsd <= 100
      ? `مناسب لميزانية أدوات متوسطة (${effectiveMonthlyUsd} دولار/شهرياً)`
      : `مناسب لميزانية نمو (${effectiveMonthlyUsd} دولار/شهرياً)`
    : budget! <= 1500
    ? `مناسب لميزانية محدودة (${budget} ر.س / 90 يوماً)`
    : budget! <= 6000
    ? `مناسب لميزانية متوسطة (${budget} ر.س / 90 يوماً)`
    : `مناسب لميزانية نمو (${budget} ر.س / 90 يوماً)`;

  const tools: import('./types').DigitalToolRecommendation[] = [];

  const needsStorefront =
    answers.q5OperationsManagement.operationsSystem === 'manual_chat' ||
    answers.q5OperationsManagement.operationsSystem === 'spreadsheets' ||
    answers.q1BusinessProfile.primaryChannel === 'social_dm';

  const needsAccounting =
    answers.q5OperationsManagement.accountingLevel === 'none' ||
    answers.q5OperationsManagement.accountingLevel === 'basic_notes' ||
    snapshot.missingData.length > 0;

  const needsShippingAutomation =
    answers.q5OperationsManagement.paymentAndShippingAutomation !== 'automated';

  const needsMarketingTracking =
    answers.q4OperatingExpenses.tracksMarketingRoi !== 'yes' ||
    topTwoProblems.some((p) => p.id === 'opex_and_marketing_bleed');

  // 1. Storefront & Order Management
  if (needsStorefront) {
    tools.push(
      isZeroOrLowBudget
        ? {
            id: 'tool_salla_zid_starter',
            nameAr: 'منصة متجر إلكتروني بالباقة الأساسية (سلة / زد)',
            categoryAr: 'إدارة الطلبات والمخزون',
            budgetFitAr: budgetLabel,
            estimatedCostAr: 'مجاني إلى منخفض جداً (باقة البداية)',
            whyRecommendedAr:
              'ينقل متجرك من الطلبات اليدوية في المحادثات أو الجداول إلى صفحة دفع موحدة ومخزون متزامن.',
            expectedImpactAr: 'تقليل أخطاء الطلبات وتوفير وقت التجهيز اليومي.',
          }
        : {
            id: 'tool_salla_pro_shopify',
            nameAr: 'منصة متجر متكاملة (سلة برو / زد / Shopify)',
            categoryAr: 'منصة التجارة الإلكترونية',
            budgetFitAr: budgetLabel,
            estimatedCostAr: 'اشتراك شهري متوسط ضمن ميزانيتك',
            whyRecommendedAr:
              'يدعم الربط البرمجي مع شركات الشحن والمحاسبة وبوابات الدفع وإطلاق عروض الباقات (Bundles).',
            expectedImpactAr: 'رفع معدل التحويل وتقليل الهدر اليدوي في إدارة المخزون.',
          }
    );
  }

  // 2. Accounting & Financial Visibility
  if (needsAccounting) {
    tools.push(
      isZeroOrLowBudget
        ? {
            id: 'tool_sheets_ledger',
            nameAr: 'نموذج Google Sheets للتسعير والتدفقات النقدية',
            categoryAr: 'الضبط المحاسبي والمالي',
            budgetFitAr: budgetLabel,
            estimatedCostAr: 'مجاني بالكامل (0 ر.س)',
            whyRecommendedAr:
              'يسد فجوة تتبع تكلفة الوحدة والمصاريف الشهرية فوراً دون تحميل المتجر أي اشتراكات إضافية.',
            expectedImpactAr: 'رؤية أسبوعية دقيقة لصافي المساهمة ومنع اختلاط السيولة.',
          }
        : isMediumBudget
        ? {
            id: 'tool_qoyod_daftra',
            nameAr: 'نظام محاسبي سحابي مبسط (قيود / دفترة / وافق)',
            categoryAr: 'المحاسبة والفوترة الآلية',
            budgetFitAr: budgetLabel,
            estimatedCostAr: 'اشتراك شهري اقتصادي للباقة الأساسية',
            whyRecommendedAr:
              'يربط فواتير المبيعات وتكلفة البضاعة والمصاريف التشغيلية آلياً بدلاً من الملاحظات المتفرقة.',
            expectedImpactAr: 'إصدار قائمة دخل فعلية شهرياً وكشف أي تآكل في الهامش فوراً.',
          }
        : {
            id: 'tool_erp_accounting',
            nameAr: 'نظام محاسبة ومخزون متكامل (قيود متقدم / Zoho Books)',
            categoryAr: 'المحاسبة وتخطيط الموارد',
            budgetFitAr: budgetLabel,
            estimatedCostAr: 'باقة أعمال متكاملة',
            whyRecommendedAr:
              'يربط المستودعات وتكلفة كل SKU والتدفقات النقدية وتقارير الربحية الصافية آلياً.',
            expectedImpactAr: 'قرارات توسع وشراء مخزون مبنية على بيانات محاسبية لحظية.',
          }
    );
  }

  // 3. Shipping & Payment Automation
  if (needsShippingAutomation && tools.length < 3) {
    tools.push({
      id: 'tool_oto_shipping',
      nameAr: isZeroOrLowBudget
        ? 'الربط المباشر لبوابات الدفع والشحن (مدى/ميسر + بوليصات مرنة)'
        : 'منصة أتمتة الشحن والمرتجعات (OTO / طرود)',
      categoryAr: 'أتمتة الشحن والدفع',
      budgetFitAr: budgetLabel,
      estimatedCostAr: isZeroOrLowBudget
        ? 'بدون اشتراك ثابت (عمولة لكل شحنة/عملية)'
        : 'تسعير مرن حسب عدد الشحنات',
      whyRecommendedAr:
        'يخفض تكلفة الشحن للطلب عبر مقارنة الناقلين ويُصدر البوليصات آلياً مع تتبع المرتجعات.',
      expectedImpactAr: 'تقليص تكلفة الشحن والمرتجعات ورفع نسبة الدفع الإلكتروني المسبق.',
    });
  }

  // 4. Marketing & Conversion Tracking
  if ((needsMarketingTracking || tools.length < 2) && tools.length < 3) {
    tools.push({
      id: 'tool_ga4_pixel',
      nameAr: isZeroOrLowBudget || isMediumBudget
        ? 'Google Analytics 4 + بكسل تتبع التحويلات (Meta / TikTok)'
        : 'منصة تتبع الربحية والإسناد الإعلاني + WhatsApp CRM',
      categoryAr: 'قياس عائد الإعلانات (ROAS)',
      budgetFitAr: budgetLabel,
      estimatedCostAr: isZeroOrLowBudget || isMediumBudget
        ? 'مجاني (0 ر.س اشتراك)'
        : 'ضمن ميزانية النمو والتسويق',
      whyRecommendedAr:
        'يتيح قياس تكلفة الاستحواذ الفعلية لكل طلب (CPA) وربط الحملات الإعلانية بالمبيعات الحقيقية.',
      expectedImpactAr: 'إيقاف الإعلانات الخاسرة وتوجيه الميزانية للحملات الأعلى ربحية.',
    });
  }

  // Safeguard: guarantee at least 2 and at most 3 tools
  if (tools.length < 2) {
    tools.push({
      id: 'tool_clarity_analytics',
      nameAr: 'Microsoft Clarity + تحليلات السلة المدمجة',
      categoryAr: 'تحسين معدل التحويل ومتوسط السلة',
      budgetFitAr: budgetLabel,
      estimatedCostAr: 'مجاني بالكامل (0 ر.س)',
      whyRecommendedAr:
        'يكشف أسباب خروج العملاء قبل إتمام الدفع ويساعد في رفع متوسط قيمة الطلب (AOV).',
      expectedImpactAr: 'زيادة المبيعات من نفس عدد الزوار دون رفع ميزانية الإعلانات.',
    });
  }

  return tools.slice(0, 3);
}
