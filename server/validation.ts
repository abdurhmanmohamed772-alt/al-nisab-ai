/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { parseStrictNumericInput, validateCurrencyCode } from '../src/core/nisab/dataIntegrity';
import { UnitEconomicsInput } from '../src/core/nisab/financialCalculator';
import {
  AccountingLevel,
  AutomationLevel,
  BusinessSector,
  CashflowClarity,
  ClarificationResolutionInput,
  CostInclusionScope,
  DigitalBudgetTier,
  GrowthBarrier,
  NisabDiagnosticAnswers,
  OperationsSystem,
  PricingMethod,
  PrimaryGoal,
  SalesChannel,
  SupportedCurrencyCode,
  TeamSizeOption,
  TrackingMethod,
  UnitPricingExample,
  ResolvedClarificationRecord,
} from '../src/core/nisab/types';

const SECTORS: ReadonlySet<BusinessSector> = new Set([
  'fashion_apparel',
  'electronics',
  'beauty_care',
  'food_beverage',
  'digital_products',
  'home_lifestyle',
  'services',
  'other',
]);

const CHANNELS: ReadonlySet<SalesChannel> = new Set([
  'social_dm',
  'marketplace',
  'standalone_store',
  'omnichannel',
]);

const STABILITY: ReadonlySet<NisabDiagnosticAnswers['q2SalesRevenue']['revenueStability']> =
  new Set(['volatile', 'seasonal', 'steady', 'unknown']);

const YES_PARTIAL_NO_UNKNOWN: ReadonlySet<'yes' | 'partial' | 'no' | 'unknown'> = new Set([
  'yes',
  'partial',
  'no',
  'unknown',
]);

const PRICING_METHODS: ReadonlySet<PricingMethod> = new Set([
  'cost_plus_margin',
  'value_and_margin',
  'competitor_matching',
  'intuitive_guess',
  'unknown',
]);

const TRACKS_ROI: ReadonlySet<'yes' | 'partial' | 'no'> = new Set([
  'yes',
  'partial',
  'no',
]);

const OPS_SYSTEMS: ReadonlySet<OperationsSystem> = new Set([
  'manual_chat',
  'spreadsheets',
  'ecommerce_platform',
  'integrated_erp',
]);

const ACCOUNTING_LEVELS: ReadonlySet<AccountingLevel> = new Set([
  'none',
  'basic_notes',
  'structured_sheets',
  'accounting_software',
]);

const AUTOMATION_LEVELS: ReadonlySet<AutomationLevel> = new Set([
  'manual',
  'semi_automated',
  'automated',
]);

const GOALS: ReadonlySet<PrimaryGoal> = new Set([
  'increase_net_profit',
  'fix_pricing_and_costs',
  'grow_sales',
  'automate_operations',
]);

const TEAM_SIZES: ReadonlySet<TeamSizeOption> = new Set([
  'solo',
  'two_to_three',
  'four_plus',
]);

const TRACKING_METHODS: ReadonlySet<TrackingMethod> = new Set([
  'paper_notebook',
  'mobile_notes',
  'excel_sheets',
  'accounting_system',
]);

const COST_INCLUSION_SCOPES: ReadonlySet<CostInclusionScope> = new Set([
  'goods_and_packaging_only',
  'includes_delivery',
  'includes_all_ads_and_waste',
  'unknown',
]);

const CASHFLOW_CLARITIES: ReadonlySet<CashflowClarity> = new Set([
  'knows_exact_net_profit',
  'rough_estimate',
  'good_sales_disappearing_cash',
]);

const GROWTH_BARRIERS: ReadonlySet<GrowthBarrier> = new Set([
  'lack_of_marketing_knowledge',
  'high_ad_costs',
  'no_time_manual_replies',
  'insufficient_working_capital',
]);

const DIGITAL_BUDGET_TIERS: ReadonlySet<DigitalBudgetTier> = new Set([
  'free_only',
  'under_30_usd',
  'between_30_100_usd',
  'over_100_usd',
]);

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function parseOptionalNonNegativeNumber(
  val: unknown,
  fieldLabel: string,
  maxAllowed = 1_000_000_000
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (val === null || val === undefined) {
    return { ok: true, value: null };
  }
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { ok: false, error: `قيمة "${fieldLabel}" يجب أن تكون رقماً صالحاً أو فارغة.` };
  }
  if (val < 0 || val > maxAllowed) {
    return {
      ok: false,
      error: `قيمة "${fieldLabel}" يجب أن تكون بين 0 و ${maxAllowed}.`,
    };
  }
  return { ok: true, value: Math.round(val * 100) / 100 };
}

