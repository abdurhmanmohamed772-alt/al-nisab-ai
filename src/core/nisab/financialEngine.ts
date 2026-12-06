/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { analyzeFinancialSnapshot } from './analyzer';
import { SECTOR_BENCHMARKS } from './benchmarks';
import { SUPPORTED_CURRENCIES } from './dataIntegrity';
import { calculateUnitEconomics } from './financialCalculator';
import {
  BusinessSector,
  DataIntegrityReport,
  FinancialAnalysisReport,
  FinancialAnalysisSnapshot,
  FinancialEngineConfig,
  FinancialMetricValue,
  FinancialPeriodComparison,
  FinancialPeriodInput,
  FinancialPeriodSummary,
  FinancialRiskAlert,
  NisabDiagnosticAnswers,
} from './types';

function isNonNeg(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function isPos(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0;
}

function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export const DEFAULT_UNCONFIGURED_FINANCIAL_CONFIG: FinancialEngineConfig = {
  currencyCode: 'SAR',
  currencyLabelAr: 'ريال سعودي (افتراضي لحقول التشخيص)',
  taxRatePercent: null,
  pricesIncludeTax: null,
  accountingMethod: 'unspecified',
};

export function diagnosticAnswersToFinancialPeriod(
  answers: NisabDiagnosticAnswers,
  periodLabel = 'الفترة الحالية (آخر 30 يوماً)'
): FinancialPeriodInput {
  return {
    periodLabel,
    monthlyRevenueSar: answers.q2SalesRevenue.monthlyRevenueSar,
    monthlyOrdersCount: answers.q2SalesRevenue.monthlyOrdersCount,
    monthlyCogsSar: answers.q3CogsPricing.monthlyCogsSar,
    estimatedCogsPercent: answers.q3CogsPricing.estimatedCogsPercent,
    monthlyFixedOpexSar: answers.q4OperatingExpenses.monthlyFixedOpexSar,
    monthlyMarketingSpendSar: answers.q4OperatingExpenses.monthlyMarketingSpendSar,
    averageSellingPriceSar:
      answers.q1BusinessProfile.averageOrderValueSar ??
      answers.q1BusinessProfile.averageSellingPriceSar,
  };
}

/**
 * Evaluates a single reporting period using strict mathematical formulas.
 * Never fabricates missing inputs and strictly distinguishes 0 from missing/null.
 */
export function evaluateFinancialPeriod(
  period: FinancialPeriodInput
): FinancialPeriodSummary {
  const rev = isNonNeg(period.monthlyRevenueSar) ? round2(period.monthlyRevenueSar) : null;
  const orders = isNonNeg(period.monthlyOrdersCount)
    ? Math.round(period.monthlyOrdersCount)
    : null;
  const exactCogs = isNonNeg(period.monthlyCogsSar) ? round2(period.monthlyCogsSar) : null;
  const estCogsPct =
    isNonNeg(period.estimatedCogsPercent) && period.estimatedCogsPercent <= 100
      ? round2(period.estimatedCogsPercent)
      : null;
  const fixedOpex = isNonNeg(period.monthlyFixedOpexSar)
    ? round2(period.monthlyFixedOpexSar)
    : null;
  const adSpend = isNonNeg(period.monthlyMarketingSpendSar)
    ? round2(period.monthlyMarketingSpendSar)
    : null;

  // 1. Total Revenue
  // Formula: Total Revenue = verified monthlyRevenueSar (distinguishes 0 from null)
  const totalRevenue: FinancialMetricValue =
    rev !== null
      ? {
          key: 'total_revenue',
          labelAr: 'إجمالي الإيرادات',
          value: rev,
          unit: 'SAR',
          status: 'verified',
          formulaAr: 'إجمالي المبيعات المحققة خلال الفترة',
          explanationAr:
            rev === 0
              ? 'الإيراد المسجل للفترة يساوي صفراً.'
              : `إجمالي المبيعات الموثقة للفترة يبلغ ${rev} ر.س.`,
        }
      : {
          key: 'total_revenue',
          labelAr: 'إجمالي الإيرادات',
          value: null,
          unit: 'SAR',
          status: 'missing',
          formulaAr: 'إجمالي المبيعات المحققة خلال الفترة',
          explanationAr: 'لم يُدخل إجمالي الإيرادات بعد؛ لا يمكن افتراض رقم.',
        };

  // 2. Cost of Goods Sold (COGS)
  // Formula: verified monthlyCogsSar OR estimated = Total Revenue * (estimatedCogsPercent / 100)
  let cogs: FinancialMetricValue;
  if (exactCogs !== null) {
    cogs = {
      key: 'cogs',
      labelAr: 'تكلفة البضاعة المباعة (COGS)',
      value: exactCogs,
      unit: 'SAR',
      status: 'verified',
      formulaAr: 'التكلفة المباشرة الفعلية للبضاعة المباعة',
      explanationAr: `تكلفة البضاعة الفعلية تبلغ ${exactCogs} ر.س.`,
    };
  } else if (rev !== null && estCogsPct !== null) {
    const estVal = round2((rev * estCogsPct) / 100);
    cogs = {
      key: 'cogs',
      labelAr: 'تكلفة البضاعة المباعة (COGS)',
      value: estVal,
      unit: 'SAR',
      status: 'estimated',
      formulaAr: 'إجمالي الإيرادات × (نسبة التكلفة التقديرية ÷ 100)',
      explanationAr: `قيمة تقديرية استرشادية مبنية على نسبة ${estCogsPct}% من الإيرادات.`,
    };
  } else {
    cogs = {
      key: 'cogs',
      labelAr: 'تكلفة البضاعة المباعة (COGS)',
      value: null,
      unit: 'SAR',
      status: 'missing',
      formulaAr: 'التكلفة المباشرة للبضاعة المباعة',
      explanationAr: 'تكلفة البضاعة المباعة غير متوفرة حالياً.',
    };
  }

  // 3. Operating Expenses
  // Formula: Operating Expenses = Fixed OPEX + Marketing Spend (requires both; if only one exists -> partial)
  let operatingExpenses: FinancialMetricValue;
  if (fixedOpex !== null && adSpend !== null) {
    const opexSum = round2(fixedOpex + adSpend);
    operatingExpenses = {
      key: 'operating_expenses',
      labelAr: 'المصاريف التشغيلية والتسويقية',
      value: opexSum,
      unit: 'SAR',
      status: 'verified',
      formulaAr: 'المصاريف الثابتة + ميزانية التسويق والإعلانات',
      explanationAr: `تشمل ${fixedOpex} ر.س مصاريف ثابتة + ${adSpend} ر.س تسويق وإعلانات.`,
    };
  } else if (fixedOpex !== null || adSpend !== null) {
    const knownPart = fixedOpex ?? adSpend!;
    operatingExpenses = {
      key: 'operating_expenses',
      labelAr: 'المصاريف التشغيلية والتسويقية',
      value: round2(knownPart),
      unit: 'SAR',
      status: 'partial',
      formulaAr: 'مجموع البنود المتوفرة فقط (أحد بندي المصاريف ناقص)',
      explanationAr:
        fixedOpex !== null
          ? `متوفر فقط المصاريف الثابتة (${fixedOpex} ر.س) وميزانية التسويق مفقودة؛ لا يُفترض أن التسويق صفر.`
          : `متوفر فقط ميزانية التسويق (${adSpend} ر.س) والمصاريف الثابتة مفقودة؛ لا تُفترض المصاريف الثابتة بصفر.`,
    };
  } else {
    operatingExpenses = {
      key: 'operating_expenses',
      labelAr: 'المصاريف التشغيلية والتسويقية',
      value: null,
      unit: 'SAR',
      status: 'missing',
      formulaAr: 'المصاريف الثابتة + ميزانية التسويق والإعلانات',
      explanationAr: 'المصاريف التشغيلية والتسويقية غير متوفرة.',
    };
  }

  // 4. Total Expenses
  // Formula: Total Expenses = COGS + Fixed OPEX + Marketing Spend (only when all three components are known)
  let totalExpenses: FinancialMetricValue;
  if (cogs.value !== null && operatingExpenses.status === 'verified' && operatingExpenses.value !== null) {
    const totalExp = round2(cogs.value + operatingExpenses.value);
    totalExpenses = {
      key: 'total_expenses',
      labelAr: 'إجمالي المصروفات الكلية',
      value: totalExp,
      unit: 'SAR',
      status: cogs.status === 'estimated' ? 'estimated' : 'verified',
      formulaAr: 'تكلفة البضاعة المباعة + المصاريف الثابتة + الإنفاق التسويقي',
      explanationAr:
        cogs.status === 'estimated'
          ? `مجموع تقديري (${totalExp} ر.س) لأن تكلفة البضاعة معتمدة على نسبة تقديرية.`
          : `مجموع التكاليف والمصاريف الموثقة للفترة هو ${totalExp} ر.س.`,
    };
  } else {
    totalExpenses = {
      key: 'total_expenses',
      labelAr: 'إجمالي المصروفات الكلية',
      value: null,
      unit: 'SAR',
      status: 'missing',
      formulaAr: 'تكلفة البضاعة المباعة + المصاريف الثابتة + الإنفاق التسويقي',
      explanationAr:
        'لا يمكن احتساب إجمالي المصروفات الكلية بدقة قبل توفر COGS والمصاريف الثابتة والتسويق.',
    };
  }

  // 5. Gross Profit & Gross Margin %
  // Formula: Gross Profit = Total Revenue - COGS
  // Formula: Gross Margin % = Total Revenue > 0 ? (Gross Profit / Total Revenue) * 100 : null
  let grossProfit: FinancialMetricValue;
  let grossProfitMarginPercent: FinancialMetricValue;

  if (rev !== null && cogs.value !== null) {
    const gp = round2(rev - cogs.value);
    const gpStatus = cogs.status === 'estimated' ? 'estimated' : 'verified';
    grossProfit = {
      key: 'gross_profit',
      labelAr: 'إجمالي الربح (Gross Profit)',
      value: gp,
      unit: 'SAR',
      status: gpStatus,
      formulaAr: 'إجمالي الإيرادات - تكلفة البضاعة المباعة',
      explanationAr:
        gp < 0
          ? `إجمالي ربح سالب (${gp} ر.س)؛ تكلفة البضاعة تتجاوز الإيرادات.`
          : `المتبقي بعد خصم تكلفة البضاعة المباعة هو ${gp} ر.س.`,
    };

    if (rev > 0) {
      const gmPct = round2((gp / rev) * 100);
      grossProfitMarginPercent = {
        key: 'gross_margin_percent',
        labelAr: 'هامش الربح الإجمالي (%)',
        value: gmPct,
        unit: '%',
        status: gpStatus,
        formulaAr: '(إجمالي الربح ÷ إجمالي الإيرادات) × 100',
        explanationAr: `يمثل إجمالي الربح ${gmPct}% من كل ريال مبيعات.`,
      };
    } else {
      grossProfitMarginPercent = {
        key: 'gross_margin_percent',
        labelAr: 'هامش الربح الإجمالي (%)',
        value: null,
        unit: '%',
        status: 'not_applicable',
        formulaAr: '(إجمالي الربح ÷ إجمالي الإيرادات) × 100',
        explanationAr: 'لا يمكن حساب النسبة المئوية للهامش لأن الإيراد يساوي صفراً.',
      };
    }
  } else {
    grossProfit = {
      key: 'gross_profit',
      labelAr: 'إجمالي الربح (Gross Profit)',
      value: null,
      unit: 'SAR',
      status: 'missing',
      formulaAr: 'إجمالي الإيرادات - تكلفة البضاعة المباعة',
      explanationAr: 'يتطلب توفر إجمالي الإيرادات وتكلفة البضاعة المباعة.',
    };
    grossProfitMarginPercent = {
      key: 'gross_margin_percent',
      labelAr: 'هامش الربح الإجمالي (%)',
      value: null,
      unit: '%',
      status: 'missing',
      formulaAr: '(إجمالي الربح ÷ إجمالي الإيرادات) × 100',
      explanationAr: 'يتطلب توفر إجمالي الإيرادات وتكلفة البضاعة المباعة.',
    };
  }

  // 6. Net Profit & Net Margin %
  // Formula: Net Profit = Total Revenue - Total Expenses
  // Formula: Net Margin % = Total Revenue > 0 ? (Net Profit / Total Revenue) * 100 : null
  let netProfit: FinancialMetricValue;
  let netProfitMarginPercent: FinancialMetricValue;

  if (rev !== null && totalExpenses.value !== null) {
    const np = round2(rev - totalExpenses.value);
    const npStatus = totalExpenses.status === 'estimated' ? 'estimated' : 'verified';
    netProfit = {
      key: 'net_profit',
      labelAr: 'صافي الربح التشغيلي (Net Profit)',
      value: np,
      unit: 'SAR',
      status: npStatus,
      formulaAr: 'إجمالي الإيرادات - إجمالي المصروفات الكلية',
      explanationAr:
        np > 0
          ? `المتجر يحقق فائضاً صافياً قدره ${np} ر.س بعد تغطية كل التكاليف التشغيلية.`
          : np === 0
          ? 'المتجر عند نقطة التعادل الصفرية تماماً (لا ربح ولا خسارة).'
          : `المتجر يسجل خسارة تشغيلية صافية قدرها ${Math.abs(np)} ر.س.`,
    };

    if (rev > 0) {
      const nmPct = round2((np / rev) * 100);
      netProfitMarginPercent = {
        key: 'net_margin_percent',
        labelAr: 'هامش صافي الربح (%)',
        value: nmPct,
        unit: '%',
        status: npStatus,
        formulaAr: '(صافي الربح ÷ إجمالي الإيرادات) × 100',
        explanationAr: `صافي الربح يشكل ${nmPct}% من إجمالي المبيعات.`,
      };
    } else {
      netProfitMarginPercent = {
        key: 'net_margin_percent',
        labelAr: 'هامش صافي الربح (%)',
        value: null,
        unit: '%',
        status: 'not_applicable',
        formulaAr: '(صافي الربح ÷ إجمالي الإيرادات) × 100',
        explanationAr: 'لا يمكن حساب هامش صافي الربح عند إيراد يساوي صفراً.',
      };
    }
  } else {
    netProfit = {
      key: 'net_profit',
      labelAr: 'صافي الربح التشغيلي (Net Profit)',
      value: null,
      unit: 'SAR',
      status: 'missing',
      formulaAr: 'إجمالي الإيرادات - إجمالي المصروفات الكلية',
      explanationAr:
        'يتطلب توفر الإيرادات وتكلفة البضاعة والمصاريف الثابتة والتسويق لاحتساب الصافي بدقة.',
    };
    netProfitMarginPercent = {
      key: 'net_margin_percent',
      labelAr: 'هامش صافي الربح (%)',
      value: null,
      unit: '%',
      status: 'missing',
      formulaAr: '(صافي الربح ÷ إجمالي الإيرادات) × 100',
      explanationAr: 'يتطلب احتساب صافي الربح أولاً مع إيراد أكبر من صفر.',
    };
  }

  // 7. Average Order Value (AOV)
  // Formula: AOV = (monthlyRevenueSar / monthlyOrdersCount) when orders > 0
  let averageOrderValue: FinancialMetricValue;
  if (rev !== null && isPos(orders)) {
    const aov = round2(rev / orders);
    averageOrderValue = {
      key: 'average_order_value',
      labelAr: 'متوسط قيمة الطلب (AOV)',
      value: aov,
      unit: 'SAR',
      status: 'verified',
      formulaAr: 'إجمالي الإيرادات ÷ عدد الطلبات',
      explanationAr: `متوسط قيمة الطلب الواحد هو ${aov} ر.س عبر ${orders} طلباً.`,
    };
  } else {
    averageOrderValue = {
      key: 'average_order_value',
      labelAr: 'متوسط قيمة الطلب (AOV)',
      value: null,
      unit: 'SAR',
      status: orders === 0 ? 'not_applicable' : 'missing',
      formulaAr: 'إجمالي الإيرادات ÷ عدد الطلبات',
      explanationAr:
        orders === 0
          ? 'عدد الطلبات صفر؛ لا ينطبق احتساب متوسط الطلب.'
          : 'يتطلب توفر إجمالي الإيرادات وعدد الطلبات أكبر من صفر.',
    };
  }

  // 8. Break-Even Point (Store-Level Revenue & Orders)
  // Formula: Variable Margin Ratio = (Revenue - COGS - MarketingSpend) / Revenue
  // BreakEven Revenue = FixedOPEX / Variable Margin Ratio
  let breakEven: FinancialPeriodSummary['breakEven'];
  if (rev === 0) {
    breakEven = {
      status: 'zero_revenue',
      breakEvenRevenueSar: null,
      breakEvenOrders: null,
      formulaAr: 'المصاريف الثابتة ÷ نسبة هامش المساهمة بعد التسويق',
      explanationAr: 'الإيراد يساوي صفراً في الفترة الحالية؛ يتعذر استخراج نسبة المساهمة للتعادل.',
    };
  } else if (rev !== null && cogs.value !== null && fixedOpex !== null && adSpend !== null) {
    const contributionTotal = rev - cogs.value - adSpend;
    const contributionRatio = contributionTotal / rev;

    if (contributionRatio <= 0) {
      breakEven = {
        status: 'unreachable_negative_margin',
        breakEvenRevenueSar: null,
        breakEvenOrders: null,
        formulaAr: 'المصاريف الثابتة ÷ ((الإيراد - COGS - التسويق) ÷ الإيراد)',
        explanationAr:
          'نقطة التعادل غير قابلة للتحقق بالهيكل الحالي لأن تكلفة البضاعة + التسويق تستهلك كامل الإيراد أو تتجاوزه.',
      };
    } else {
      const beRevenue = round2(fixedOpex / contributionRatio);
      let beOrders: number | null = null;
      if (averageOrderValue.value !== null && averageOrderValue.value > 0) {
        const unitResult = calculateUnitEconomics({
          sellingPriceSar: averageOrderValue.value,
          productCostSar: round2(cogs.value / orders!),
          packagingCostSar: 0,
          shippingCostSar: 0,
          paymentFeePercent: 0,
          paymentFixedFeeSar: 0,
          adCostPerSaleSar: round2(adSpend / orders!),
          returnRatePercent: null,
          returnHandlingCostPerReturnSar: null,
          monthlyFixedOpexSar: fixedOpex,
          targetContributionMarginPercent: 25,
        });
        beOrders = unitResult.breakEven.breakEvenUnits;
      }

      breakEven = {
        status: 'calculated',
        breakEvenRevenueSar: beRevenue,
        breakEvenOrders: beOrders,
        formulaAr: 'المصاريف الثابتة ÷ ((الإيراد - COGS - التسويق) ÷ الإيراد)',
        explanationAr: beOrders
          ? `يحتاج المتجر إلى مبيعات ${beRevenue} ر.س (${beOrders} طلب تقريباً) لتغطية المصاريف الثابتة دون خسارة.`
          : `يحتاج المتجر إلى مبيعات ${beRevenue} ر.س شهرياً لتغطية المصاريف الثابتة (${fixedOpex} ر.س).`,
      };
    }
  } else {
    breakEven = {
      status: 'insufficient_data',
      breakEvenRevenueSar: null,
      breakEvenOrders: null,
      formulaAr: 'المصاريف الثابتة ÷ نسبة هامش المساهمة',
      explanationAr:
        'يتطلب حساب نقطة التعادل توفر الإيرادات وتكلفة البضاعة والمصاريف الثابتة والتسويق.',
    };
  }

  return {
    periodLabel: period.periodLabel,
    totalRevenue,
    cogs,
    operatingExpenses,
    totalExpenses,
    grossProfit,
    grossProfitMarginPercent,
    netProfit,
    netProfitMarginPercent,
    averageOrderValue,
    breakEven,
  };
}

/**
 * Compares current period metrics against a verified previous period.
 * Detects revenue decline (>= 10% drop) and unusual expense spikes (>= 15% rise or >= 10pt expense-to-revenue jump).
 */
export function compareFinancialPeriods(
  currentSummary: FinancialPeriodSummary,
  previousPeriod: FinancialPeriodInput | null | undefined
): FinancialPeriodComparison {
  if (!previousPeriod) {
    return {
      hasPreviousPeriod: false,
      previousPeriodLabel: null,
      currentPeriodLabel: currentSummary.periodLabel,
      revenueDeltaSar: null,
      revenueDeltaPercent: null,
      expensesDeltaSar: null,
      expensesDeltaPercent: null,
      netProfitDeltaSar: null,
      grossMarginDeltaPoints: null,
      netMarginDeltaPoints: null,
      revenueDeclineDetected: false,
      unusualExpenseSpikeDetected: false,
      summaryAr: 'لا تتوفر بيانات فترة مالية سابقة مسجلة للمقارنة التاريخية بعد.',
    };
  }

  const prevSummary = evaluateFinancialPeriod(previousPeriod);

  const currRev = currentSummary.totalRevenue.value;
  const prevRev = prevSummary.totalRevenue.value;
  const revenueDeltaSar =
    currRev !== null && prevRev !== null ? round2(currRev - prevRev) : null;
  const revenueDeltaPercent =
    revenueDeltaSar !== null && prevRev !== null && prevRev > 0
      ? round2((revenueDeltaSar / prevRev) * 100)
      : null;

  const currExp = currentSummary.totalExpenses.value;
  const prevExp = prevSummary.totalExpenses.value;
  const expensesDeltaSar =
    currExp !== null && prevExp !== null ? round2(currExp - prevExp) : null;
  const expensesDeltaPercent =
    expensesDeltaSar !== null && prevExp !== null && prevExp > 0
      ? round2((expensesDeltaSar / prevExp) * 100)
      : null;

  const currNp = currentSummary.netProfit.value;
  const prevNp = prevSummary.netProfit.value;
  const netProfitDeltaSar =
    currNp !== null && prevNp !== null ? round2(currNp - prevNp) : null;

  const currGm = currentSummary.grossProfitMarginPercent.value;
  const prevGm = prevSummary.grossProfitMarginPercent.value;
  const grossMarginDeltaPoints =
    currGm !== null && prevGm !== null ? round2(currGm - prevGm) : null;

  const currNm = currentSummary.netProfitMarginPercent.value;
  const prevNm = prevSummary.netProfitMarginPercent.value;
  const netMarginDeltaPoints =
    currNm !== null && prevNm !== null ? round2(currNm - prevNm) : null;

  const revenueDeclineDetected =
    revenueDeltaPercent !== null && revenueDeltaPercent <= -10;

  const expenseGrowthOutpacedRevenue =
    expensesDeltaPercent !== null &&
    revenueDeltaPercent !== null &&
    expensesDeltaPercent - revenueDeltaPercent >= 10 &&
    expensesDeltaPercent > 5;

  const unusualExpenseSpikeDetected =
    (expensesDeltaPercent !== null && expensesDeltaPercent >= 15) ||
    expenseGrowthOutpacedRevenue;

  const parts: string[] = [];
  if (revenueDeltaPercent !== null) {
    parts.push(
      revenueDeltaPercent < 0
        ? `تراجعت الإيرادات بنسبة ${Math.abs(revenueDeltaPercent)}% (${revenueDeltaSar} ر.س)`
        : `نمت الإيرادات بنسبة +${revenueDeltaPercent}% (+${revenueDeltaSar} ر.س)`
    );
  }
  if (expensesDeltaPercent !== null) {
    parts.push(
      expensesDeltaPercent > 0
        ? `ارتفعت المصروفات بنسبة +${expensesDeltaPercent}% (+${expensesDeltaSar} ر.س)`
        : `انخفضت المصروفات بنسبة ${expensesDeltaPercent}% (${expensesDeltaSar} ر.س)`
    );
  }
  if (netProfitDeltaSar !== null) {
    parts.push(
      netProfitDeltaSar < 0
        ? `وتراجع صافي الربح بمقدار ${Math.abs(netProfitDeltaSar)} ر.س`
        : `وتحسّن صافي الربح بمقدار +${netProfitDeltaSar} ر.س`
    );
  }

  return {
    hasPreviousPeriod: true,
    previousPeriodLabel: prevSummary.periodLabel,
    currentPeriodLabel: currentSummary.periodLabel,
    revenueDeltaSar,
    revenueDeltaPercent,
    expensesDeltaSar,
    expensesDeltaPercent,
    netProfitDeltaSar,
    grossMarginDeltaPoints,
    netMarginDeltaPoints,
    revenueDeclineDetected,
    unusualExpenseSpikeDetected,
    summaryAr:
      parts.length > 0
        ? `${parts.join('، ')} مقارنة بـ ${prevSummary.periodLabel}.`
        : `تمت مقارنة ${currentSummary.periodLabel} مع ${prevSummary.periodLabel} لكن بعض المؤشرات غير مكتملة في إحدى الفترتين.`,
  };
}

/**
 * Full NISAB Financial Analysis Engine:
 * Combines verified diagnostic data, exact formulas, sector benchmarks, cross-period deltas,
 * and strict zero-fabrication risk detection.
 */
export function runNisabFinancialEngine(params: {
  answers: NisabDiagnosticAnswers;
  snapshot?: FinancialAnalysisSnapshot;
  previousPeriod?: FinancialPeriodInput | null;
  config?: Partial<FinancialEngineConfig>;
  integrityReport?: DataIntegrityReport;
}): FinancialAnalysisReport {
  const { answers, previousPeriod, config: customConfig, integrityReport } = params;
  const snapshot = params.snapshot ?? analyzeFinancialSnapshot(answers, integrityReport);

  const detectedCurrencyCode =
    integrityReport?.currencyValidationStatus === 'unverified'
      ? null
      : integrityReport?.currencyCode ?? customConfig?.currencyCode ?? DEFAULT_UNCONFIGURED_FINANCIAL_CONFIG.currencyCode;
  const detectedCurrencyLabelAr =
    detectedCurrencyCode && detectedCurrencyCode in SUPPORTED_CURRENCIES
      ? SUPPORTED_CURRENCIES[detectedCurrencyCode as keyof typeof SUPPORTED_CURRENCIES].labelAr
      : customConfig?.currencyLabelAr ??
        (integrityReport?.currencyValidationStatus === 'unverified'
          ? 'عملة غير محددة أو غير صالحة'
          : DEFAULT_UNCONFIGURED_FINANCIAL_CONFIG.currencyLabelAr);

  const config: FinancialEngineConfig = {
    currencyCode: detectedCurrencyCode,
    currencyLabelAr: detectedCurrencyLabelAr,
    taxRatePercent:
      customConfig?.taxRatePercent !== undefined ? customConfig.taxRatePercent : null,
    pricesIncludeTax:
      customConfig?.pricesIncludeTax !== undefined ? customConfig.pricesIncludeTax : null,
    accountingMethod: customConfig?.accountingMethod ?? 'unspecified',
  };

  const configWarningsAr: string[] = [];
  if (integrityReport?.currencyWarningAr) {
    configWarningsAr.push(integrityReport.currencyWarningAr);
  }
  if (config.taxRatePercent === null) {
    configWarningsAr.push(
      'لم تُحدَّد نسبة الضريبة/القيمة المضافة في إعدادات المتجر؛ تُعامل الأرقام المدخلة كما وردت دون اقتطاع ضريبي مفترض.'
    );
  }
  if (config.accountingMethod === 'unspecified') {
    configWarningsAr.push(
      'الأساس المحاسبي (نقدي أم استحقاق) غير محدد؛ يُنصح بتوحيد طريقة تسجيل المبيعات والمشتريات عند المقارنة.'
    );
  }

  const pnlPaused =
    integrityReport?.pausedCalculations.includes('financial_pnl') === true ||
    integrityReport?.currencyValidationStatus === 'unverified';
  const aovPaused =
    integrityReport?.pausedCalculations.includes('average_order_value') === true ||
    integrityReport?.currencyValidationStatus === 'unverified';

  const currentPeriodInput = diagnosticAnswersToFinancialPeriod(answers);
  if (pnlPaused) {
    currentPeriodInput.monthlyCogsSar = null;
    currentPeriodInput.estimatedCogsPercent = null;
    currentPeriodInput.monthlyFixedOpexSar = null;
    currentPeriodInput.monthlyMarketingSpendSar = null;
    if (integrityReport?.currencyValidationStatus === 'unverified') {
      currentPeriodInput.monthlyRevenueSar = null;
    }
  }
  if (aovPaused) {
    currentPeriodInput.monthlyOrdersCount = null;
  }

  const currentPeriod = evaluateFinancialPeriod(currentPeriodInput);
  const periodComparison = compareFinancialPeriods(currentPeriod, previousPeriod);

  const sector: BusinessSector = answers.q1BusinessProfile.sector;
  const benchmark = SECTOR_BENCHMARKS[sector] ?? SECTOR_BENCHMARKS.other;
  const risks: FinancialRiskAlert[] = [];
  const insightsAr: string[] = [];

  if (integrityReport && integrityReport.isIncompleteOrPaused && integrityReport.pausedReasonsAr.length > 0) {
    risks.push({
      id: 'fin_integrity_paused',
      severity: 'high',
      category: 'missing_data',
      titleAr: 'تم إيقاف بعض الحسابات المالية بانتظار التحقق أو التصحيح',
      explanationAr: integrityReport.pausedReasonsAr.join(' '),
      supportingDataAr: integrityReport.pausedReasonsAr,
      isConfirmedFact: false,
    });
  }

  const rev = currentPeriod.totalRevenue.value;
  const netProfit = currentPeriod.netProfit.value;
  const grossMargin = currentPeriod.grossProfitMarginPercent.value;
  const totalExpenses = currentPeriod.totalExpenses.value;
  const fixedOpex = answers.q4OperatingExpenses.monthlyFixedOpexSar;
  const adSpend = answers.q4OperatingExpenses.monthlyMarketingSpendSar;
  const runway = answers.q6BudgetCapacity.cashRunwayMonths;

  // Risk 1: Zero revenue with active burn
  if (rev === 0) {
    const activeExp = totalExpenses ?? fixedOpex ?? adSpend;
    risks.push({
      id: 'fin_zero_revenue',
      severity: isPos(activeExp) ? 'critical' : 'high',
      category: 'zero_revenue',
      titleAr: 'انعدام الإيرادات المسجلة في الفترة الحالية',
      explanationAr: isPos(activeExp)
        ? `المبيعات تساوي صفراً مقابل التزامات ومصروفات قائمة (${activeExp} ر.س)، ما يستنزف السيولة مباشرة.`
        : 'المبيعات الشهرية المسجلة تساوي صفراً؛ يتعذر احتساب الهوامش المئوية ونقطة التعادل التشغيلية.',
      supportingDataAr: [
        'إجمالي الإيرادات = 0 ر.س.',
        ...(isPos(activeExp) ? [`المصاريف المرصودة = ${activeExp} ر.س.`] : []),
      ],
      isConfirmedFact: true,
    });
  }

  // Risk 2: Negative Net Profit (Confirmed or Estimated Loss)
  if (netProfit !== null && netProfit < 0) {
    const isConfirmed = currentPeriod.netProfit.status === 'verified';
    risks.push({
      id: 'fin_negative_net_profit',
      severity: 'critical',
      category: 'profitability',
      titleAr: isConfirmed
        ? 'خسارة تشغيلية صافية مؤكدة'
        : 'مؤشر خسارة تشغيلية صافية (بناءً على تكلفة تقديرية)',
      explanationAr: `إجمالي المصروفات (${currentPeriod.totalExpenses.value} ر.س) يتجاوز إجمالي الإيرادات (${rev} ر.س) بعجز قدره ${Math.abs(netProfit)} ر.س.`,
      supportingDataAr: [
        `صافي الربح = ${netProfit} ر.س.`,
        ...(currentPeriod.netProfitMarginPercent.value !== null
          ? [`هامش صافي الربح = ${currentPeriod.netProfitMarginPercent.value}%.`]
          : []),
      ],
      isConfirmedFact: isConfirmed,
    });
  }

  // Risk 3: Gross Margin Compression vs Sector Benchmark
  if (grossMargin !== null && grossMargin < benchmark.healthyGrossMarginPercent - 10) {
    risks.push({
      id: 'fin_low_gross_margin',
      severity: grossMargin < 20 ? 'critical' : 'high',
      category: 'profitability',
      titleAr: 'ضعف هامش الربح الإجمالي مقارنة بمتوسط القطاع',
      explanationAr: `هامش الربح الإجمالي (${grossMargin}%) أقل من المعيار الصحي لقطاع ${benchmark.labelAr} (${benchmark.healthyGrossMarginPercent}%) بفارق ${round2(benchmark.healthyGrossMarginPercent - grossMargin)} نقطة مئوية.`,
      supportingDataAr: [
        `هامش الربح الإجمالي = ${grossMargin}%.`,
        `معيار القطاع الصحي = ${benchmark.healthyGrossMarginPercent}%.`,
      ],
      isConfirmedFact: currentPeriod.grossProfitMarginPercent.status === 'verified',
    });
  }

  // Risk 4: Excessive Marketing or Fixed OPEX Load
  if (rev !== null && rev > 0 && adSpend !== null) {
    const adRatio = round2((adSpend / rev) * 100);
    if (adRatio > benchmark.healthyMarketingRatioPercent + 7) {
      risks.push({
        id: 'fin_high_marketing_ratio',
        severity: adRatio > 30 ? 'critical' : 'high',
        category: 'expenses',
        titleAr: 'ثقل إنفاق التسويق مقارنة بالمبيعات ومعيار القطاع',
        explanationAr: `تستهلك الإعلانات ${adRatio}% من المبيعات مقارنة بسقف القطاع الصحي (${benchmark.healthyMarketingRatioPercent}%).`,
        supportingDataAr: [
          `نسبة التسويق إلى الإيراد = ${adRatio}%.`,
          `الإنفاق التسويقي = ${adSpend} ر.س من إيراد ${rev} ر.س.`,
        ],
        isConfirmedFact: true,
      });
    }
  }

  if (
    currentPeriod.grossProfit.value !== null &&
    currentPeriod.grossProfit.value > 0 &&
    fixedOpex !== null &&
    fixedOpex >= currentPeriod.grossProfit.value * 0.75
  ) {
    const fixedRatioOfGp = round2((fixedOpex / currentPeriod.grossProfit.value) * 100);
    risks.push({
      id: 'fin_heavy_fixed_opex',
      severity: fixedRatioOfGp >= 100 ? 'critical' : 'high',
      category: 'expenses',
      titleAr: 'المصاريف الثابتة تلتهم معظم إجمالي الربح',
      explanationAr: `المصاريف الثابتة (${fixedOpex} ر.س) تستهلك ${fixedRatioOfGp}% من إجمالي الربح (${currentPeriod.grossProfit.value} ر.س)، ما يضيق هامش الأمان أمام أي تذبذب بيعي.`,
      supportingDataAr: [`نسبة المصاريف الثابتة إلى إجمالي الربح = ${fixedRatioOfGp}%.`],
      isConfirmedFact: currentPeriod.grossProfit.status === 'verified',
    });
  }

  // Risk 5: Cross-period Revenue Decline & Unusual Expense Spike
  if (periodComparison.revenueDeclineDetected) {
    risks.push({
      id: 'fin_period_revenue_decline',
      severity:
        periodComparison.revenueDeltaPercent !== null && periodComparison.revenueDeltaPercent <= -25
          ? 'critical'
          : 'high',
      category: 'revenue_decline',
      titleAr: 'تراجع ملحوظ في الإيرادات مقارنة بالفترة السابقة',
      explanationAr: periodComparison.summaryAr,
      supportingDataAr: [
        `تغير الإيرادات = ${periodComparison.revenueDeltaSar} ر.س (${periodComparison.revenueDeltaPercent}%).`,
      ],
      isConfirmedFact: true,
    });
  }

  if (periodComparison.unusualExpenseSpikeDetected) {
    risks.push({
      id: 'fin_period_expense_spike',
      severity: 'high',
      category: 'expenses',
      titleAr: 'ارتفاع غير معتاد في المصروفات مقارنة بالفترة السابقة',
      explanationAr: `زادت المصروفات الإجمالية بمقدار ${periodComparison.expensesDeltaSar} ر.س (${periodComparison.expensesDeltaPercent}%) مقارنة بـ ${periodComparison.previousPeriodLabel}.`,
      supportingDataAr: [
        `تغير المصروفات = +${periodComparison.expensesDeltaSar} ر.س (+${periodComparison.expensesDeltaPercent}%).`,
      ],
      isConfirmedFact: currentPeriod.totalExpenses.status === 'verified',
    });
  }

  // Risk 6: Break-Even Unreachable or Below Break-Even Volume
  if (currentPeriod.breakEven.status === 'unreachable_negative_margin') {
    risks.push({
      id: 'fin_unreachable_breakeven',
      severity: 'critical',
      category: 'break_even',
      titleAr: 'تعذر الوصول لنقطة التعادل بالهيكل السعري والتسويقي الحالي',
      explanationAr: currentPeriod.breakEven.explanationAr,
      supportingDataAr: ['هامش المساهمة بعد التكلفة المباشرة والتسويق <= 0.'],
      isConfirmedFact: currentPeriod.cogs.status === 'verified',
    });
  } else if (
    currentPeriod.breakEven.status === 'calculated' &&
    currentPeriod.breakEven.breakEvenRevenueSar !== null &&
    rev !== null &&
    rev < currentPeriod.breakEven.breakEvenRevenueSar
  ) {
    const gap = round2(currentPeriod.breakEven.breakEvenRevenueSar - rev);
    risks.push({
      id: 'fin_below_breakeven',
      severity: 'high',
      category: 'break_even',
      titleAr: 'المبيعات الحالية دون نقطة التعادل الشهرية',
      explanationAr: `المتجر يحتاج إلى ${gap} ر.س مبيعات إضافية للوصول إلى نقطة التعادل (${currentPeriod.breakEven.breakEvenRevenueSar} ر.س).`,
      supportingDataAr: [
        `نقطة التعادل = ${currentPeriod.breakEven.breakEvenRevenueSar} ر.س.`,
        `الإيراد الحالي = ${rev} ر.س.`,
      ],
      isConfirmedFact: currentPeriod.cogs.status === 'verified',
    });
  }

  // Risk 7: Tight Cash Runway
  if (runway !== null && runway < 2) {
    risks.push({
      id: 'fin_low_cash_runway',
      severity: runway < 1 ? 'critical' : 'high',
      category: 'liquidity',
      titleAr: 'ضيق هامش الأمان النقدي (السيولة)',
      explanationAr: `السيولة المتاحة تغطي ${runway} شهر فقط من التشغيل، ما يرفع حساسية المتجر لأي انخفاض في الطلب.`,
      supportingDataAr: [`هامش الأمان النقدي = ${runway} شهر.`],
      isConfirmedFact: true,
    });
  }

  // Missing Financial Data Alert
  const missingInformationAr = snapshot.missingData.map((m) => m.labelAr);
  if (missingInformationAr.length > 0) {
    risks.push({
      id: 'fin_missing_data',
      severity: snapshot.hasSufficientFinancialData ? 'medium' : 'high',
      category: 'missing_data',
      titleAr: 'بيانات مالية ناقصة تحدّ من دقة القرارات',
      explanationAr: `نسبة اكتمال البيانات الأساسية هي ${snapshot.dataCompletenessPercent}%؛ بعض المؤشرات مثل (${missingInformationAr.slice(0, 3).join('، ')}) غير متوفرة ولم تُفترض.`,
      supportingDataAr: missingInformationAr.map((label) => `ناقص: ${label}`),
      isConfirmedFact: true,
    });
  }

  // Build plain-Arabic insights for store owner
  if (rev !== null && totalExpenses !== null && netProfit !== null) {
    insightsAr.push(
      `حقق المتجر إيرادات قدرها ${rev} ر.س مقابل مصروفات إجمالية ${totalExpenses} ر.س، بصافي ${
        netProfit >= 0 ? `ربح ${netProfit}` : `خسارة ${Math.abs(netProfit)}`
      } ر.س (${currentPeriod.netProfit.status === 'estimated' ? 'بناءً على تكلفة تقديرية' : 'محسوب فعلياً'}).`
    );
  }
  if (currentPeriod.breakEven.status === 'calculated') {
    insightsAr.push(currentPeriod.breakEven.explanationAr);
  }
  if (periodComparison.hasPreviousPeriod) {
    insightsAr.push(periodComparison.summaryAr);
  }
  if (insightsAr.length === 0) {
    insightsAr.push(
      'أدخل إجمالي المبيعات الشهرية وتكلفة البضاعة والمصاريف الثابتة للحصول على قراءة مالية مكتملة دون تقديرات.'
    );
  }

  return {
    engineVersion: '1.0.0',
    analyzedAt: new Date().toISOString(),
    config,
    configWarningsAr,
    currentPeriod,
    periodComparison,
    risks,
    missingInformationAr,
    insightsAr,
    dataCompletenessPercent: snapshot.dataCompletenessPercent,
    hasSufficientFinancialData: snapshot.hasSufficientFinancialData,
  };
}
