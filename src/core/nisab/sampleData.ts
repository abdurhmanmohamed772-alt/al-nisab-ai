/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { NisabAnalysisResult, NisabDiagnosticAnswers } from './types';

/**
 * Official Abaya Case Study Preset triggered via "تحميل حالة براند العبايات التجريبية".
 * Strictly preserves real diagnostic values (40 / 2.5 / 5 -> 47.5 vs 60 selling price, solo, notebook,
 * Instagram/WhatsApp, disappearing cashflow, $30/mo budget) WITHOUT fabricating monthly revenue/COGS/OPEX.
 */
export const ABAYA_CASE_STUDY_ANSWERS: NisabDiagnosticAnswers = {
  q1BusinessProfile: {
    storeName: 'براند عبايات (حالة دراسية تجريبية)',
    sector: 'fashion_apparel',
    salesChannels: ['social_dm'],
    primaryChannel: 'social_dm',
    averageOrderValueSar: 60,
    averageSellingPriceSar: 60,
    businessModelNoteAr: 'بيع عبايات عبر إنستغرام وواتساب مع تنسيق الطلبات يدوياً.',
  },
  q2SalesRevenue: {
    monthlyRevenueSar: null,
    monthlyOrdersCount: null,
    revenueStability: 'unknown',
    teamSize: 'solo',
    trackingMethod: 'paper_notebook',
    notes: 'المؤسس يعمل منفرداً ويسجل الطلبات والمخزون في دفتر ورقي وملاحظات الجوال.',
  },
  q3CogsPricing: {
    monthlyCogsSar: null,
    estimatedCogsPercent: null,
    includesPackagingAndShippingInCost: 'partial',
    pricingMethod: 'cost_plus_margin',
    unitExample: {
      productNameAr: 'عباية (مثال تشخيصي)',
      productCostSar: 40,
      packagingCostSar: 2.5,
      deliveryCostSar: 5,
      sellingPriceSar: 60,
    },
    costInclusionScope: 'includes_delivery',
    notes: 'التكاليف المباشرة المعروفة 47.5 (40 منتج + 2.5 تغليف + 5 توصيل) دون إدراج الإعلان والهالك.',
  },
  q4OperatingExpenses: {
    monthlyFixedOpexSar: null,
    monthlyMarketingSpendSar: null,
    tracksMarketingRoi: 'no',
    cashflowClarity: 'good_sales_disappearing_cash',
    notes: 'المبيعات تبدو ممتازة لكن السيولة والأرباح تختفي آخر الشهر دون معرفة السبب الدقيق.',
  },
  q5OperationsManagement: {
    operationsSystem: 'manual_chat',
    accountingLevel: 'basic_notes',
    paymentAndShippingAutomation: 'manual',
    growthBarrier: 'no_time_manual_replies',
    secondaryGrowthBarriers: ['lack_of_marketing_knowledge', 'insufficient_working_capital'],
    notes: 'ضغط الرد اليدوي على العملاء، ضعف التسويق والوعي بالعلامة، ومحدودية رأس المال لتوفير مخزون جاهز.',
  },
  q6BudgetCapacity: {
    available90DayBudgetSar: null,
    cashRunwayMonths: null,
    primaryGoal: 'fix_pricing_and_costs',
    monthlyToolsBudgetTier: 'under_30_usd',
    monthlyToolsBudgetUsd: 30,
    notes: 'ميزانية أدوات رقمية بحد أقصى 30 دولاراً شهرياً.',
  },
};

/**
 * Explicit sample dataset used when previewing full monthly P&L demo metrics.
 * Always clearly labeled as a hypothetical demo store and never presented as user data.
 */