function sanitizeOptionalText(val: unknown, maxLen = 120): string | undefined {
  if (typeof val !== 'string') return undefined;
  const cleaned = val.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, maxLen) : undefined;
}

function parseOptionalEnumArray<T extends string>(
  raw: unknown,
  allowed: ReadonlySet<T>,
  fieldLabelAr: string
): { ok: true; value: T[] | undefined } | { ok: false; error: string } {
  if (raw === undefined) {
    return { ok: true, value: undefined };
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: `يرجى اختيار قيمة واحدة على الأقل في "${fieldLabelAr}".` };
  }
  const deduped: T[] = [];
  for (const item of raw) {
    if (!allowed.has(item as T)) {
      return { ok: false, error: `إحدى القيم المحددة في "${fieldLabelAr}" غير صالحة.` };
    }
    if (!deduped.includes(item as T)) {
      deduped.push(item as T);
    }
  }
  return { ok: true, value: deduped };
}

export function validateDiagnosticAnswers(
  payload: unknown
): { ok: true; data: NisabDiagnosticAnswers } | { ok: false; error: string } {
  if (!isPlainObject(payload)) {
    return { ok: false, error: 'بيانات التشخيص يجب أن تكون كائناً منظماً.' };
  }

  const q1 = payload.q1BusinessProfile;
  const q2 = payload.q2SalesRevenue;
  const q3 = payload.q3CogsPricing;
  const q4 = payload.q4OperatingExpenses;
  const q5 = payload.q5OperationsManagement;
  const q6 = payload.q6BudgetCapacity;

  if (
    !isPlainObject(q1) ||
    !isPlainObject(q2) ||
    !isPlainObject(q3) ||
    !isPlainObject(q4) ||
    !isPlainObject(q5) ||
    !isPlainObject(q6)
  ) {
    return { ok: false, error: 'يجب إرسال جميع محاور الأسئلة الستة كاملة.' };
  }

  const rootCurrencyRaw = payload.currencyCode ?? q1.currencyCode;
  let validatedCurrencyCode: SupportedCurrencyCode | undefined;
  if (rootCurrencyRaw !== undefined && rootCurrencyRaw !== null && String(rootCurrencyRaw).trim() !== '') {
    const currCheck = validateCurrencyCode(rootCurrencyRaw);
    if (!currCheck.ok || !currCheck.normalizedCode) {
      return { ok: false, error: currCheck.warningAr ?? 'رمز العملة غير صالح.' };
    }
    validatedCurrencyCode = currCheck.normalizedCode;
  }

  if (!SECTORS.has(q1.sector as BusinessSector)) {
    return { ok: false, error: 'نوع النشاط التجاري غير صالح.' };
  }

  let parsedSalesChannels: SalesChannel[] | undefined;
  if (q1.salesChannels !== undefined) {
    if (!Array.isArray(q1.salesChannels) || q1.salesChannels.length === 0) {
      return { ok: false, error: 'يرجى اختيار قناة بيع واحدة على الأقل.' };
    }
    const deduped: SalesChannel[] = [];
    for (const ch of q1.salesChannels) {
      if (!CHANNELS.has(ch as SalesChannel)) {
        return { ok: false, error: 'إحدى قنوات البيع المحددة غير صالحة.' };
      }
      if (!deduped.includes(ch as SalesChannel)) {
        deduped.push(ch as SalesChannel);
      }
    }
    parsedSalesChannels = deduped;
  }

  const rawPrimaryChannel =
    q1.primaryChannel !== undefined
      ? q1.primaryChannel
      : parsedSalesChannels
        ? parsedSalesChannels.length > 1
          ? 'omnichannel'
          : parsedSalesChannels[0]
        : undefined;

  if (!CHANNELS.has(rawPrimaryChannel as SalesChannel)) {
    return { ok: false, error: 'قناة البيع الأساسية غير صالحة.' };
  }

  const avgOrderVal =
    q1.averageOrderValueSar !== undefined
      ? parseOptionalNonNegativeNumber(q1.averageOrderValueSar, 'متوسط قيمة الطلب (AOV)')
      : null;
  if (avgOrderVal && !avgOrderVal.ok) return avgOrderVal;

  const avgPrice =
    q1.averageSellingPriceSar !== undefined
      ? parseOptionalNonNegativeNumber(q1.averageSellingPriceSar, 'متوسط قيمة الطلب / سعر البيع')
      : { ok: true as const, value: avgOrderVal ? avgOrderVal.value : null };
  if (!avgPrice.ok) return avgPrice;

  const resolvedAvgOrderValue =
    avgOrderVal !== null ? avgOrderVal.value : avgPrice.value;
  const resolvedAvgSellingPrice =
    q1.averageSellingPriceSar !== undefined ? avgPrice.value : resolvedAvgOrderValue;

  const revenue = parseOptionalNonNegativeNumber(q2.monthlyRevenueSar, 'المبيعات الشهرية');
  if (!revenue.ok) return revenue;
  const orders = parseOptionalNonNegativeNumber(
    q2.monthlyOrdersCount,
    'عدد الطلبات الشهرية',
    10_000_000
  );
  if (!orders.ok) return orders;
  if (
    !STABILITY.has(
      q2.revenueStability as NisabDiagnosticAnswers['q2SalesRevenue']['revenueStability']
    )
  ) {
    return { ok: false, error: 'قيمة استقرار المبيعات غير صالحة.' };
  }

  const cogs = parseOptionalNonNegativeNumber(q3.monthlyCogsSar, 'تكلفة المنتجات الشهرية');
  if (!cogs.ok) return cogs;
  const cogsPct = parseOptionalNonNegativeNumber(
    q3.estimatedCogsPercent,
    'نسبة التكلفة التقديرية',
    100
  );
  if (!cogsPct.ok) return cogsPct;
  if (
    !YES_PARTIAL_NO_UNKNOWN.has(
      q3.includesPackagingAndShippingInCost as 'yes' | 'partial' | 'no' | 'unknown'
    )
  ) {
    return { ok: false, error: 'خيار شمول التغليف والشحن غير صالح.' };
  }
  if (!PRICING_METHODS.has(q3.pricingMethod as PricingMethod)) {
    return { ok: false, error: 'منهجية التسعير المختارة غير صالحة.' };
  }

  const fixedOpex = parseOptionalNonNegativeNumber(
    q4.monthlyFixedOpexSar,
    'المصاريف التشغيلية الثابتة'
  );
  if (!fixedOpex.ok) return fixedOpex;
  const adSpend = parseOptionalNonNegativeNumber(
    q4.monthlyMarketingSpendSar,
    'ميزانية التسويق الشهرية'
  );
  if (!adSpend.ok) return adSpend;
  if (!TRACKS_ROI.has(q4.tracksMarketingRoi as 'yes' | 'partial' | 'no')) {
    return { ok: false, error: 'قيمة تتبع عائد الإعلانات غير صالحة.' };
  }

  if (!OPS_SYSTEMS.has(q5.operationsSystem as OperationsSystem)) {
    return { ok: false, error: 'نظام إدارة المتجر غير صالح.' };
  }
  if (!ACCOUNTING_LEVELS.has(q5.accountingLevel as AccountingLevel)) {
    return { ok: false, error: 'مستوى التتبع المحاسبي غير صالح.' };
  }
  if (!AUTOMATION_LEVELS.has(q5.paymentAndShippingAutomation as AutomationLevel)) {
    return { ok: false, error: 'مستوى الأتمتة غير صالح.' };
  }

  const budget = parseOptionalNonNegativeNumber(
    q6.available90DayBudgetSar,
    'الميزانية المتاحة'
  );
  if (!budget.ok) return budget;
  const runway = parseOptionalNonNegativeNumber(
    q6.cashRunwayMonths,
    'أشهر الأمان النقدي',
    120
  );
  if (!runway.ok) return runway;
  if (!GOALS.has(q6.primaryGoal as PrimaryGoal)) {
    return { ok: false, error: 'الهدف الأساسي غير صالح.' };
  }

  // Optional Official NISAB 6-Question Extended Fields (Backward Compatible)
  if (q2.teamSize !== undefined && !TEAM_SIZES.has(q2.teamSize as TeamSizeOption)) {
    return { ok: false, error: 'حجم الفريق المحدد غير صالح.' };
  }
  if (
    q2.trackingMethod !== undefined &&
    !TRACKING_METHODS.has(q2.trackingMethod as TrackingMethod)
  ) {
    return { ok: false, error: 'طريقة تتبع الطلبات والمخزون غير صالحة.' };
  }

  let parsedUnitExample: UnitPricingExample | undefined;
  if (q3.unitExample !== undefined) {
    if (!isPlainObject(q3.unitExample)) {
      return { ok: false, error: 'مثال تسعير المنتج يجب أن يكون كائناً منظماً.' };
    }
    const uProd = parseOptionalNonNegativeNumber(q3.unitExample.productCostSar, 'تكلفة المنتج للمثال');
    if (!uProd.ok) return uProd;
    const uPkg = parseOptionalNonNegativeNumber(q3.unitExample.packagingCostSar, 'تكلفة التغليف للمثال');
    if (!uPkg.ok) return uPkg;
    const uDel = parseOptionalNonNegativeNumber(q3.unitExample.deliveryCostSar, 'تكلفة التوصيل للمثال');
    if (!uDel.ok) return uDel;
    const uSell = parseOptionalNonNegativeNumber(q3.unitExample.sellingPriceSar, 'سعر البيع للمثال');
    if (!uSell.ok) return uSell;
    let unitCurrency: SupportedCurrencyCode | undefined;
    if (
      q3.unitExample.currencyCode !== undefined &&
      q3.unitExample.currencyCode !== null &&
      String(q3.unitExample.currencyCode).trim() !== ''
    ) {
      const unitCurrCheck = validateCurrencyCode(q3.unitExample.currencyCode);
      if (!unitCurrCheck.ok || !unitCurrCheck.normalizedCode) {
        return { ok: false, error: unitCurrCheck.warningAr ?? 'عملة مثال التسعير غير صالحة.' };
      }
      unitCurrency = unitCurrCheck.normalizedCode;
    }
    parsedUnitExample = {
      productNameAr: sanitizeOptionalText(q3.unitExample.productNameAr, 80),
      productCostSar: uProd.value,
      packagingCostSar: uPkg.value,
      deliveryCostSar: uDel.value,
      sellingPriceSar: uSell.value,
      ...(unitCurrency ? { currencyCode: unitCurrency } : {}),
    };
  }

  if (
    q3.costInclusionScope !== undefined &&
    !COST_INCLUSION_SCOPES.has(q3.costInclusionScope as CostInclusionScope)
  ) {
    return { ok: false, error: 'نطاق شمول التكاليف في التسعير غير صالح.' };
  }

  if (
    q4.cashflowClarity !== undefined &&
    !CASHFLOW_CLARITIES.has(q4.cashflowClarity as CashflowClarity)
  ) {
    return { ok: false, error: 'حالة وضوح السيولة وصافي الربح غير صالحة.' };
  }

  if (
    q5.growthBarrier !== undefined &&
    !GROWTH_BARRIERS.has(q5.growthBarrier as GrowthBarrier)
  ) {
    return { ok: false, error: 'عقبة النمو الأساسية غير صالحة.' };
  }

  let parsedSecondaryBarriers: GrowthBarrier[] | undefined;
  if (q5.secondaryGrowthBarriers !== undefined) {
    if (!Array.isArray(q5.secondaryGrowthBarriers)) {
      return { ok: false, error: 'قائمة عقبات النمو الثانوية غير صالحة.' };
    }
    const validSecondary: GrowthBarrier[] = [];
    for (const b of q5.secondaryGrowthBarriers) {
      if (!GROWTH_BARRIERS.has(b as GrowthBarrier)) {
        return { ok: false, error: 'إحدى عقبات النمو الثانوية غير صالحة.' };
      }
      if (!validSecondary.includes(b as GrowthBarrier)) {
        validSecondary.push(b as GrowthBarrier);
      }
    }
    parsedSecondaryBarriers = validSecondary;
  }

  if (
    q6.monthlyToolsBudgetTier !== undefined &&
    !DIGITAL_BUDGET_TIERS.has(q6.monthlyToolsBudgetTier as DigitalBudgetTier)
  ) {
    return { ok: false, error: 'شريحة ميزانية الأدوات الرقمية غير صالحة.' };
  }

  const toolsUsd = parseOptionalNonNegativeNumber(
    q6.monthlyToolsBudgetUsd,
    'ميزانية الأدوات الرقمية الشهرية (بالدولار)',
    100_000
  );
  if (!toolsUsd.ok) return toolsUsd;

  const parsedSectors = parseOptionalEnumArray(q1.sectors, SECTORS, 'مجالات النشاط التجاري');
  if (!parsedSectors.ok) return parsedSectors;
  const parsedRevenueStabilities = parseOptionalEnumArray(
    q2.revenueStabilities,
    STABILITY,
    'استقرار المبيعات'
  );
  if (!parsedRevenueStabilities.ok) return parsedRevenueStabilities;
  const parsedTeamSizes = parseOptionalEnumArray(q2.teamSizes, TEAM_SIZES, 'حجم الفريق');
  if (!parsedTeamSizes.ok) return parsedTeamSizes;
  const parsedTrackingMethods = parseOptionalEnumArray(
    q2.trackingMethods,
    TRACKING_METHODS,
    'طرق تتبع الطلبات'
  );
  if (!parsedTrackingMethods.ok) return parsedTrackingMethods;
  const parsedPricingMethods = parseOptionalEnumArray(
    q3.pricingMethods,
    PRICING_METHODS,
    'طرق التسعير'
  );
  if (!parsedPricingMethods.ok) return parsedPricingMethods;
  const parsedCostInclusionScopes = parseOptionalEnumArray(
    q3.costInclusionScopes,
    COST_INCLUSION_SCOPES,
    'بنود التكاليف في التسعير'
  );
  if (!parsedCostInclusionScopes.ok) return parsedCostInclusionScopes;
  const parsedMarketingRoiOptions = parseOptionalEnumArray(
    q4.tracksMarketingRoiOptions,
    TRACKS_ROI,
    'تتبع عائد الإعلانات'
  );
  if (!parsedMarketingRoiOptions.ok) return parsedMarketingRoiOptions;
  const parsedCashflowClarities = parseOptionalEnumArray(
    q4.cashflowClarities,
    CASHFLOW_CLARITIES,
    'وضوح السيولة والربح'
  );
  if (!parsedCashflowClarities.ok) return parsedCashflowClarities;
  const parsedOperationsSystems = parseOptionalEnumArray(
    q5.operationsSystems,
    OPS_SYSTEMS,
    'أنظمة إدارة الطلبات'
  );
  if (!parsedOperationsSystems.ok) return parsedOperationsSystems;
  const parsedAccountingLevels = parseOptionalEnumArray(
    q5.accountingLevels,
    ACCOUNTING_LEVELS,
    'مستويات التتبع المحاسبي'
  );
  if (!parsedAccountingLevels.ok) return parsedAccountingLevels;
  const parsedAutomationLevels = parseOptionalEnumArray(
    q5.paymentAndShippingAutomations,
    AUTOMATION_LEVELS,
    'مستوى الأتمتة'
  );
  if (!parsedAutomationLevels.ok) return parsedAutomationLevels;
  const parsedPrimaryGoals = parseOptionalEnumArray(q6.primaryGoals, GOALS, 'أهداف المرحلة القادمة');
  if (!parsedPrimaryGoals.ok) return parsedPrimaryGoals;
  const parsedBudgetTiers = parseOptionalEnumArray(
    q6.monthlyToolsBudgetTiers,
    DIGITAL_BUDGET_TIERS,
    'شرائح الميزانية الرقمية'
  );
  if (!parsedBudgetTiers.ok) return parsedBudgetTiers;

  return {
    ok: true,
    data: {
      ...(validatedCurrencyCode ? { currencyCode: validatedCurrencyCode } : {}),
      q1BusinessProfile: {
        storeName: sanitizeOptionalText(q1.storeName, 100),
        sector: q1.sector as BusinessSector,
        ...(parsedSectors.value ? { sectors: parsedSectors.value } : {}),
        primaryChannel: rawPrimaryChannel as SalesChannel,
        ...(parsedSalesChannels ? { salesChannels: parsedSalesChannels } : {}),
        averageOrderValueSar: resolvedAvgOrderValue,
        averageSellingPriceSar: resolvedAvgSellingPrice,
        ...(validatedCurrencyCode ? { currencyCode: validatedCurrencyCode } : {}),
        ...(q1.businessModelNoteAr !== undefined
          ? { businessModelNoteAr: sanitizeOptionalText(q1.businessModelNoteAr, 250) }
          : {}),
        notes: sanitizeOptionalText(q1.notes, 400),
      },
      q2SalesRevenue: {
        monthlyRevenueSar: revenue.value,
        monthlyOrdersCount: orders.value !== null ? Math.round(orders.value) : null,
        revenueStability:
          q2.revenueStability as NisabDiagnosticAnswers['q2SalesRevenue']['revenueStability'],
        ...(parsedRevenueStabilities.value
          ? { revenueStabilities: parsedRevenueStabilities.value }
          : {}),
        ...(q2.teamSize !== undefined ? { teamSize: q2.teamSize as TeamSizeOption } : {}),
        ...(parsedTeamSizes.value ? { teamSizes: parsedTeamSizes.value } : {}),
        ...(q2.trackingMethod !== undefined
          ? { trackingMethod: q2.trackingMethod as TrackingMethod }
          : {}),
        ...(parsedTrackingMethods.value ? { trackingMethods: parsedTrackingMethods.value } : {}),
        notes: sanitizeOptionalText(q2.notes, 400),
      },
      q3CogsPricing: {
        monthlyCogsSar: cogs.value,
        estimatedCogsPercent: cogsPct.value,
        includesPackagingAndShippingInCost:
          q3.includesPackagingAndShippingInCost as 'yes' | 'partial' | 'no' | 'unknown',
        pricingMethod: q3.pricingMethod as PricingMethod,
        ...(parsedPricingMethods.value ? { pricingMethods: parsedPricingMethods.value } : {}),
        ...(parsedUnitExample !== undefined ? { unitExample: parsedUnitExample } : {}),
        ...(q3.costInclusionScope !== undefined
          ? { costInclusionScope: q3.costInclusionScope as CostInclusionScope }
          : {}),
        ...(parsedCostInclusionScopes.value
          ? { costInclusionScopes: parsedCostInclusionScopes.value }
          : {}),
        notes: sanitizeOptionalText(q3.notes, 400),
      },
      q4OperatingExpenses: {
        monthlyFixedOpexSar: fixedOpex.value,
        monthlyMarketingSpendSar: adSpend.value,
        tracksMarketingRoi: q4.tracksMarketingRoi as 'yes' | 'partial' | 'no',
        ...(parsedMarketingRoiOptions.value
          ? { tracksMarketingRoiOptions: parsedMarketingRoiOptions.value }
          : {}),
        ...(q4.cashflowClarity !== undefined
          ? { cashflowClarity: q4.cashflowClarity as CashflowClarity }
          : {}),
        ...(parsedCashflowClarities.value
          ? { cashflowClarities: parsedCashflowClarities.value }
          : {}),
        notes: sanitizeOptionalText(q4.notes, 400),
      },
      q5OperationsManagement: {
        operationsSystem: q5.operationsSystem as OperationsSystem,
        ...(parsedOperationsSystems.value
          ? { operationsSystems: parsedOperationsSystems.value }
          : {}),
        accountingLevel: q5.accountingLevel as AccountingLevel,
        ...(parsedAccountingLevels.value ? { accountingLevels: parsedAccountingLevels.value } : {}),
        paymentAndShippingAutomation: q5.paymentAndShippingAutomation as AutomationLevel,
        ...(parsedAutomationLevels.value
          ? { paymentAndShippingAutomations: parsedAutomationLevels.value }
          : {}),
        ...(q5.growthBarrier !== undefined
          ? { growthBarrier: q5.growthBarrier as GrowthBarrier }
          : {}),
        ...(parsedSecondaryBarriers !== undefined
          ? { secondaryGrowthBarriers: parsedSecondaryBarriers }
          : {}),
        notes: sanitizeOptionalText(q5.notes, 400),
      },
      q6BudgetCapacity: {
        available90DayBudgetSar: budget.value,
        cashRunwayMonths: runway.value,
        primaryGoal: q6.primaryGoal as PrimaryGoal,
        ...(parsedPrimaryGoals.value ? { primaryGoals: parsedPrimaryGoals.value } : {}),
        ...(q6.monthlyToolsBudgetTier !== undefined
          ? { monthlyToolsBudgetTier: q6.monthlyToolsBudgetTier as DigitalBudgetTier }
          : {}),
        ...(parsedBudgetTiers.value ? { monthlyToolsBudgetTiers: parsedBudgetTiers.value } : {}),
        ...(q6.monthlyToolsBudgetUsd !== undefined
          ? { monthlyToolsBudgetUsd: toolsUsd.value }
          : {}),
        notes: sanitizeOptionalText(q6.notes, 400),
      },
    },
  };
}

