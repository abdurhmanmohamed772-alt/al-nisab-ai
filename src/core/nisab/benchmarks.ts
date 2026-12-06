/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BusinessSector,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  SalesChannel,
} from './types';

export interface SectorBenchmarkProfile {
  sector: BusinessSector;
  labelAr: string;
  healthyGrossMarginPercent: number;
  healthyNetMarginPercent: number;
  healthyMarketingRatioPercent: number;
  insightAr: string;
}

export const SECTOR_BENCHMARKS: Record<BusinessSector, SectorBenchmarkProfile> = {
  fashion_apparel: {
    sector: 'fashion_apparel',
    labelAr: 'الأزياء والملابس',
    healthyGrossMarginPercent: 55,
    healthyNetMarginPercent: 18,
    healthyMarketingRatioPercent: 18,
    insightAr:
      'يتميز قطاع الأزياء بهامش إجمالي مرتفع لكنه حساس للمرتجعات وتكلفة الاستحواذ على العميل.',
  },
  beauty_care: {
    sector: 'beauty_care',
    labelAr: 'العناية والتجميل والعطور',
    healthyGrossMarginPercent: 62,
    healthyNetMarginPercent: 22,
    healthyMarketingRatioPercent: 20,
    insightAr:
      'يعتمد قطاع العطور والتجميل على تكرار الشراء؛ الهامش الإجمالي دون 55% يصعّب تمويل الإعلانات.',
  },
  electronics: {
    sector: 'electronics',
    labelAr: 'الإلكترونيات والإكسسوارات',
    healthyGrossMarginPercent: 24,
    healthyNetMarginPercent: 9,
    healthyMarketingRatioPercent: 8,
    insightAr:
      'هوامش الإلكترونيات ضيقة بطبيعتها، لذا فإن ضبط الشحن والإنفاق الإعلاني حاسم لتجنب الخسارة.',
  },
  food_beverage: {
    sector: 'food_beverage',
    labelAr: 'الأغذية والمشروبات',
    healthyGrossMarginPercent: 48,
    healthyNetMarginPercent: 15,
    healthyMarketingRatioPercent: 12,
    insightAr:
      'قطاع سريع الدوران؛ تكلفة التبريد/التغليف والتوصيل هي العامل الفاصل في صافي الربح.',
  },
  digital_products: {
    sector: 'digital_products',
    labelAr: 'المنتجات الرقمية',
    healthyGrossMarginPercent: 85,
    healthyNetMarginPercent: 45,
    healthyMarketingRatioPercent: 22,
    insightAr:
      'غياب تكلفة البضاعة الملموسة يمنح هامشاً واسعاً يوجَّه معظمه نحو التسويق وبناء الثقة.',
  },
  home_lifestyle: {
    sector: 'home_lifestyle',
    labelAr: 'المنزل والهدايا',
    healthyGrossMarginPercent: 50,
    healthyNetMarginPercent: 16,
    healthyMarketingRatioPercent: 15,
    insightAr:
      'تكلفة التغليف والشحن الحجمي في منتجات المنزل والهدايا يجب تسعيرها بدقة داخل المنتج.',
  },
  services: {
    sector: 'services',
    labelAr: 'الخدمات',
    healthyGrossMarginPercent: 65,
    healthyNetMarginPercent: 28,
    healthyMarketingRatioPercent: 14,
    insightAr:
      'أكبر بند في الخدمات هو الوقت والتشغيل الثابت؛ استغلال الطاقة الاستيعابية يرفع الصافي بسرعة.',
  },
  other: {
    sector: 'other',
    labelAr: 'نشاط تجاري عام',
    healthyGrossMarginPercent: 45,
    healthyNetMarginPercent: 15,
    healthyMarketingRatioPercent: 15,
    insightAr:
      'المعيار الصحي للمتاجر المتوازنة يتطلب تغطية تكلفة المنتج والإعلان مع هامش صافي لا يقل عن 15%.',
  },
};

export interface BenchmarkMetricComparison {
  id: 'gross_margin' | 'net_margin' | 'marketing_ratio';
  labelAr: string;
  storeValue: number | null;
  marketAverage: number;
  delta: number | null;
  isHigherBetter: boolean;
  isHealthy: boolean | null;
  isEstimate: boolean;
  verdictAr: string;
}