export const SAMPLE_DEMO_ANSWERS: NisabDiagnosticAnswers = {
  q1BusinessProfile: {
    storeName: 'متجر رواد للعناية والهدايا (نموذج تجريبي)',
    sector: 'beauty_care',
    primaryChannel: 'standalone_store',
    averageSellingPriceSar: 145,
  },
  q2SalesRevenue: {
    monthlyRevenueSar: 43500,
    monthlyOrdersCount: 300,
    revenueStability: 'seasonal',
    teamSize: 'two_to_three',
    trackingMethod: 'excel_sheets',
  },
  q3CogsPricing: {
    monthlyCogsSar: 28200,
    estimatedCogsPercent: null,
    includesPackagingAndShippingInCost: 'partial',
    pricingMethod: 'competitor_matching',
    costInclusionScope: 'goods_and_packaging_only',
  },
  q4OperatingExpenses: {
    monthlyFixedOpexSar: 7500,
    monthlyMarketingSpendSar: 9200,
    tracksMarketingRoi: 'partial',
    cashflowClarity: 'rough_estimate',
  },
  q5OperationsManagement: {
    operationsSystem: 'spreadsheets',
    accountingLevel: 'basic_notes',
    paymentAndShippingAutomation: 'semi_automated',
    growthBarrier: 'high_ad_costs',
  },
  q6BudgetCapacity: {
    available90DayBudgetSar: 4500,
    cashRunwayMonths: 1.5,
    primaryGoal: 'increase_net_profit',
    monthlyToolsBudgetTier: 'between_30_100_usd',
    monthlyToolsBudgetUsd: 80,
  },
};

export interface SevenDayPlanStep {
  day: number;
  dayLabelAr: string;
  focusAreaAr: string;
  taskTitleAr: string;
  actionDetailAr: string;
  reasonAr: string;
  expectedResultAr: string;
  deliverableAr: string;
}

/**
 * Deterministically maps diagnostic results (missing data, top-2 problems, operations, accounting, budget)
 * into a 7-day execution roadmap where EVERY day includes: Task, Reason, and Expected Result.
 */