export function validateChatMessageInput(
  raw: unknown
): { ok: true; message: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'يجب أن تكون الرسالة نصاً صالحاً.' };
  }
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (cleaned.length === 0) {
    return { ok: false, error: 'لا يمكن إرسال رسالة فارغة.' };
  }
  if (cleaned.length > 3000) {
    return { ok: false, error: 'الرسالة طويلة جداً (الحد الأقصى 3000 حرف).' };
  }
  return { ok: true, message: cleaned };
}

export function validatePlanDaysInput(
  raw: unknown
): { ok: true; completedDays: number[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'قائمة الأيام المكتملة يجب أن تكون مصفوفة.' };
  }
  const uniqueDays = new Set<number>();
  for (const item of raw) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 1 || item > 7) {
      return { ok: false, error: 'أرقام الأيام يجب أن تكون أعداداً صحيحة بين 1 و 7.' };
    }
    uniqueDays.add(item);
  }
  return { ok: true, completedDays: Array.from(uniqueDays).sort((a, b) => a - b) };
}

export function validateDiagnosticDraftInput(
  stepIndex: unknown,
  answersPayload: unknown
): { ok: true; stepIndex: number; answers: NisabDiagnosticAnswers } | { ok: false; error: string } {
  if (typeof stepIndex !== 'number' || !Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex > 5) {
    return { ok: false, error: 'رقم الخطوة يجب أن يكون عدداً صحيحاً بين 0 و 5.' };
  }
  const validated = validateDiagnosticAnswers(answersPayload);
  if (!validated.ok) {
    return validated;
  }
  return {
    ok: true,
    stepIndex,
    answers: validated.data,
  };
}

