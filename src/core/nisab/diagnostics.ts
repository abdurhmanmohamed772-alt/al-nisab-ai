/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  FinancialAnalysisSnapshot,
  IdentifiedProblem,
  NisabDiagnosticAnswers,
  ProblemImpactArea,
} from './types';

interface CandidateProblem {
  id: string;
  impactArea: ProblemImpactArea;
  titleAr: string;
  severityScore: number;
  evidenceAr: string[];
  businessImpactAr: string;
  solutionSummaryAr: string;
  solutionStepsAr: string[];
  expectedFixOutcomeAr: string;
}

/**
 * Identifies and ranks the top 2 highest-impact problems hurting profitability or operational efficiency,
 * paired with concrete, store-specific resolution steps.
 * Strictly relies on verified user answers and computed/missing flags without inventing figures.
 */
export function detectTopTwoProblems(
  answers: NisabDiagnosticAnswers,
  snapshot: FinancialAnalysisSnapshot
): IdentifiedProblem[] {
  const candidates: CandidateProblem[] = [];

  const exactGrossMargin = snapshot.calculatedFacts.find(
    (f) => f.key === 'gross_margin_percent'
  );
  const estGrossMargin = snapshot.estimates.find(
    (e) => e.key === 'estimated_gross_margin_percent'
  );
  const exactOpNet = snapshot.calculatedFacts.find(
    (f) => f.key === 'operating_net_profit'
  );
  const adToRev = snapshot.calculatedFacts.find(
    (f) => f.key === 'marketing_spend_to_revenue_percent'
  );

  // 1. Critical Financial Data Blindness
  const criticalMissingCount = snapshot.missingData.filter((m) =>
    [
      'q2SalesRevenue.monthlyRevenueSar',
      'q3CogsPricing.monthlyCogsSar',
      'q4OperatingExpenses.monthlyFixedOpexSar',
    ].includes(m.field)
  ).length;

  if (criticalMissingCount > 0) {
    const missingLabels = snapshot.missingData.slice(0, 3).map((m) => m.labelAr);
    candidates.push({
      id: 'financial_data_blindness',
      impactArea: 'data_blindness',
      titleAr: 'غياب الأرقام المالية الأساسية (التشغيل بدون رؤية ربحية)',
      severityScore: 70 + criticalMissingCount * 10,
      evidenceAr: [
        `نسبة اكتمال البيانات الأساسية هي ${snapshot.dataCompletenessPercent}% فقط.`,
        `البيانات الناقصة تشمل: ${missingLabels.join('، ')}.`,
      ],
      businessImpactAr:
        'اتخاذ قرارات التسعير أو الإنفاق الإعلاني في غياب الأرقام الأساسية يعرض المتجر لتحقيق مبيعات خاسرة دون علم.',
      solutionSummaryAr:
        'بناء لوحة جرد مالي سريعة لآخر 30 يوماً قبل تعديل أي سعر أو زيادة الميزانية الإعلانية.',
      solutionStepsAr: [
        `استخرج من بوابة الدفع وفواتير الموردين الأرقام الفعلية لـ: ${missingLabels.join('، ')}.`,
        'افصل تكلفة البضاعة المباعة عن المشتريات الجديدة للمخزون.',
        'أعد إدخال الأرقام المكتملة في تشخيص نِصاب لاحتساب صافي الربح ونقطة التعادل بدقة.',
      ],
      expectedFixOutcomeAr: 'إزالة العمى المالي ومنع البيع بخسارة غير مرئية.',
    });
  }

  // 2. Pricing Errors & Margin Erosion
  const marginVal = exactGrossMargin?.value ?? estGrossMargin?.estimatedValue ?? null;
  const weakPricingMethod =
    answers.q3CogsPricing.pricingMethod === 'competitor_matching' ||
    answers.q3CogsPricing.pricingMethod === 'intuitive_guess' ||
    answers.q3CogsPricing.pricingMethod === 'unknown';
  const excludesHiddenCosts =
    answers.q3CogsPricing.includesPackagingAndShippingInCost === 'no' ||
    answers.q3CogsPricing.includesPackagingAndShippingInCost === 'partial' ||
    answers.q3CogsPricing.includesPackagingAndShippingInCost === 'unknown';

  if (weakPricingMethod || excludesHiddenCosts || (marginVal !== null && marginVal < 25)) {
    let severity = 65;
    const evidence: string[] = [];

    if (marginVal !== null && marginVal < 20) {
      severity += 25;
      evidence.push(
        exactGrossMargin
          ? `هامش الربح الإجمالي المحسوب منخفض جداً (${marginVal}%).`
          : `هامش الربح الإجمالي التقديري منخفض (${marginVal}%).`
      );
    } else if (marginVal !== null && marginVal < 25) {
      severity += 12;
      evidence.push(`هامش الربح الإجمالي (${marginVal}%) ضيق قبل خصم المصاريف الثابتة والإعلانات.`);
    }

    if (weakPricingMethod) {
      severity += 12;
      evidence.push('آلية التسعير الحالية لا تعتمد على معادلة التكلفة والهامش المستهدف.');
    }

    if (excludesHiddenCosts) {
      severity += 10;
      evidence.push('تكاليف التغليف أو الشحن المحمّلة على المتجر غير مدمجة بالكامل في تكلفة الوحدة.');
    }

    candidates.push({
      id: 'pricing_and_margin_erosion',
      impactArea: 'pricing',
      titleAr: 'خلل في هيكلة التسعير وتآكل هامش الربح الإجمالي',
      severityScore: Math.min(severity, 98),
      evidenceAr: evidence,
      businessImpactAr:
        'كل زيادة في الطلبات مع تسعير ناقص التكلفة أو هامش ضعيف تستنزف رأس المال بدلاً من توليد أرباح صافية.',
      solutionSummaryAr:
        'إعادة تسعير المنتجات استناداً للتكلفة المتغيرة الشاملة بدلاً من تقليد المنافسين أو التخمين.',
      solutionStepsAr: [
        'اجمع تكلفة المنتج + التغليف + الشحن المحمّل على المتجر + رسوم الدفع + تكلفة الإعلان للطلب.',
        'استخدم حاسبة السعر المستهدف في نِصاب لتحديد السعر الذي يضمن هامش مساهمة 25%–35%.',
        'ادمج المنتجات ضعيفة الهامش في باقات (Bundles) بدلاً من حرق الأسعار بالخصومات المباشرة.',
      ],
      expectedFixOutcomeAr: 'تحويل كل طلب إلى مساهمة موجبة تحمي رأس المال وتغطي المصاريف الثابتة.',
    });
  }

  // 3. Operating Loss or Untracked Marketing Bleed
  if (
    (exactOpNet && exactOpNet.value <= 0) ||
    answers.q4OperatingExpenses.tracksMarketingRoi === 'no' ||
    (adToRev && adToRev.value > 25)
  ) {
    let severity = 62;
    const evidence: string[] = [];

    if (exactOpNet && exactOpNet.value <= 0) {
      severity += 30;
      evidence.push(`صافي الربح التشغيلي المحسوب سالب أو صفري (${exactOpNet.value} ر.س).`);
    }
    if (answers.q4OperatingExpenses.tracksMarketingRoi === 'no') {
      severity += 15;
      evidence.push('لا يتم قياس عائد الإنفاق الإعلاني (ROAS) رغم وجود نشاط بيعي.');
    }
    if (adToRev && adToRev.value > 25) {
      severity += 12;
      evidence.push(`الإنفاق الإعلاني يستهلك ${adToRev.value}% من إجمالي المبيعات.`);
    }

    candidates.push({
      id: 'opex_and_marketing_bleed',
      impactArea: 'profitability',
      titleAr: 'ضغط المصاريف التشغيلية أو الإنفاق التسويقي غير المقاس',
      severityScore: Math.min(severity, 97),
      evidenceAr: evidence,
      businessImpactAr:
        'تجاوز المصاريف الثابتة والإعلانات لإجمالي الربح يلتهم السيولة ويحول النمو البيعي إلى خسارة تشغيلية.',
      solutionSummaryAr:
        'وضع سقف صارم لتكلفة الاستحواذ للطلب ومراجعة المصاريف الثابتة التي تتجاوز الطاقة البيعية الحالية.',
      solutionStepsAr: [
        'أوقف الحملات التي لا ترتبط بأحداث تحويل وشراء مقاسة خلال 48 ساعة.',
        'اجعل أقصى تكلفة إعلان للطلب أقل من 50% من صافي مساهمة المنتج قبل الإعلان.',
        'راجع الاشتراكات والتطبيقات الشهرية وخفّض الالتزامات الثابتة غير المرتبطة بالمبيعات المباشرة.',
      ],
      expectedFixOutcomeAr: 'إيقاف النزيف التشغيلي وتحويل الميزانية الإعلانية إلى عائد موجب وقابل للقياس.',
    });
  }

  // 4. Manual Operations & Low Digital Automation
  if (
    answers.q5OperationsManagement.operationsSystem === 'manual_chat' ||
    answers.q5OperationsManagement.operationsSystem === 'spreadsheets' ||
    answers.q5OperationsManagement.paymentAndShippingAutomation === 'manual'
  ) {
    let severity = 58;
    const evidence: string[] = [];

    if (answers.q5OperationsManagement.operationsSystem === 'manual_chat') {
      severity += 20;
      evidence.push('إدارة الطلبات والمخزون تتم يدوياً عبر المحادثات.');
    } else if (answers.q5OperationsManagement.operationsSystem === 'spreadsheets') {
      severity += 10;
      evidence.push('الاعتماد على جداول إكسل اليدوية لإدارة الطلبات والمخزون.');
    }

    if (answers.q5OperationsManagement.paymentAndShippingAutomation === 'manual') {
      severity += 12;
      evidence.push('عمليات الدفع وإصدار بوليصات الشحن غير مؤتمتة.');
    }

    if (answers.q1BusinessProfile.primaryChannel === 'social_dm') {
      severity += 8;
      evidence.push('قناة البيع الأساسية تعتمد على الرسائل المباشرة.');
    }

    candidates.push({
      id: 'manual_operations_bottleneck',
      impactArea: 'operations',
      titleAr: 'اختناق التشغيل اليدوي وتأخر التحول الرقمي',
      severityScore: Math.min(severity, 90),
      evidenceAr: evidence,
      businessImpactAr:
        'العمل اليدوي يرفع نسبة أخطاء المخزون والشحن، ويستهلك وقت المؤسس في مهام متكررة بدلاً من تطوير الأرباح.',
      solutionSummaryAr:
        'الانتقال إلى مسار طلبات رقمي موحد يربط الدفع الإلكتروني بإصدار بوليصات الشحن والمخزون تلقائياً.',
      solutionStepsAr: [
        'استبدل استقبال الطلبات في المحادثات بصفحة دفع وطلب موحدة مرتبطة بالمخزون.',
        'فعّل الدفع الإلكتروني المسبق لتقليل إلغاءات الدفع عند الاستلام.',
        'اربط المتجر بشركة أو بوابة شحن تُصدر البوليصات آلياً فور تأكيد الطلب.',
      ],
      expectedFixOutcomeAr: 'توفير 10–15 ساعة عمل أسبوعياً وتقليل أخطاء التجهيز والمرتجعات.',
    });
  }

  // 5. No Structured Accounting
  if (
    answers.q5OperationsManagement.accountingLevel === 'none' ||
    answers.q5OperationsManagement.accountingLevel === 'basic_notes'
  ) {
    candidates.push({
      id: 'missing_accounting_discipline',
      impactArea: 'accounting',
      titleAr: 'غياب الضبط المحاسبي وفصل التدفقات المالية',
      severityScore:
        answers.q5OperationsManagement.accountingLevel === 'none' ? 78 : 66,
      evidenceAr: [
        answers.q5OperationsManagement.accountingLevel === 'none'
          ? 'لا يوجد أي نظام أو سجل محاسبي لمتابعة الإيرادات والمصروفات.'
          : 'الاعتماد على ملاحظات مالية أولية متفرقة لا تعكس المركز المالي بدقة.',
      ],
      businessImpactAr:
        'اختلاط التدفقات النقدية يسبب صدمات سيولة عند تجديد المخزون أو سداد الالتزامات.',
      solutionSummaryAr:
        'فصل الحساب البنكي التجاري تماماً وتأسيس سجل تدفقات مالية أسبوعي وفق الميزانية المتاحة.',
      solutionStepsAr: [
        'خصص حساباً بنكياً مستقلاً للمتجر لا يُستخدم لأي مصاريف شخصية.',
        'سجل أسبوعياً 4 بنود ثابتة: المبيعات المحصلة، تكلفة البضاعة، الإعلانات، والمصاريف الثابتة.',
        'طابق تسويات شركات الشحن وبوابات الدفع في يوم محدد كل أسبوع.',
      ],
      expectedFixOutcomeAr: 'وضوح السيولة الفعلية وحماية رأس المال العامل من السحب غير المحسوب.',
    });
  }

  // 6. Cash Runway / Liquidity Pressure
  const runway = answers.q6BudgetCapacity.cashRunwayMonths;
  if (runway !== null && runway < 2) {
    candidates.push({
      id: 'tight_cash_runway',
      impactArea: 'cashflow',
      titleAr: 'ضيق هامش الأمان النقدي وحساسية السيولة',
      severityScore: runway < 1 ? 88 : 74,
      evidenceAr: [
        `الأمان النقدي المتاح يكفي لـ ${runway} شهر فقط لتغطية التشغيل.`,
      ],
      businessImpactAr:
        'أي تراجع مؤقت في المبيعات أو تعثر حملة إعلانية قد يوقف قدرة المتجر على تلبية الطلبات.',
      solutionSummaryAr:
        'حماية السيولة النقدية قصيرة الأجل وتوجيه الإنفاق حصراً نحو الأصناف الأسرع دوراناً والأعلى ربحية.',
      solutionStepsAr: [
        'أوقف شراء أي مخزون جديد بطيء الحركة لمدة 30 يوماً.',
        'نفّذ عرض تصفية محسوباً للأصناف الراكدة لتحويلها إلى سيولة نقدية.',
        'وجّه الإعلانات فقط لأكثر منتجين تحقيقاً لصافي المساهمة.',
      ],
      expectedFixOutcomeAr: 'رفع الأمان النقدي إلى شهرين فأكثر دون التزامات دين إضافية.',
    });
  }

  const sorted = candidates.sort((a, b) => b.severityScore - a.severityScore);

  if (sorted.length === 0) {
    return [
      {
        id: 'profit_optimization_opportunity',
        rank: 1,
        impactArea: 'profitability',
        titleAr: 'تحسين هامش الربح الصافي ورفع متوسط قيمة الطلب (AOV)',
        severityScore: 40,
        evidenceAr: ['المؤشرات الأساسية مستقرة ولا توجد اختناقات حرجة ظاهرة حالياً.'],
        businessImpactAr:
          'التركيز على رفع متوسط سلة الشراء يضاعف الربحية دون زيادة موازية في تكلفة الاستحواذ.',
        solutionSummaryAr:
          'تطبيق استراتيجيات رفع قيمة السلة والشراء المتكرر لتعظيم الربح من نفس حركة الزوار.',
        solutionStepsAr: [
          'حدّد عتبة الشحن المجاني أعلى بـ 20% من متوسط قيمة الطلب الحالي.',
          'أضف منتجات مكملة في صفحة السلة قبل إتمام الدفع.',
        ],
        expectedFixOutcomeAr: 'زيادة هامش المساهمة للطلب دون رفع تكلفة الإعلانات.',
      },
      {
        id: 'continuous_automation_refinement',
        rank: 2,
        impactArea: 'operations',
        titleAr: 'تعميق الأتمتة وربط تحليلات الأداء الدورية',
        severityScore: 30,
        evidenceAr: ['جاهزية المتجر الحالية تسمح بأتمتة تقارير الربحية الدورية لكل منتج.'],
        businessImpactAr: 'الحفاظ على كفاءة التشغيل مع نمو حجم الطلبات.',
        solutionSummaryAr: 'ربط تقارير المبيعات بالمخزون والمحاسبة لمراقبة صافي ربح كل صنف آلياً.',
        solutionStepsAr: [
          'فعّل مزامنة الفواتير والمخزون أسبوعياً مع النظام المحاسبي.',
          'راجع أداء المنتجات الأعلى مرتجعاً شهرياً وعالج أسبابها.',
        ],
        expectedFixOutcomeAr: 'استدامة النمو وتقليل الهدر التشغيلي مع تضاعف الطلبات.',
      },
    ];
  }

  return sorted.slice(0, 2).map((item, idx) => ({
    ...item,
    rank: (idx + 1) as 1 | 2,
  }));
}