export function buildSevenDayActionPlan(
  answers: NisabDiagnosticAnswers,
  analysis: NisabAnalysisResult
): SevenDayPlanStep[] {
  const hasMissing = analysis.financialSnapshot.missingData.length > 0;
  const top1 = analysis.topTwoProblems[0];
  const top2 = analysis.topTwoProblems[1];
  const isManualOps =
    answers.q5OperationsManagement.operationsSystem === 'manual_chat' ||
    answers.q5OperationsManagement.operationsSystem === 'spreadsheets';
  const weakAccounting =
    answers.q5OperationsManagement.accountingLevel === 'none' ||
    answers.q5OperationsManagement.accountingLevel === 'basic_notes';
  const excludesHiddenCosts =
    answers.q3CogsPricing.includesPackagingAndShippingInCost !== 'yes';

  const missingLabels = analysis.financialSnapshot.missingData
    .slice(0, 3)
    .map((m) => m.labelAr)
    .join('، ');

  const opNetFact = analysis.financialSnapshot.calculatedFacts.find(
    (f) => f.key === 'operating_net_profit'
  );
  const isLosingMoney = opNetFact !== undefined && opNetFact.value <= 0;

  return [
    {
      day: 1,
      dayLabelAr: 'اليوم 1',
      focusAreaAr: hasMissing ? 'جرد الأرقام الناقصة' : 'تثبيت خط الأساس المالي',
      taskTitleAr: hasMissing
        ? 'استكمال البيانات المالية غير المتوفرة لآخر 30 يوماً'
        : 'مراجعة فواتير الشراء والمصاريف الفعلية للشهر الماضي',
      actionDetailAr: hasMissing
        ? `اجمع القيم الحقيقية لكل من: ${missingLabels} من كشوف بوابة الدفع وفواتير الموردين.`
        : 'طابق إجمالي التحصيلات في بوابة الدفع مع إجمالي المبيعات المسجلة واستبعد المرتجعات.',
      reasonAr: hasMissing
        ? `نسبة اكتمال بيانات متجرك الحالية ${analysis.financialSnapshot.dataCompletenessPercent}%، وأي تسعير دون هذه الأرقام يعتمد على التخمين.`
        : 'التأكد من تطابق المبيعات الدفترية مع التحصيل البنكي الفعلي يمنع تضخم الأرباح الوهمية.',
      expectedResultAr: 'قاعدة بيانات مالية موثقة 100% جاهزة لحساب صافي المساهمة ونقطة التعادل.',
      deliverableAr: 'ملف أرقام شهرية موثق وخالٍ من التقديرات العشوائية.',
    },
    {
      day: 2,
      dayLabelAr: 'اليوم 2',
      focusAreaAr: 'تحليل تكلفة الوحدة',
      taskTitleAr: 'حساب التكلفة الشاملة لأعلى 5 منتجات مبيعاً',
      actionDetailAr:
        'اجمع لكل منتج: تكلفة الشراء + التغليف + رسوم بوابة الدفع + نصيب المتجر من الشحن والمرتجعات.',
      reasonAr: excludesHiddenCosts
        ? 'أوضحت إجابتك أن التغليف أو الشحن غير مدمج بالكامل في التكلفة، ما يخفي نزيفاً مع كل طلب.'
        : 'المنتجات الخمسة الأعلى مبيعاً تشكل عادةً الجزء الأكبر من إيرادات المتجر وحركة السيولة.',
      expectedResultAr: 'كشف أي منتج يباع بهامش سالب أو أقل من 20% وتحديد تكلفته الحقيقية بالريال.',
      deliverableAr: 'جدول تكلفة الوحدة الصافية لأهم 5 منتجات.',
    },
    {
      day: 3,
      dayLabelAr: 'اليوم 3',
      focusAreaAr: top1 ? top1.titleAr : 'تصحيح التسعير',
      taskTitleAr: 'معالجة أسعار المنتجات ذات الهامش المتآكل',
      actionDetailAr:
        'ارفع أسعار المنتجات التي يقل هامش مساهمتها عن 25% باستخدام السعر المستهدف، أو ادمجها في باقات (Bundles).',
      reasonAr:
        top1 && top1.impactArea === 'pricing'
          ? `هذه هي المشكلة الأعلى خطورة في متجرك (${top1.severityScore}/100)، وتؤدي لتآكل رأس المال مع زيادة الطلبات.`
          : 'حماية هامش المساهمة لكل طلب هو الشرط الأساسي لتغطية المصاريف الثابتة والوصول لنقطة التعادل.',
      expectedResultAr: 'رفع صافي المساهمة للطلب الواحد بنسبة 8%–15% دون زيادة الإنفاق الإعلاني.',
      deliverableAr: 'قائمة أسعار محدثة تضمن هامش مساهمة موجباً وآمناً.',
    },
    {
      day: 4,
      dayLabelAr: 'اليوم 4',
      focusAreaAr: 'كفاءة الإعلانات والمصاريف',
      taskTitleAr: 'تدقيق الحملات الإعلانية والاشتراكات الثابتة',
      actionDetailAr:
        answers.q4OperatingExpenses.tracksMarketingRoi === 'no'
          ? 'اربط بكسل التتبع وتحويلات المبيعات في المتجر وأوقف أي إعلان لا يحقق عائداً مقاساً.'
          : 'أوقف الحملات التي تتجاوز فيها تكلفة الإعلان للطلب 50% من هامش الربح الإجمالي، وألغِ الاشتراكات غير المستخدمة.',
      reasonAr: isLosingMoney
        ? `صافي الربح التشغيلي الحالي (${opNetFact?.value} ر.س) يثبت أن المصاريف الثابتة والتسويق تستهلك كامل إجمالي الربح.`
        : 'ضبط سقف تكلفة الاستحواذ يمنع الإعلانات من التهام ربحية المنتجات الرابحة.',
      expectedResultAr: 'خفض فوري للهدر التسويقي والتشغيلي وتحسين صافي الربح الشهري.',
      deliverableAr: 'سقف واضح لتكلفة الاستحواذ (CPA) وتقليص المصاريف غير المنتجة.',
    },
    {
      day: 5,
      dayLabelAr: 'اليوم 5',
      focusAreaAr: isManualOps ? 'التحول الرقمي والتشغيل' : 'أتمتة الشحن والمخزون',
      taskTitleAr: isManualOps
        ? 'تبسيط مسار استقبال الطلبات والتنبيه الآلي للمخزون'
        : 'تفعيل الربط الآلي لبوليصات الشحن وتحديث المخزون',
      actionDetailAr: isManualOps
        ? 'انقل استقبال الطلبات من المحادثات اليدوية إلى صفحة طلب موحدة مرتبطة بوسائل الدفع والمخزون.'
        : 'فعّل إصدار بوليصات الشحن آلياً وقلّص الاعتماد على التأكيد اليدوي والدفع عند الاستلام.',
      reasonAr: isManualOps
        ? 'التشغيل اليدوي يرفع أخطاء التجهيز والمخزون ويستهلك وقتك في متابعة الرسائل بدلاً من الربحية.'
        : 'أتمتة البوليصات والدفع المسبق تقلل نسبة المرتجعات والطلبات الملغاة.',
      expectedResultAr: 'توفير 8–12 ساعة عمل أسبوعياً وتقليل أخطاء الشحن والمخزون.',
      deliverableAr: 'مسار طلبات منظم يربط الطلب بالدفع والشحن والمخزون.',
    },
    {
      day: 6,
      dayLabelAr: 'اليوم 6',
      focusAreaAr: weakAccounting ? 'الضبط المحاسبي' : 'مراجعة السيولة',
      taskTitleAr: weakAccounting
        ? 'فصل الحساب البنكي للمتجر وتجهيز سجل التدفقات الأسبوعي'
        : 'مراجعة مواعيد تحصيل شركات الشحن وبوابات الدفع',
      actionDetailAr: weakAccounting
        ? 'خصص حساباً بنكياً مستقلاً للمتجر وسجل فيه أسبوعياً الإيرادات، التكاليف، والإعلانات باستخدام الأداة المرشحة.'
        : 'طابق مستحقات الدفع عند الاستلام وحدد احتياطي السيولة لتجديد المخزون سريع الدوران.',
      reasonAr: weakAccounting
        ? 'غياب السجل المحاسبي يجعل أصحاب المتاجر ينفقون من رأس المال العامل دون إدراك العجز النقدي.'
        : 'تأخر تسويات شركات الشحن يضغط الأمان النقدي حتى في المتاجر المربحة.',
      expectedResultAr: 'رؤية أسبوعية دقيقة للتدفق النقدي المتاح وحماية المتجر من أزمات السيولة.',
      deliverableAr: 'سجل تدفقات مالية أسبوعي مفصول تماماً عن المصاريف الشخصية.',
    },
    {
      day: 7,
      dayLabelAr: 'اليوم 7',
      focusAreaAr: top2 ? top2.titleAr : 'المراجعة وإعادة التقييم',
      taskTitleAr: 'إعادة تشغيل تشخيص نِصاب ومقارنة النتائج',
      actionDetailAr:
        'حدّث إجاباتك في نِصاب بالأرقام الجديدة وقارن مؤشر النضج من 100 وصافي المساهمة بعد تعديلات الأسبوع.',
      reasonAr:
        'قياس الأثر بعد 7 أيام يؤكد أي الإجراءات رفعت الهامش الفعلي ويحدد أولويات الأسبوع التالي.',
      expectedResultAr: 'ارتفاع ملموس في درجة النضج المالي والرقمي واكتمال البيانات.',
      deliverableAr: 'تقرير مقارنة أسبوعي محدّث وخطة تثبيت الربحية.',
    },
  ];
}