export function validateClarificationResolutionPayload(
  raw: unknown
): { ok: true; data: ClarificationResolutionInput } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'بيانات تأكيد التوضيح يجب أن تكون كائناً منظماً.' };
  }
  const clarId = sanitizeOptionalText(raw.clarificationId, 100);
  if (!clarId) {
    return { ok: false, error: 'معرف التوضيح (clarificationId) مطلوب.' };
  }
  const action = raw.action;
  if (action !== 'confirm_as_is' && action !== 'correct' && action !== 'dismiss') {
    return { ok: false, error: 'إجراء التوضيح يجب أن يكون confirm_as_is أو correct أو dismiss.' };
  }
  let corrections: Record<string, unknown> | undefined;
  if (action === 'correct') {
    if (!isPlainObject(raw.corrections) || Object.keys(raw.corrections).length === 0) {
      return { ok: false, error: 'يجب إرسال القيم المصححة عند اختيار action=correct.' };
    }
    corrections = raw.corrections;
  }
  return {
    ok: true,
    data: {
      clarificationId: clarId,
      action,
      ...(corrections ? { corrections } : {}),
      ...(raw.noteAr !== undefined ? { noteAr: sanitizeOptionalText(raw.noteAr, 250) } : {}),
    },
  };
}

export function validateResolvedClarificationsArray(
  raw: unknown
): ResolvedClarificationRecord[] {
  if (!Array.isArray(raw)) return [];
  const valid: ResolvedClarificationRecord[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const clarificationId = sanitizeOptionalText(item.clarificationId, 100);
    const action = item.action;
    if (
      !clarificationId ||
      (action !== 'confirm_as_is' && action !== 'correct' && action !== 'dismiss')
    ) {
      continue;
    }
    valid.push({
      clarificationId,
      category:
        typeof item.category === 'string'
          ? (item.category as ResolvedClarificationRecord['category'])
          : 'contradictory_answers',
      action,
      originalInputs: isPlainObject(item.originalInputs) ? item.originalInputs : {},
      confirmedOrCorrectedValues: isPlainObject(item.confirmedOrCorrectedValues)
        ? item.confirmedOrCorrectedValues
        : {},
      confirmationStatus:
        item.confirmationStatus === 'corrected_and_confirmed' ||
        item.confirmationStatus === 'confirmed' ||
        item.confirmationStatus === 'rejected'
          ? item.confirmationStatus
          : action === 'correct'
            ? 'corrected_and_confirmed'
            : 'confirmed',
      resolvedAt:
        typeof item.resolvedAt === 'string' && item.resolvedAt.trim()
          ? item.resolvedAt.trim()
          : new Date().toISOString(),
      ...(typeof item.noteAr === 'string' && item.noteAr.trim()
        ? { noteAr: sanitizeOptionalText(item.noteAr, 250) }
        : {}),
    });
    if (valid.length >= 25) break;
  }
  return valid;
}

