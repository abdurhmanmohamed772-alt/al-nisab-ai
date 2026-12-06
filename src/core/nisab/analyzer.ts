/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CalculatedFact,
  DataIntegrityReport,
  EstimateItem,
  FinancialAnalysisSnapshot,
  MissingDataField,
  NisabDiagnosticAnswers,
} from './types';

function isValidNonNegativeNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isValidPositiveNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function roundToTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Analyzes user answers with strict financial integrity:
 * 1. Never fabricates numbers when inputs are missing.
 * 2. Pauses calculations on unverified, conflicting, or unconfirmed suspicious fields.
 * 3. Separates exact CalculatedFacts from directional Estimates.
 * 4. Explicitly documents every MissingDataField and its impact.
 */
export function analyzeFinancialSnapshot(
  answers: NisabDiagnosticAnswers,
  integrityReport?: DataIntegrityReport
): FinancialAnalysisSnapshot {
  const calculatedFacts: CalculatedFact[] = [];
  const estimates: EstimateItem[] = [];
  const missingData: MissingDataField[] = [];

  const isFieldBlocked = (fieldKey: string): boolean => {
    const entry = integrityReport?.fieldLedger.find((f) => f.fieldKey === fieldKey);
    if (!entry) return false;
    return (
      entry.validationStatus === 'unverified' ||
      entry.validationStatus === 'requires_confirmation' ||
      entry.validationStatus === 'conflicting'
    );
  };

  const pnlPaused =
    integrityReport?.pausedCalculations.includes('financial_pnl') === true ||
    integrityReport?.currencyValidationStatus === 'unverified';
  const aovPaused =
    integrityReport?.pausedCalculations.includes('average_order_value') === true ||
    integrityReport?.currencyValidationStatus === 'unverified';

  const revenue = isFieldBlocked('q2SalesRevenue.monthlyRevenueSar')
    ? null
    : answers.q2SalesRevenue.monthlyRevenueSar;
  const orders = isFieldBlocked('q2SalesRevenue.monthlyOrdersCount')
    ? null
    : answers.q2SalesRevenue.monthlyOrdersCount;
  const exactCogs = isFieldBlocked('q3CogsPricing.monthlyCogsSar')
    ? null
    : answers.q3CogsPricing.monthlyCogsSar;
  const cogsPercent = isFieldBlocked('q3CogsPricing.estimatedCogsPercent')
    ? null
    : answers.q3CogsPricing.estimatedCogsPercent;
  const fixedOpex = isFieldBlocked('q4OperatingExpenses.monthlyFixedOpexSar')
    ? null
    : answers.q4OperatingExpenses.monthlyFixedOpexSar;
  const adSpend = isFieldBlocked('q4OperatingExpenses.monthlyMarketingSpendSar')
    ? null
    : answers.q4OperatingExpenses.monthlyMarketingSpendSar;
  const avgSellingPrice =
    isFieldBlocked('q1BusinessProfile.averageOrderValueSar') ||
    isFieldBlocked('q1BusinessProfile.averageSellingPriceSar')
      ? null
      : (answers.q1BusinessProfile.averageOrderValueSar ??
        answers.q1BusinessProfile.averageSellingPriceSar);
  const availableBudget = isFieldBlocked('q6BudgetCapacity.available90DayBudgetSar')
    ? null
    : answers.q6BudgetCapacity.available90DayBudgetSar;
  const runwayMonths = isFieldBlocked('q6BudgetCapacity.cashRunwayMonths')
    ? null
    : answers.q6BudgetCapacity.cashRunwayMonths;

  // 1. Track missing data explicitly
  const coreCheckpoints: Array<{
    isPresent: boolean;
    missing: MissingDataField;
  }> = [
    {
      isPresent: isValidNonNegativeNumber(revenue),
      missing: {
        field: 'q2SalesRevenue.monthlyRevenueSar',
        questionId: 'sales_revenue',
        labelAr: 'إجمالي المبيعات الشهرية (بالريال)',
        impactAr: 'يتعذر حساب هامش الربح الإجمالي وصافي التشغيل أو تقييم تغطية المصاريف بدقة.',
        requiredFor: ['gross_profit', 'gross_margin_percent', 'operating_net_profit', 'aov'],
      },
    },
    {
      isPresent: isValidNonNegativeNumber(orders),
      missing: {
        field: 'q2SalesRevenue.monthlyOrdersCount',
        questionId: 'sales_revenue',
        labelAr: 'عدد الطلبات الشهرية',
        impactAr: 'يتعذر حساب متوسط قيمة الطلب (AOV) وتكلفة الاستحواذ للطلب الواحد.',
        requiredFor: ['average_order_value', 'cac_per_order'],
      },
    },
    {
      isPresent:
        isValidNonNegativeNumber(exactCogs) || isValidNonNegativeNumber(cogsPercent),
      missing: {
        field: 'q3CogsPricing.monthlyCogsSar',
        questionId: 'cogs_pricing',
        labelAr: 'تكلفة المنتجات المباعة (COGS)',
        impactAr: 'لا يمكن التحقق من سلامة التسعير أو احتساب إجمالي الربح الحقيقي.',
        requiredFor: ['gross_profit', 'gross_margin_percent'],
      },
    },
    {
      isPresent: isValidNonNegativeNumber(fixedOpex),
      missing: {
        field: 'q4OperatingExpenses.monthlyFixedOpexSar',
        questionId: 'operating_expenses',
        labelAr: 'المصاريف التشغيلية الثابتة الشهرية',
        impactAr: 'لا يمكن احتساب نقطة التعادل أو صافي الربح التشغيلي للمتجر.',
        requiredFor: ['operating_net_profit', 'total_monthly_burn'],
      },
    },
    {
      isPresent: isValidNonNegativeNumber(adSpend),
      missing: {
        field: 'q4OperatingExpenses.monthlyMarketingSpendSar',
        questionId: 'operating_expenses',
        labelAr: 'ميزانية التسويق والإعلانات الشهرية',
        impactAr: 'يتعذر قياس ثقل تكلفة التسويق مقارنة بإجمالي الربح.',
        requiredFor: ['operating_net_profit', 'marketing_to_revenue_ratio'],
      },
    },
    {
      isPresent: isValidNonNegativeNumber(availableBudget),
      missing: {
        field: 'q6BudgetCapacity.available90DayBudgetSar',
        questionId: 'budget_capacity',
        labelAr: 'الميزانية المتاحة للـ 90 يوماً القادمة',
        impactAr: 'تقتصر التوصيات المالية على خطوات لا تتطلب إنفاقاً رأسمالياً.',
        requiredFor: ['growth_budget_allocation'],
      },
    },
    {
      isPresent: isValidNonNegativeNumber(runwayMonths),
      missing: {
        field: 'q6BudgetCapacity.cashRunwayMonths',
        questionId: 'budget_capacity',
        labelAr: 'عدد أشهر تغطية الأمان النقدي',
        impactAr: 'يتعذر قياس قدرة المتجر على تحمل التقلبات الموسمية أو خسائر الإعلانات.',
        requiredFor: ['cash_safety_assessment'],
      },
    },
  ];

  for (const check of coreCheckpoints) {
    if (!check.isPresent) {
      missingData.push(check.missing);
    }
  }

  const totalCheckpoints = coreCheckpoints.length;
  const presentCheckpoints = totalCheckpoints - missingData.length;
  const dataCompletenessPercent = Math.round((presentCheckpoints / totalCheckpoints) * 100);

  // 2. Compute Calculated Facts ONLY when exact inputs exist and calculations are not paused
  if (!aovPaused && isValidPositiveNumber(revenue) && isValidPositiveNumber(orders)) {
    calculatedFacts.push({
      key: 'average_order_value',
      labelAr: 'متوسط قيمة الطلب الفعلي (AOV)',
      value: roundToTwo(revenue / orders),
      unit: 'SAR',
      formulaAr: 'إجمالي المبيعات الشهرية ÷ عدد الطلبات الشهرية',
      sourceFields: ['q2SalesRevenue.monthlyRevenueSar', 'q2SalesRevenue.monthlyOrdersCount'],
    });
  } else if (!aovPaused && isValidPositiveNumber(avgSellingPrice)) {
    // Only AOV declared without order/revenue totals -> store as declared fact
    calculatedFacts.push({
      key: 'declared_average_selling_price',
      labelAr: 'متوسط قيمة الطلب المصرح به (AOV)',
      value: roundToTwo(avgSellingPrice),
      unit: 'SAR',
      formulaAr: 'قيمة متوسطة للطلب مصرح بها مباشرة من التاجر',
      sourceFields: ['q1BusinessProfile.averageOrderValueSar'],
    });
  }

  let exactGrossProfit: number | null = null;

  if (!pnlPaused && isValidPositiveNumber(revenue) && isValidNonNegativeNumber(exactCogs)) {
    exactGrossProfit = roundToTwo(revenue - exactCogs);
    const grossMarginPercent = roundToTwo((exactGrossProfit / revenue) * 100);

    calculatedFacts.push({
      key: 'gross_profit',
      labelAr: 'إجمالي الربح الشهري (قبل المصاريف التشغيلية)',
      value: exactGrossProfit,
      unit: 'SAR',
      formulaAr: 'المبيعات الشهرية - تكلفة المنتجات المباعة المباشرة',
      sourceFields: ['q2SalesRevenue.monthlyRevenueSar', 'q3CogsPricing.monthlyCogsSar'],
    });

    calculatedFacts.push({
      key: 'gross_margin_percent',
      labelAr: 'نسبة هامش الربح الإجمالي',
      value: grossMarginPercent,
      unit: '%',
      formulaAr: '(إجمالي الربح ÷ المبيعات الشهرية) × 100',
      sourceFields: ['q2SalesRevenue.monthlyRevenueSar', 'q3CogsPricing.monthlyCogsSar'],
    });
  } else if (
    !pnlPaused &&
    isValidPositiveNumber(revenue) &&
    !isValidNonNegativeNumber(exactCogs) &&
    isValidNonNegativeNumber(cogsPercent) &&
    cogsPercent <= 100
  ) {
    // User provided an approximate COGS percentage instead of exact SAR -> strictly classified as an ESTIMATE
    const estimatedCogs = roundToTwo((revenue * cogsPercent) / 100);
    const estimatedGrossProfit = roundToTwo(revenue - estimatedCogs);
    const estimatedMargin = roundToTwo(100 - cogsPercent);

    estimates.push({
      key: 'estimated_gross_profit',
      labelAr: 'إجمالي الربح الشهري التقديري',
      estimatedValue: estimatedGrossProfit,
      unit: 'SAR',
      confidence: 'medium',
      basisAr: `بناءً على المبيعات الشهرية (${revenue}) ونسبة التكلفة التقديرية (${cogsPercent}%).`,
      disclaimerAr:
        'تقدير استرشادي وليس رقماً محاسبياً نهائياً؛ يتطلب مطابقة فواتير الشراء والتغليف والشحن.',
    });

    estimates.push({
      key: 'estimated_gross_margin_percent',
      labelAr: 'هامش الربح الإجمالي التقديري',
      estimatedValue: estimatedMargin,
      unit: '%',
      confidence: 'medium',
      basisAr: `100% - نسبة تكلفة المنتج التقديرية (${cogsPercent}%).`,
      disclaimerAr: 'تقدير أولي قابل للتغير بعد احتساب تكاليف التغليف والشحن الفعلية.',
    });
  }

  if (!pnlPaused && isValidNonNegativeNumber(fixedOpex) && isValidNonNegativeNumber(adSpend)) {
    const totalOperatingAndMarketing = roundToTwo(fixedOpex + adSpend);
    calculatedFacts.push({
      key: 'total_monthly_operating_and_ads',
      labelAr: 'إجمالي المصاريف التشغيلية والتسويقية الشهرية',
      value: totalOperatingAndMarketing,
      unit: 'SAR',
      formulaAr: 'المصاريف التشغيلية الثابتة + ميزانية الإعلانات الشهرية',
      sourceFields: [
        'q4OperatingExpenses.monthlyFixedOpexSar',
        'q4OperatingExpenses.monthlyMarketingSpendSar',
      ],
    });

    if (exactGrossProfit !== null && isValidPositiveNumber(revenue)) {
      const operatingNetProfit = roundToTwo(exactGrossProfit - totalOperatingAndMarketing);
      const operatingMarginPercent = roundToTwo((operatingNetProfit / revenue) * 100);

      calculatedFacts.push({
        key: 'operating_net_profit',
        labelAr: 'صافي الربح التشغيلي الشهري',
        value: operatingNetProfit,
        unit: 'SAR',
        formulaAr: 'إجمالي الربح الشهري - (المصاريف الثابتة + الإنفاق التسويقي)',
        sourceFields: [
          'q2SalesRevenue.monthlyRevenueSar',
          'q3CogsPricing.monthlyCogsSar',
          'q4OperatingExpenses.monthlyFixedOpexSar',
          'q4OperatingExpenses.monthlyMarketingSpendSar',
        ],
      });

      calculatedFacts.push({
        key: 'operating_margin_percent',
        labelAr: 'هامش صافي الربح التشغيلي',
        value: operatingMarginPercent,
        unit: '%',
        formulaAr: '(صافي الربح التشغيلي ÷ المبيعات الشهرية) × 100',
        sourceFields: [
          'q2SalesRevenue.monthlyRevenueSar',
          'q3CogsPricing.monthlyCogsSar',
          'q4OperatingExpenses.monthlyFixedOpexSar',
          'q4OperatingExpenses.monthlyMarketingSpendSar',
        ],
      });
    } else if (
      estimates.some((e) => e.key === 'estimated_gross_profit') &&
      isValidPositiveNumber(revenue)
    ) {
      const estGp = estimates.find((e) => e.key === 'estimated_gross_profit')!.estimatedValue;
      estimates.push({
        key: 'estimated_operating_net_profit',
        labelAr: 'صافي الربح التشغيلي التقديري',
        estimatedValue: roundToTwo(estGp - totalOperatingAndMarketing),
        unit: 'SAR',
        confidence: 'low',
        basisAr: 'إجمالي الربح التقديري مطروحاً منه المصاريف الثابتة والإعلانية المصرح بها.',
        disclaimerAr:
          'تقدير منخفض الثقة لأن تكلفة المنتجات أُدخلت كنسبة تقريبية وليست كقيمة فعلية.',
      });
    }
  }

  if (!pnlPaused && isValidPositiveNumber(revenue) && isValidNonNegativeNumber(adSpend)) {
    calculatedFacts.push({
      key: 'marketing_spend_to_revenue_percent',
      labelAr: 'نسبة الإنفاق الإعلاني من المبيعات',
      value: roundToTwo((adSpend / revenue) * 100),
      unit: '%',
      formulaAr: '(ميزانية التسويق الشهرية ÷ المبيعات الشهرية) × 100',
      sourceFields: [
        'q4OperatingExpenses.monthlyMarketingSpendSar',
        'q2SalesRevenue.monthlyRevenueSar',
      ],
    });
  }

  if (!aovPaused && !pnlPaused && isValidPositiveNumber(orders) && isValidNonNegativeNumber(adSpend)) {
    calculatedFacts.push({
      key: 'marketing_cost_per_order',
      labelAr: 'متوسط تكلفة التسويق لكل طلب',
      value: roundToTwo(adSpend / orders),
      unit: 'SAR',
      formulaAr: 'ميزانية التسويق الشهرية ÷ عدد الطلبات الشهرية',
      sourceFields: [
        'q4OperatingExpenses.monthlyMarketingSpendSar',
        'q2SalesRevenue.monthlyOrdersCount',
      ],
    });
  }

  const hasSufficientFinancialData =
    !pnlPaused &&
    !integrityReport?.hasBlockingIssues &&
    isValidPositiveNumber(revenue) &&
    (isValidNonNegativeNumber(exactCogs) || isValidNonNegativeNumber(cogsPercent)) &&
    isValidNonNegativeNumber(fixedOpex);

  return {
    calculatedFacts,
    estimates,
    missingData,
    dataCompletenessPercent,
    hasSufficientFinancialData,
  };
}