export interface IndustryBenchmarkReport {
  profile: SectorBenchmarkProfile;
  metrics: BenchmarkMetricComparison[];
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function compareStoreToIndustryBenchmark(
  answers: NisabDiagnosticAnswers,
  analysis: NisabAnalysisResult
): IndustryBenchmarkReport {
  const profile =
    SECTOR_BENCHMARKS[answers.q1BusinessProfile.sector] ?? SECTOR_BENCHMARKS.other;

  const grossFact = analysis.financialSnapshot.calculatedFacts.find(
    (f) => f.key === 'gross_margin_percent'
  );
  const grossEst = analysis.financialSnapshot.estimates.find(
    (e) => e.key === 'estimated_gross_margin_percent'
  );
  const storeGross = grossFact?.value ?? grossEst?.estimatedValue ?? null;
  const grossDelta =
    storeGross !== null ? round1(storeGross - profile.healthyGrossMarginPercent) : null;

  const opMarginFact = analysis.financialSnapshot.calculatedFacts.find(
    (f) => f.key === 'operating_margin_percent'
  );
  const opMarginEst = analysis.financialSnapshot.estimates.find(
    (e) => e.key === 'estimated_operating_net_profit'
  );
  const revenue = answers.q2SalesRevenue.monthlyRevenueSar;
  const storeNet =
    opMarginFact?.value ??
    (opMarginEst && revenue && revenue > 0
      ? round1((opMarginEst.estimatedValue / revenue) * 100)
      : null);
  const netDelta =
    storeNet !== null ? round1(storeNet - profile.healthyNetMarginPercent) : null;

  const marketingFact = analysis.financialSnapshot.calculatedFacts.find(
    (f) => f.key === 'marketing_spend_to_revenue_percent'
  );
  const adSpend = answers.q4OperatingExpenses.monthlyMarketingSpendSar;
  const storeMarketingRatio =
    marketingFact?.value ??
    (adSpend !== null && revenue !== null && revenue > 0
      ? round1((adSpend / revenue) * 100)
      : null);
  const marketingDelta =
    storeMarketingRatio !== null
      ? round1(storeMarketingRatio - profile.healthyMarketingRatioPercent)
      : null;

  const metrics: BenchmarkMetricComparison[] = [
    {
      id: 'gross_margin',
      labelAr: 'هامش الربح الإجمالي',
      storeValue: storeGross !== null ? round1(storeGross) : null,
      marketAverage: profile.healthyGrossMarginPercent,
      delta: grossDelta,
      isHigherBetter: true,
      isHealthy: grossDelta !== null ? grossDelta >= -3 : null,
      isEstimate: !grossFact && Boolean(grossEst),
      verdictAr:
        grossDelta === null
          ? 'غير متوفر — أدخل المبيعات وتكلفة المنتجات للمقارنة'
          : grossDelta >= 0
          ? `أعلى من متوسط السوق بـ ${grossDelta}+ نقطة مئوية`
          : `أقل من متوسط القطاع بـ ${Math.abs(grossDelta)} نقطة مئوية`,
    },
    {
      id: 'net_margin',
      labelAr: 'هامش صافي الربح التشغيلي',
      storeValue: storeNet !== null ? round1(storeNet) : null,
      marketAverage: profile.healthyNetMarginPercent,
      delta: netDelta,
      isHigherBetter: true,
      isHealthy: netDelta !== null ? netDelta >= -2 : null,
      isEstimate: !opMarginFact && Boolean(opMarginEst),
      verdictAr:
        netDelta === null
          ? 'غير متوفر — يتطلب المبيعات والتكلفة والمصاريف الثابتة'
          : netDelta >= 0
          ? `أداء قوي (${netDelta}+ نقطة فوق متوسط السوق)`
          : `فجوة ربحية (${Math.abs(netDelta)} نقطة دون متوسط القطاع)`,
    },
    {
      id: 'marketing_ratio',
      labelAr: 'نسبة التسويق من المبيعات',
      storeValue: storeMarketingRatio !== null ? round1(storeMarketingRatio) : null,
      marketAverage: profile.healthyMarketingRatioPercent,
      delta: marketingDelta,
      isHigherBetter: false,
      isHealthy: marketingDelta !== null ? marketingDelta <= 3 : null,
      isEstimate: false,
      verdictAr:
        marketingDelta === null
          ? 'غير متوفر — أدخل المبيعات وميزانية التسويق'
          : marketingDelta <= 0
          ? `كفاءة إنفاق عالية (أقل من سقف السوق بـ ${Math.abs(marketingDelta)}%)`
          : marketingDelta <= 3
          ? 'ضمن النطاق الصحي المعتاد للقطاع'
          : `إنفاق تسويقي مرتفع بـ ${marketingDelta}+ نقطة عن المتوسط`,
    },
  ];

  return { profile, metrics };
}

/**
 * Structured payload returned by Gemini Smart Data Import (/api/smart-import).
 * Nullable numbers strictly prevent fabricating absent fields.
 */
export interface SmartImportFlaggedField {
  fieldKey: string;
  labelAr: string;
  rawValue: unknown;
  reasonAr: string;
}

export interface SmartImportExtractedData {
  storeName: string | null;
  sector: BusinessSector | null;
  primaryChannel: SalesChannel | null;
  currencyCode?: string | null;
  averageSellingPriceSar: number | null;
  monthlyRevenueSar: number | null;
  monthlyOrdersCount: number | null;
  monthlyCogsSar: number | null;
  estimatedCogsPercent: number | null;
  monthlyFixedOpexSar: number | null;
  monthlyMarketingSpendSar: number | null;
  available90DayBudgetSar: number | null;
  cashRunwayMonths: number | null;
  unitPackagingCostSar: number | null;
  unitShippingCostSar: number | null;
  paymentFeePercent: number | null;
  returnRatePercent: number | null;
  extractionNotesAr: string;
  integrityWarningsAr?: string[];
  flaggedFields?: SmartImportFlaggedField[];
}

export function mergeSmartImportIntoAnswers(
  base: NisabDiagnosticAnswers,
  extracted: SmartImportExtractedData
): NisabDiagnosticAnswers {
  const nextCurrency = extracted.currencyCode ?? base.currencyCode;
  return {
    ...base,
    ...(nextCurrency ? { currencyCode: nextCurrency } : {}),
    q1BusinessProfile: {
      ...base.q1BusinessProfile,
      ...(nextCurrency ? { currencyCode: nextCurrency } : {}),
      storeName: extracted.storeName ?? base.q1BusinessProfile.storeName,
      sector: extracted.sector ?? base.q1BusinessProfile.sector,
      primaryChannel: extracted.primaryChannel ?? base.q1BusinessProfile.primaryChannel,
      averageSellingPriceSar:
        extracted.averageSellingPriceSar ?? base.q1BusinessProfile.averageSellingPriceSar,
    },
    q2SalesRevenue: {
      ...base.q2SalesRevenue,
      monthlyRevenueSar:
        extracted.monthlyRevenueSar ?? base.q2SalesRevenue.monthlyRevenueSar,
      monthlyOrdersCount:
        extracted.monthlyOrdersCount !== null
          ? Math.round(extracted.monthlyOrdersCount)
          : base.q2SalesRevenue.monthlyOrdersCount,
    },
    q3CogsPricing: {
      ...base.q3CogsPricing,
      monthlyCogsSar: extracted.monthlyCogsSar ?? base.q3CogsPricing.monthlyCogsSar,
      estimatedCogsPercent:
        extracted.monthlyCogsSar !== null
          ? null
          : extracted.estimatedCogsPercent ?? base.q3CogsPricing.estimatedCogsPercent,
      includesPackagingAndShippingInCost:
        extracted.unitPackagingCostSar !== null || extracted.unitShippingCostSar !== null
          ? 'yes'
          : base.q3CogsPricing.includesPackagingAndShippingInCost,
    },
    q4OperatingExpenses: {
      ...base.q4OperatingExpenses,
      monthlyFixedOpexSar:
        extracted.monthlyFixedOpexSar ?? base.q4OperatingExpenses.monthlyFixedOpexSar,
      monthlyMarketingSpendSar:
        extracted.monthlyMarketingSpendSar ??
        base.q4OperatingExpenses.monthlyMarketingSpendSar,
    },
    q6BudgetCapacity: {
      ...base.q6BudgetCapacity,
      available90DayBudgetSar:
        extracted.available90DayBudgetSar ??
        base.q6BudgetCapacity.available90DayBudgetSar,
      cashRunwayMonths:
        extracted.cashRunwayMonths ?? base.q6BudgetCapacity.cashRunwayMonths,
    },
  };
}