export function validateWizardStepAnalyzePayload(raw: unknown):
  | {
      ok: true;
      stepIndex: number;
      answers: NisabDiagnosticAnswers;
      stepNoteAr?: string;
      resolvedClarifications: ResolvedClarificationRecord[];
    }
  | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'بيانات تحليل الخطوة غير صالحة.' };
  }
  const draftCheck = validateDiagnosticDraftInput(raw.stepIndex, raw.answers);
  if (!draftCheck.ok) {
    return draftCheck;
  }
  let stepNoteAr: string | undefined;
  if (raw.stepNoteAr !== undefined && raw.stepNoteAr !== null) {
    if (typeof raw.stepNoteAr !== 'string') {
      return { ok: false, error: 'الملاحظة النصية للخطوة يجب أن تكون نصاً صالحاً.' };
    }
    const cleaned = raw.stepNoteAr.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    if (cleaned.length > 1000) {
      return { ok: false, error: 'النص المضاف طويل جداً (الحد الأقصى 1000 حرف).' };
    }
    if (cleaned.length > 0) {
      stepNoteAr = cleaned;
    }
  }
  return {
    ok: true,
    stepIndex: draftCheck.stepIndex,
    answers: draftCheck.answers,
    ...(stepNoteAr ? { stepNoteAr } : {}),
    resolvedClarifications: validateResolvedClarificationsArray(raw.resolvedClarifications),
  };
}

export function validateOptionalUnitEconomicsInput(
  raw: unknown,
  fallbackCurrencyCode?: string
): { ok: true; unitInput: UnitEconomicsInput | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, unitInput: null };
  }
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'بيانات حاسبة التكلفة والتسعير غير صالحة.' };
  }

  let currencyCode = fallbackCurrencyCode ?? 'SAR';
  if (raw.currencyCode !== undefined && raw.currencyCode !== null && String(raw.currencyCode).trim() !== '') {
    const currCheck = validateCurrencyCode(raw.currencyCode);
    if (!currCheck.ok || !currCheck.normalizedCode) {
      return { ok: false, error: currCheck.warningAr ?? 'رمز العملة في الحاسبة غير صالح.' };
    }
    currencyCode = currCheck.normalizedCode;
  }

  const parseField = (
    val: unknown,
    labelAr: string,
    opts: { allowZero?: boolean; maxAllowed?: number; strictLessThan?: number } = {}
  ): { ok: true; value: number | null } | { ok: false; error: string } => {
    if (val === undefined || val === null || val === '') {
      return { ok: true, value: null };
    }
    const parsed = parseStrictNumericInput(val, {
      fieldLabelAr: labelAr,
      allowZero: opts.allowZero ?? true,
      allowNegative: false,
      maxAllowed: opts.maxAllowed,
    });
    if (!parsed.ok) {
      return { ok: false, error: parsed.errorMessageAr ?? `قيمة "${labelAr}" غير صالحة.` };
    }
    if (
      opts.strictLessThan !== undefined &&
      parsed.value !== null &&
      parsed.value >= opts.strictLessThan
    ) {
      return {
        ok: false,
        error: `يجب أن تكون قيمة "${labelAr}" أقل من ${opts.strictLessThan}%.`,
      };
    }
    return { ok: true, value: parsed.value };
  };

  const sellingPrice = parseField(raw.sellingPriceSar, 'سعر البيع الحالي للوحدة', { allowZero: false });
  if (!sellingPrice.ok) return sellingPrice;

  const productCost = parseField(raw.productCostSar, 'تكلفة شراء/تصنيع المنتج');
  if (!productCost.ok) return productCost;

  const packagingCost = parseField(raw.packagingCostSar, 'تكلفة التغليف والتجهيز');
  if (!packagingCost.ok) return packagingCost;

  const shippingCost = parseField(raw.shippingCostSar, 'تكلفة الشحن / التوصيل');
  if (!shippingCost.ok) return shippingCost;

  const paymentFeePct = parseField(raw.paymentFeePercent, 'نسبة العمولة / الدفع (%)', {
    maxAllowed: 100,
  });
  if (!paymentFeePct.ok) return paymentFeePct;

  const paymentFixedFee = parseField(raw.paymentFixedFeeSar, 'عمولة ثابتة للطلب');
  if (!paymentFixedFee.ok) return paymentFixedFee;

  const adCost = parseField(raw.adCostPerSaleSar, 'تكلفة الإعلان للطلب');
  if (!adCost.ok) return adCost;

  const otherCosts = parseField(raw.otherCostsSar, 'التكاليف الأخرى المنطبقة');
  if (!otherCosts.ok) return otherCosts;

  const returnRatePct = parseField(raw.returnRatePercent, 'نسبة المرتجعات (%)', {
    maxAllowed: 100,
  });
  if (!returnRatePct.ok) return returnRatePct;

  const returnCost = parseField(raw.returnHandlingCostPerReturnSar, 'تكلفة المرتجع الواحد');
  if (!returnCost.ok) return returnCost;

  const monthlyFixedOpex = parseField(raw.monthlyFixedOpexSar, 'المصاريف التشغيلية الثابتة الشهرية');
  if (!monthlyFixedOpex.ok) return monthlyFixedOpex;

  const targetMargin = parseField(raw.targetContributionMarginPercent, 'هامش الربح المستهدف (%)', {
    allowZero: false,
    strictLessThan: 100,
  });
  if (!targetMargin.ok) return targetMargin;

  return {
    ok: true,
    unitInput: {
      currencyCode,
      sellingPriceSar: sellingPrice.value,
      productCostSar: productCost.value,
      packagingCostSar: packagingCost.value,
      shippingCostSar: shippingCost.value,
      paymentFeePercent: paymentFeePct.value,
      paymentFixedFeeSar: paymentFixedFee.value,
      adCostPerSaleSar: adCost.value,
      otherCostsSar: otherCosts.value,
      returnRatePercent: returnRatePct.value,
      returnHandlingCostPerReturnSar: returnCost.value,
      monthlyFixedOpexSar: monthlyFixedOpex.value,
      targetContributionMarginPercent: targetMargin.value,
      allowCostExceedingPriceConfirmed: raw.allowCostExceedingPriceConfirmed === true,
      allowOutlierConfirmed: raw.allowOutlierConfirmed === true,
    },
  };
}



