/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AffectedCalculationArea,
  ClarificationRequestItem,
  ClarificationResolutionInput,
  DataIntegrityReport,
  FieldConfirmationStatus,
  FieldSourceType,
  FieldValidationStatus,
  IntegrityReportSections,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  ResolvedClarificationRecord,
  SupportedCurrencyCode,
  UnitPricingExample,
  VerifiedFieldRecord,
} from './types';

export const SUPPORTED_CURRENCIES: Record<
  SupportedCurrencyCode,
  { code: SupportedCurrencyCode; labelAr: string; symbolAr: string }
> = {
  SAR: { code: 'SAR', labelAr: 'ريال سعودي', symbolAr: 'ر.س' },
  USD: { code: 'USD', labelAr: 'دولار أمريكي', symbolAr: '$' },
  AED: { code: 'AED', labelAr: 'درهم إماراتي', symbolAr: 'د.إ' },
  KWD: { code: 'KWD', labelAr: 'دينار كويتي', symbolAr: 'د.ك' },
  QAR: { code: 'QAR', labelAr: 'ريال قطري', symbolAr: 'ر.ق' },
  BHD: { code: 'BHD', labelAr: 'دينار بحريني', symbolAr: 'د.ب' },
  OMR: { code: 'OMR', labelAr: 'ريال عماني', symbolAr: 'ر.ع' },
  EGP: { code: 'EGP', labelAr: 'جنيه مصري', symbolAr: 'ج.م' },
};

const CURRENCY_ALIAS_MAP: Record<string, SupportedCurrencyCode> = {
  SAR: 'SAR',
  'ر.س': 'SAR',
  رس: 'SAR',
  ريال: 'SAR',
  'ريال سعودي': 'SAR',
  USD: 'USD',
  $: 'USD',
  دولار: 'USD',
  'دولار أمريكي': 'USD',
  AED: 'AED',
  'د.إ': 'AED',
  درهم: 'AED',
  'درهم إماراتي': 'AED',
  KWD: 'KWD',
  'د.ك': 'KWD',
  'دينار كويتي': 'KWD',
  QAR: 'QAR',
  'ر.ق': 'QAR',
  'ريال قطري': 'QAR',
  BHD: 'BHD',
  'د.ب': 'BHD',
  'دينار بحريني': 'BHD',
  OMR: 'OMR',
  'ر.ع': 'OMR',
  'ريال عماني': 'OMR',
  EGP: 'EGP',
  'ج.م': 'EGP',
  جنيه: 'EGP',
  'جنيه مصري': 'EGP',
};

const AMBIGUOUS_CURRENCY_TOKENS = new Set(['دينار', 'دولارات', 'عملة', 'د.']);

export interface StrictNumericParseResult {
  isEmpty: boolean;
  ok: boolean;
  value: number | null;
  rawInput: unknown;
  errorType:
    | 'none'
    | 'non_numeric'
    | 'negative_value'
    | 'out_of_range'
    | 'non_integer';
  errorMessageAr: string | null;
}

function normalizeArabicDigits(text: string): string {
  const eastern = '٠١٢٣٤٥٦٧٨٩';
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  return text
    .replace(/[٠-٩]/g, (d) => String(eastern.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(persian.indexOf(d)))
    .replace(/٬|,/g, '')
    .replace(/٫/g, '.')
    .trim();
}

/**
 * Strictly parses a raw numeric field without ever guessing, mutating, or silently clamping.
 */
export function parseStrictNumericInput(
  raw: unknown,
  options: {
    fieldLabelAr: string;
    allowZero?: boolean;
    allowNegative?: boolean;
    integerOnly?: boolean;
    minAllowed?: number;
    maxAllowed?: number;
  }
): StrictNumericParseResult {
  const {
    fieldLabelAr,
    allowZero = true,
    allowNegative = false,
    integerOnly = false,
    minAllowed,
    maxAllowed,
  } = options;

  if (raw === null || raw === undefined) {
    return {
      isEmpty: true,
      ok: true,
      value: null,
      rawInput: raw,
      errorType: 'none',
      errorMessageAr: null,
    };
  }

  let parsed: number;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return {
        isEmpty: false,
        ok: false,
        value: null,
        rawInput: raw,
        errorType: 'non_numeric',
        errorMessageAr: `قيمة "${fieldLabelAr}" غير صالحة حسابياً.`,
      };
    }
    parsed = raw;
  } else if (typeof raw === 'string') {
    const cleaned = normalizeArabicDigits(raw);
    if (cleaned.length === 0) {
      return {
        isEmpty: true,
        ok: true,
        value: null,
        rawInput: raw,
        errorType: 'none',
        errorMessageAr: null,
      };
    }
    if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(cleaned)) {
      return {
        isEmpty: false,
        ok: false,
        value: null,
        rawInput: raw,
        errorType: 'non_numeric',
        errorMessageAr: `حقل "${fieldLabelAr}" يجب أن يكون رقماً صالحاً فقط؛ تم رفض القيمة غير الرقمية ("${raw}").`,
      };
    }
    parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) {
      return {
        isEmpty: false,
        ok: false,
        value: null,
        rawInput: raw,
        errorType: 'non_numeric',
        errorMessageAr: `قيمة "${fieldLabelAr}" غير رقمية أو تتجاوز الحد الحسابي.`,
      };
    }
  } else {
    return {
      isEmpty: false,
      ok: false,
      value: null,
      rawInput: raw,
      errorType: 'non_numeric',
      errorMessageAr: `نوع البيانات المدخل في "${fieldLabelAr}" غير صالح (متوقع رقم).`,
    };
  }

  if (!allowNegative && parsed < 0) {
    return {
      isEmpty: false,
      ok: false,
      value: null,
      rawInput: raw,
      errorType: 'negative_value',
      errorMessageAr: `لا يمكن أن تكون قيمة "${fieldLabelAr}" سالبة (${parsed}). يرجى تصحيح الرقم.`,
    };
  }

  if (!allowZero && parsed === 0) {
    return {
      isEmpty: false,
      ok: false,
      value: null,
      rawInput: raw,
      errorType: 'out_of_range',
      errorMessageAr: `يجب أن تكون قيمة "${fieldLabelAr}" أكبر من الصفر.`,
    };
  }

  if (integerOnly && !Number.isInteger(parsed)) {
    return {
      isEmpty: false,
      ok: false,
      value: null,
      rawInput: raw,
      errorType: 'non_integer',
      errorMessageAr: `حقل "${fieldLabelAr}" يجب أن يكون عدداً صحيحاً دون كسور.`,
    };
  }

  if (minAllowed !== undefined && parsed < minAllowed) {
    return {
      isEmpty: false,
      ok: false,
      value: null,
      rawInput: raw,
      errorType: 'out_of_range',
      errorMessageAr: `قيمة "${fieldLabelAr}" (${parsed}) أقل من الحد المسموح (${minAllowed}).`,
    };
  }

  if (maxAllowed !== undefined && parsed > maxAllowed) {
    return {
      isEmpty: false,
      ok: false,
      value: null,
      rawInput: raw,
      errorType: 'out_of_range',
      errorMessageAr: `قيمة "${fieldLabelAr}" (${parsed}) تتجاوز الحد الأقصى المسموح (${maxAllowed})؛ لم يتم تعديل الرقم تلقائياً.`,
    };
  }

  return {
    isEmpty: false,
    ok: true,
    value: Math.round(parsed * 100) / 100,
    rawInput: raw,
    errorType: 'none',
    errorMessageAr: null,
  };
}

export interface CurrencyValidationResult {
  ok: boolean;
  normalizedCode: SupportedCurrencyCode | null;
  status: FieldValidationStatus;
  rawInput: unknown;
  warningAr: string | null;
}

/**
 * Validates currency codes & symbols strictly.
 * Ambiguous tokens ("دينار" without country) or unknown codes ("XYZ") are flagged and NOT guessed.
 */
export function validateCurrencyCode(rawCurrency?: unknown): CurrencyValidationResult {
  if (rawCurrency === undefined || rawCurrency === null || String(rawCurrency).trim() === '') {
    return {
      ok: true,
      normalizedCode: 'SAR',
      status: 'validated',
      rawInput: rawCurrency ?? 'SAR',
      warningAr: null,
    };
  }

  if (typeof rawCurrency !== 'string') {
    return {
      ok: false,
      normalizedCode: null,
      status: 'unverified',
      rawInput: rawCurrency,
      warningAr: 'رمز العملة يجب أن يكون نصاً قياسياً (مثل SAR أو USD أو AED).',
    };
  }

  const trimmed = rawCurrency.trim();
  const upper = trimmed.toUpperCase();

  if (upper in SUPPORTED_CURRENCIES) {
    return {
      ok: true,
      normalizedCode: upper as SupportedCurrencyCode,
      status: 'validated',
      rawInput: rawCurrency,
      warningAr: null,
    };
  }

  const mapped = CURRENCY_ALIAS_MAP[trimmed] ?? CURRENCY_ALIAS_MAP[upper];
  if (mapped) {
    return {
      ok: true,
      normalizedCode: mapped,
      status: 'validated',
      rawInput: rawCurrency,
      warningAr: null,
    };
  }

  if (AMBIGUOUS_CURRENCY_TOKENS.has(trimmed)) {
    return {
      ok: false,
      normalizedCode: null,
      status: 'unverified',
      rawInput: rawCurrency,
      warningAr: `العملة "${trimmed}" غامضة؛ يرجى تحديد رمز العملة الدقيق (مثل KWD أو BHD أو SAR أو USD) قبل الحساب.`,
    };
  }

  return {
    ok: false,
    normalizedCode: null,
    status: 'unverified',
    rawInput: rawCurrency,
    warningAr: `رمز العملة "${trimmed}" غير مدعوم أو غير صالح. العملات المدعومة: ${Object.keys(SUPPORTED_CURRENCIES).join('، ')}.`,
  };
}

export interface UnitPricingIntegrityCheck {
  okToCalculate: boolean;
  status: 'valid' | 'missing_fields' | 'paused_pending_confirmation' | 'invalid_input';
  currencyCheck: CurrencyValidationResult;
  missingFieldsAr: string[];
  errorsAr: string[];
  warningsAr: string[];
  clarificationRequired: ClarificationRequestItem | null;
}

export const UNIT_SUSPICIOUS_MAX_SAR = 50_000;
export const MONTHLY_REVENUE_SUSPICIOUS_MAX_SAR = 50_000_000;
export const MONTHLY_ORDERS_SUSPICIOUS_MAX = 500_000;
export const CASH_RUNWAY_SUSPICIOUS_MAX_MONTHS = 60;
export const TOOLS_BUDGET_USD_SUSPICIOUS_MAX = 10_000;

/**
 * Validates unit pricing inputs for both Unit Economics and BEFORE/AFTER calculators.
 * - Never substitutes missing delivery/packaging with 0.
 * - Never ignores negative/non-numeric/unsupported currency inputs.
 * - Pauses calculation when productCost > sellingPrice or knownDirectCost > sellingPrice
 *   or extremely large outliers exist, unless explicitly confirmed by the user.
 */
export function validateUnitPricingIntegrity(params: {
  unitExample?: Omit<
    Partial<UnitPricingExample>,
    'productCostSar' | 'packagingCostSar' | 'deliveryCostSar' | 'sellingPriceSar' | 'currencyCode'
  > & {
    productCostSar?: unknown;
    packagingCostSar?: unknown;
    deliveryCostSar?: unknown;
    sellingPriceSar?: unknown;
    currencyCode?: unknown;
  };
  confirmedClarificationIds?: string[];
  allowCostExceedingPriceConfirmed?: boolean;
  allowOutlierConfirmed?: boolean;
  requireAllDirectCosts?: boolean;
}): UnitPricingIntegrityCheck {
  const unit = params.unitExample;
  const confirmedSet = new Set(params.confirmedClarificationIds ?? []);
  const missingFieldsAr: string[] = [];
  const errorsAr: string[] = [];
  const warningsAr: string[] = [];

  const currencyCheck = validateCurrencyCode(unit?.currencyCode);
  if (!currencyCheck.ok && currencyCheck.warningAr) {
    errorsAr.push(currencyCheck.warningAr);
  }

  const prod = parseStrictNumericInput(unit?.productCostSar, {
    fieldLabelAr: 'التكلفة المباشرة للمنتج',
  });
  const pkg = parseStrictNumericInput(unit?.packagingCostSar, {
    fieldLabelAr: 'تكلفة التغليف',
  });
  const del = parseStrictNumericInput(unit?.deliveryCostSar, {
    fieldLabelAr: 'تكلفة التوصيل',
  });
  const sell = parseStrictNumericInput(unit?.sellingPriceSar, {
    fieldLabelAr: 'سعر البيع الحالي',
    allowZero: false,
  });

  for (const res of [prod, pkg, del, sell]) {
    if (!res.ok && res.errorMessageAr) {
      errorsAr.push(res.errorMessageAr);
    }
  }

  if (errorsAr.length > 0) {
    return {
      okToCalculate: false,
      status: 'invalid_input',
      currencyCheck,
      missingFieldsAr,
      errorsAr,
      warningsAr,
      clarificationRequired: {
        id: 'clarify_unit_invalid_input',
        category: prod.errorType === 'non_numeric' || sell.errorType === 'non_numeric'
          ? 'non_numeric_input'
          : !currencyCheck.ok
          ? 'invalid_or_ambiguous_currency'
          : 'negative_or_invalid_value',
        severity: 'blocking',
        fieldKeys: ['q3CogsPricing.unitExample'],
        affectedCalculations: ['unit_economics', 'before_after_pricing'],
        originalInputs: {
          currencyCode: unit?.currencyCode ?? null,
          productCostSar: unit?.productCostSar ?? null,
          packagingCostSar: unit?.packagingCostSar ?? null,
          deliveryCostSar: unit?.deliveryCostSar ?? null,
          sellingPriceSar: unit?.sellingPriceSar ?? null,
        },
        issueExplanationAr: errorsAr.join(' '),
        clarificationQuestionAr: 'يرجى تصحيح القيم غير الصالحة أو العملة قبل احتساب تسعير الوحدة.',
        suggestedCorrectionHintAr: 'أدخل أرقاماً موجبة فقط بالعملة المعتمدة.',
        canConfirmAsIs: false,
        askedCount: 1,
        status: 'pending',
      },
    };
  }

  if (prod.isEmpty) missingFieldsAr.push('التكلفة المباشرة للمنتج');
  if (pkg.isEmpty) missingFieldsAr.push('تكلفة التغليف');
  if (del.isEmpty) missingFieldsAr.push('تكلفة التوصيل');
  if (sell.isEmpty) missingFieldsAr.push('سعر البيع الحالي');

  if (params.requireAllDirectCosts !== false && missingFieldsAr.length > 0) {
    return {
      okToCalculate: false,
      status: 'missing_fields',
      currencyCheck,
      missingFieldsAr,
      errorsAr,
      warningsAr: [
        `تنبيه بيانات ناقصة: لا تُفترض القيم المفقودة (${missingFieldsAr.join('، ')}) بصفر مطلقاً.`,
      ],
      clarificationRequired: {
        id: 'clarify_unit_missing_direct_costs',
        category: 'missing_critical_cost',
        severity: 'blocking',
        fieldKeys: missingFieldsAr,
        affectedCalculations: ['unit_economics', 'before_after_pricing'],
        originalInputs: {
          productCostSar: prod.value,
          packagingCostSar: pkg.value,
          deliveryCostSar: del.value,
          sellingPriceSar: sell.value,
        },
        issueExplanationAr: `توجد بنود تكلفة أساسية غير مدخلة (${missingFieldsAr.join('، ')}) ولا يمكن افتراضها صفراً.`,
        clarificationQuestionAr: `كم تبلغ ${missingFieldsAr.join(' و ')} لهذا المنتج؟ (أدخل 0 صراحةً فقط إذا كنت لا تتحملها فعلياً).`,
        suggestedCorrectionHintAr: 'أدخل 0 فقط إذا كان البند مجانياً فعلاً، أو أدخل التكلفة الحقيقية.',
        canConfirmAsIs: false,
        askedCount: 1,
        status: 'pending',
      },
    };
  }

  // Extremely large unit numbers check (requires confirmation)
  const outlierConfirmed =
    Boolean(params.allowOutlierConfirmed) || confirmedSet.has('clarify_unit_extreme_value');
  const maxUnitVal = Math.max(
    prod.value ?? 0,
    pkg.value ?? 0,
    del.value ?? 0,
    sell.value ?? 0
  );
  if (maxUnitVal > UNIT_SUSPICIOUS_MAX_SAR && !outlierConfirmed) {
    const clarification: ClarificationRequestItem = {
      id: 'clarify_unit_extreme_value',
      category: 'extremely_large_value',
      severity: 'blocking',
      fieldKeys: [
        'q3CogsPricing.unitExample.productCostSar',
        'q3CogsPricing.unitExample.sellingPriceSar',
      ],
      affectedCalculations: ['unit_economics', 'before_after_pricing'],
      originalInputs: {
        productCostSar: prod.value,
        packagingCostSar: pkg.value,
        deliveryCostSar: del.value,
        sellingPriceSar: sell.value,
      },
      issueExplanationAr: `تظهر قيمة مرتفعة جداً للوحدة الواحدة (${maxUnitVal}) تتجاوز الحد المعتاد (${UNIT_SUSPICIOUS_MAX_SAR})؛ أوقف نِصاب الحساب مؤقتاً للتحقق من عدم وجود صفر إضافي بالخطأ.`,
      clarificationQuestionAr: `هل الرقم (${maxUnitVal}) هو تكلفة/سعر القطعة الواحدة فعلاً أم أنه إجمالي دفعة/شهرية وتحتاج إلى تعديله؟`,
      suggestedCorrectionHintAr: 'أكّد الرقم كما هو إذا كان متجرك يبيع منتجات فاخرة عالية السعر، أو صحّحه لسعر القطعة الواحدة.',
      canConfirmAsIs: true,
      askedCount: 1,
      status: 'pending',
    };
    return {
      okToCalculate: false,
      status: 'paused_pending_confirmation',
      currencyCheck,
      missingFieldsAr,
      errorsAr,
      warningsAr: [clarification.issueExplanationAr],
      clarificationRequired: clarification,
    };
  }

  // Cost exceeds selling price check (e.g. productCost=500 vs sellingPrice=50)
  const costExceedsConfirmed =
    Boolean(params.allowCostExceedingPriceConfirmed) ||
    confirmedSet.has('clarify_unit_cost_exceeds_price');

  if (prod.value !== null && sell.value !== null) {
    const knownDirect = (prod.value ?? 0) + (pkg.value ?? 0) + (del.value ?? 0);
    if ((prod.value > sell.value || knownDirect > sell.value) && !costExceedsConfirmed) {
      const clarification: ClarificationRequestItem = {
        id: 'clarify_unit_cost_exceeds_price',
        category: 'cost_exceeds_price',
        severity: 'blocking',
        fieldKeys: [
          'q3CogsPricing.unitExample.productCostSar',
          'q3CogsPricing.unitExample.sellingPriceSar',
        ],
        affectedCalculations: ['unit_economics', 'before_after_pricing'],
        originalInputs: {
          productCostSar: prod.value,
          packagingCostSar: pkg.value,
          deliveryCostSar: del.value,
          sellingPriceSar: sell.value,
          totalKnownDirectCostSar: Math.round(knownDirect * 100) / 100,
        },
        issueExplanationAr: `التكلفة المباشرة المدخلة (${Math.round(knownDirect * 100) / 100}${
          prod.value > sell.value ? ` — وتكلفة المنتج وحدها ${prod.value}` : ''
        }) أعلى من سعر البيع الحالي (${sell.value}). أوقف نِصاب التسعير مؤقتاً للتأكد من عدم تبديل الرقمين أو خطأ إدخال.`,
        clarificationQuestionAr: `هل فعلاً تبيع المنتج بـ (${sell.value}) وتكلفته (${prod.value}) أم تم عكس الخانتين أو كتابة رقم خاطئ؟`,
        suggestedCorrectionHintAr: 'صحّح تكلفة المنتج أو سعر البيع، أو أكّد إذا كنت تبيع حالياً بخسارة مقصودة لتصفية المخزون.',
        canConfirmAsIs: true,
        askedCount: 1,
        status: 'pending',
      };
      return {
        okToCalculate: false,
        status: 'paused_pending_confirmation',
        currencyCheck,
        missingFieldsAr,
        errorsAr,
        warningsAr: [clarification.issueExplanationAr],
        clarificationRequired: clarification,
      };
    }
  }

  return {
    okToCalculate: true,
    status: 'valid',
    currencyCheck,
    missingFieldsAr,
    errorsAr,
    warningsAr,
    clarificationRequired: null,
  };
}

export interface EvaluateIntegrityOptions {
  rawInputs?: Record<string, unknown>;
  source?: FieldSourceType;
  resolvedClarifications?: ResolvedClarificationRecord[];
  askedClarificationIds?: string[];
  allowConfirmedSuspiciousValues?: boolean;
}

/**
 * Evaluates full diagnostic integrity across all 6 answers, building:
 * - A per-field VerifiedFieldRecord ledger
 * - Blocking/warning ClarificationRequestItems (never duplicating already resolved/asked ones)
 * - Affected calculation areas to pause (`financial_pnl`, `unit_economics`, `before_after_pricing`, `average_order_value`, `evaluation_score`)
 */
export function evaluateDiagnosticIntegrity(
  answers: NisabDiagnosticAnswers,
  options: EvaluateIntegrityOptions = {}
): DataIntegrityReport {
  const now = new Date().toISOString();
  const source: FieldSourceType = options.source ?? 'user_form';
  const rawInputs = options.rawInputs ?? {};
  const resolvedList = options.resolvedClarifications ?? [];
  const resolvedIds = new Set(resolvedList.map((r) => r.clarificationId));
  const askedIds = new Set(options.askedClarificationIds ?? []);

  const fieldLedger: VerifiedFieldRecord[] = [];
  const pendingClarifications: ClarificationRequestItem[] = [];
  const pausedSet = new Set<AffectedCalculationArea>();
  const pausedReasonsAr: string[] = [];

  const getRawOrAnswer = (key: string, answerVal: unknown) =>
    key in rawInputs ? rawInputs[key] : answerVal;

  const isFieldCorrectedOrConfirmed = (fieldKey: string): ResolvedClarificationRecord | undefined =>
    resolvedList.find(
      (r) =>
        fieldKey in r.confirmedOrCorrectedValues ||
        r.clarificationId.includes(fieldKey.split('.').pop() ?? '__')
    );

  // 1. Currency Check
  const rawCurrency =
    rawInputs.currencyCode ??
    answers.currencyCode ??
    answers.q1BusinessProfile.currencyCode ??
    answers.q3CogsPricing.unitExample?.currencyCode;
  const currencyRes = validateCurrencyCode(rawCurrency);

  fieldLedger.push({
    fieldKey: 'currencyCode',
    labelAr: 'عملة التقرير المالي',
    originalInput: rawCurrency ?? 'SAR',
    normalizedValue: currencyRes.normalizedCode,
    confirmedValue: currencyRes.ok ? currencyRes.normalizedCode : null,
    dataType: 'currency',
    currencyCode: currencyRes.normalizedCode,
    validationStatus: currencyRes.status,
    confirmationStatus: currencyRes.ok ? 'confirmed' : 'rejected',
    source,
    issueReasonAr: currencyRes.warningAr,
    missingIndicator: false,
    updatedAt: now,
  });

  if (!currencyRes.ok && currencyRes.warningAr) {
    pausedSet.add('financial_pnl');
    pausedSet.add('unit_economics');
    pausedSet.add('before_after_pricing');
    pausedSet.add('evaluation_score');
    pausedReasonsAr.push(currencyRes.warningAr);

    if (!resolvedIds.has('clarify_currency_invalid')) {
      pendingClarifications.push({
        id: 'clarify_currency_invalid',
        category: 'invalid_or_ambiguous_currency',
        severity: 'blocking',
        fieldKeys: ['currencyCode'],
        affectedCalculations: ['financial_pnl', 'unit_economics', 'before_after_pricing', 'evaluation_score'],
        originalInputs: { currencyCode: rawCurrency ?? null },
        issueExplanationAr: currencyRes.warningAr,
        clarificationQuestionAr: 'ما رمز العملة المعتمد لأرقام متجرك؟ (مثل SAR أو USD أو AED أو KWD)',
        suggestedCorrectionHintAr: `العملات المدعومة: ${Object.keys(SUPPORTED_CURRENCIES).join('، ')}`,
        canConfirmAsIs: false,
        askedCount: askedIds.has('clarify_currency_invalid') ? 1 : 0,
        status: 'pending',
      });
    }
  }

  // Helper to inspect numeric fields
  const inspectNumericField = (params: {
    fieldKey: string;
    labelAr: string;
    answerVal: number | null | undefined;
    integerOnly?: boolean;
    maxHard?: number;
    suspiciousThreshold?: number;
    suspiciousClarificationId?: string;
    suspiciousQuestionAr?: string;
    affectedAreas: AffectedCalculationArea[];
  }): { validValue: number | null; status: FieldValidationStatus } => {
    const rawVal = getRawOrAnswer(params.fieldKey, params.answerVal);
    const parsed = parseStrictNumericInput(rawVal, {
      fieldLabelAr: params.labelAr,
      integerOnly: params.integerOnly,
      maxAllowed: params.maxHard,
    });

    const resolution = isFieldCorrectedOrConfirmed(params.fieldKey);
    let validationStatus: FieldValidationStatus = 'validated';
    let confirmationStatus: FieldConfirmationStatus = 'confirmed';
    let issueReasonAr: string | null = null;
    let missingIndicator = false;

    if (!parsed.ok) {
      validationStatus = 'unverified';
      confirmationStatus = 'rejected';
      issueReasonAr = parsed.errorMessageAr;
      for (const area of params.affectedAreas) pausedSet.add(area);
      if (parsed.errorMessageAr) pausedReasonsAr.push(parsed.errorMessageAr);

      const clarId = `clarify_invalid_${params.fieldKey.replace(/\./g, '_')}`;
      if (!resolvedIds.has(clarId)) {
        pendingClarifications.push({
          id: clarId,
          category:
            parsed.errorType === 'non_numeric'
              ? 'non_numeric_input'
              : 'negative_or_invalid_value',
          severity: 'blocking',
          fieldKeys: [params.fieldKey],
          affectedCalculations: params.affectedAreas,
          originalInputs: { [params.fieldKey]: rawVal },
          issueExplanationAr: parsed.errorMessageAr ?? `قيمة غير صالحة في "${params.labelAr}".`,
          clarificationQuestionAr: `يرجى إدخال رقم صحيح وموجب لحقل "${params.labelAr}".`,
          suggestedCorrectionHintAr: 'تجنب النصوص والأرقام السالبة.',
          canConfirmAsIs: false,
          askedCount: askedIds.has(clarId) ? 1 : 0,
          status: 'pending',
        });
      }
    } else if (parsed.isEmpty) {
      validationStatus = 'missing';
      confirmationStatus = 'unconfirmed';
      missingIndicator = true;
    } else if (
      params.suspiciousThreshold !== undefined &&
      parsed.value !== null &&
      parsed.value > params.suspiciousThreshold &&
      !options.allowConfirmedSuspiciousValues &&
      !(params.suspiciousClarificationId && resolvedIds.has(params.suspiciousClarificationId))
    ) {
      validationStatus = 'requires_confirmation';
      confirmationStatus = 'pending_confirmation';
      issueReasonAr = `القيمة المدخلة في "${params.labelAr}" (${parsed.value}) كبيرة بشكل غير معتاد وتتطلب تأكيداً قبل اعتمادها.`;
      for (const area of params.affectedAreas) pausedSet.add(area);
      pausedReasonsAr.push(issueReasonAr);

      if (params.suspiciousClarificationId && !resolvedIds.has(params.suspiciousClarificationId)) {
        pendingClarifications.push({
          id: params.suspiciousClarificationId,
          category: 'extremely_large_value',
          severity: 'blocking',
          fieldKeys: [params.fieldKey],
          affectedCalculations: params.affectedAreas,
          originalInputs: { [params.fieldKey]: rawVal },
          issueExplanationAr: issueReasonAr,
          clarificationQuestionAr:
            params.suspiciousQuestionAr ??
            `هل قيمة "${params.labelAr}" (${parsed.value}) دقيقة بالفعل أم هناك صفر زائد؟`,
          suggestedCorrectionHintAr: 'أكّد القيمة كما هي إذا كانت صحيحة، أو أدخل الرقم المصحح.',
          canConfirmAsIs: true,
          askedCount: askedIds.has(params.suspiciousClarificationId) ? 1 : 0,
          status: 'pending',
        });
      }
    } else if (resolution) {
      confirmationStatus = resolution.confirmationStatus;
    }

    fieldLedger.push({
      fieldKey: params.fieldKey,
      labelAr: params.labelAr,
      originalInput: rawVal ?? null,
      normalizedValue: parsed.ok ? parsed.value : null,
      confirmedValue: validationStatus === 'validated' ? parsed.value : null,
      dataType: params.integerOnly ? 'integer' : 'number',
      currencyCode: currencyRes.normalizedCode,
      validationStatus,
      confirmationStatus,
      source: resolution ? 'user_correction' : source,
      issueReasonAr,
      missingIndicator,
      updatedAt: now,
    });

    return {
      validValue: validationStatus === 'validated' ? parsed.value : null,
      status: validationStatus,
    };
  };

  const declaredAovOrPrice =
    answers.q1BusinessProfile.averageOrderValueSar ??
    answers.q1BusinessProfile.averageSellingPriceSar;
  const avgPriceCheck = inspectNumericField({
    fieldKey: 'q1BusinessProfile.averageSellingPriceSar',
    labelAr: 'متوسط قيمة الطلب (AOV)',
    answerVal: declaredAovOrPrice,
    suspiciousThreshold: UNIT_SUSPICIOUS_MAX_SAR,
    suspiciousClarificationId: 'clarify_outlier_avg_price',
    affectedAreas: ['before_after_pricing'],
  });

  const revCheck = inspectNumericField({
    fieldKey: 'q2SalesRevenue.monthlyRevenueSar',
    labelAr: 'إجمالي المبيعات الشهرية',
    answerVal: answers.q2SalesRevenue.monthlyRevenueSar,
    suspiciousThreshold: MONTHLY_REVENUE_SUSPICIOUS_MAX_SAR,
    suspiciousClarificationId: 'clarify_outlier_monthly_revenue',
    affectedAreas: ['financial_pnl', 'average_order_value', 'evaluation_score'],
  });

  const ordersCheck = inspectNumericField({
    fieldKey: 'q2SalesRevenue.monthlyOrdersCount',
    labelAr: 'عدد الطلبات الشهرية',
    answerVal: answers.q2SalesRevenue.monthlyOrdersCount,
    integerOnly: true,
    suspiciousThreshold: MONTHLY_ORDERS_SUSPICIOUS_MAX,
    suspiciousClarificationId: 'clarify_outlier_monthly_orders',
    affectedAreas: ['average_order_value', 'evaluation_score'],
  });

  const cogsSarCheck = inspectNumericField({
    fieldKey: 'q3CogsPricing.monthlyCogsSar',
    labelAr: 'تكلفة البضاعة المباعة شهرياً',
    answerVal: answers.q3CogsPricing.monthlyCogsSar,
    suspiciousThreshold: MONTHLY_REVENUE_SUSPICIOUS_MAX_SAR,
    suspiciousClarificationId: 'clarify_outlier_monthly_cogs',
    affectedAreas: ['financial_pnl', 'evaluation_score'],
  });

  const cogsPctCheck = inspectNumericField({
    fieldKey: 'q3CogsPricing.estimatedCogsPercent',
    labelAr: 'نسبة التكلفة التقديرية (%)',
    answerVal: answers.q3CogsPricing.estimatedCogsPercent,
    maxHard: 100,
    affectedAreas: ['financial_pnl', 'evaluation_score'],
  });

  inspectNumericField({
    fieldKey: 'q4OperatingExpenses.monthlyFixedOpexSar',
    labelAr: 'المصاريف التشغيلية الثابتة الشهرية',
    answerVal: answers.q4OperatingExpenses.monthlyFixedOpexSar,
    suspiciousThreshold: MONTHLY_REVENUE_SUSPICIOUS_MAX_SAR,
    suspiciousClarificationId: 'clarify_outlier_fixed_opex',
    affectedAreas: ['financial_pnl', 'evaluation_score'],
  });

  inspectNumericField({
    fieldKey: 'q4OperatingExpenses.monthlyMarketingSpendSar',
    labelAr: 'ميزانية التسويق والإعلانات الشهرية',
    answerVal: answers.q4OperatingExpenses.monthlyMarketingSpendSar,
    suspiciousThreshold: MONTHLY_REVENUE_SUSPICIOUS_MAX_SAR,
    suspiciousClarificationId: 'clarify_outlier_ad_spend',
    affectedAreas: ['financial_pnl', 'evaluation_score'],
  });

  inspectNumericField({
    fieldKey: 'q6BudgetCapacity.available90DayBudgetSar',
    labelAr: 'ميزانية التحسين للـ 90 يوماً',
    answerVal: answers.q6BudgetCapacity.available90DayBudgetSar,
    suspiciousThreshold: MONTHLY_REVENUE_SUSPICIOUS_MAX_SAR,
    suspiciousClarificationId: 'clarify_outlier_budget_90d',
    affectedAreas: [],
  });

  inspectNumericField({
    fieldKey: 'q6BudgetCapacity.cashRunwayMonths',
    labelAr: 'أشهر الأمان النقدي',
    answerVal: answers.q6BudgetCapacity.cashRunwayMonths,
    maxHard: 120,
    suspiciousThreshold: CASH_RUNWAY_SUSPICIOUS_MAX_MONTHS,
    suspiciousClarificationId: 'clarify_outlier_cash_runway',
    affectedAreas: [],
  });

  inspectNumericField({
    fieldKey: 'q6BudgetCapacity.monthlyToolsBudgetUsd',
    labelAr: 'سقف الأدوات الشهرية (USD)',
    answerVal: answers.q6BudgetCapacity.monthlyToolsBudgetUsd,
    suspiciousThreshold: TOOLS_BUDGET_USD_SUSPICIOUS_MAX,
    suspiciousClarificationId: 'clarify_outlier_tools_usd',
    affectedAreas: [],
  });

  // Unit Example inspection
  const unit = answers.q3CogsPricing.unitExample;
  const hasAnyUnitRaw =
    unit !== undefined ||
    'q3CogsPricing.unitExample.productCostSar' in rawInputs ||
    'q3CogsPricing.unitExample.packagingCostSar' in rawInputs ||
    'q3CogsPricing.unitExample.deliveryCostSar' in rawInputs ||
    'q3CogsPricing.unitExample.sellingPriceSar' in rawInputs;

  if (hasAnyUnitRaw) {
    const unitCheck = validateUnitPricingIntegrity({
      unitExample: {
        ...unit,
        productCostSar: getRawOrAnswer(
          'q3CogsPricing.unitExample.productCostSar',
          unit?.productCostSar ?? null
        ),
        packagingCostSar: getRawOrAnswer(
          'q3CogsPricing.unitExample.packagingCostSar',
          unit?.packagingCostSar ?? null
        ),
        deliveryCostSar: getRawOrAnswer(
          'q3CogsPricing.unitExample.deliveryCostSar',
          unit?.deliveryCostSar ?? null
        ),
        sellingPriceSar: getRawOrAnswer(
          'q3CogsPricing.unitExample.sellingPriceSar',
          unit?.sellingPriceSar ?? null
        ),
        currencyCode:
          unit?.currencyCode ??
          (typeof rawCurrency === 'string' ? rawCurrency : undefined),
      },
      confirmedClarificationIds: Array.from(resolvedIds),
      allowCostExceedingPriceConfirmed: options.allowConfirmedSuspiciousValues,
      allowOutlierConfirmed: options.allowConfirmedSuspiciousValues,
      requireAllDirectCosts: true,
    });

    const unitProdVal = unit?.productCostSar ?? null;
    const unitPkgVal = unit?.packagingCostSar ?? null;
    const unitDelVal = unit?.deliveryCostSar ?? null;
    const unitSellVal = unit?.sellingPriceSar ?? null;

    const unitEntries: Array<[string, string, unknown]> = [
      ['q3CogsPricing.unitExample.productCostSar', 'تكلفة المنتج للقطعة', unitProdVal],
      ['q3CogsPricing.unitExample.packagingCostSar', 'تكلفة التغليف للقطعة', unitPkgVal],
      ['q3CogsPricing.unitExample.deliveryCostSar', 'تكلفة التوصيل للقطعة', unitDelVal],
      ['q3CogsPricing.unitExample.sellingPriceSar', 'سعر بيع القطعة', unitSellVal],
    ];

    for (const [fKey, fLabel, val] of unitEntries) {
      const rawVal = getRawOrAnswer(fKey, val);
      const parsed = parseStrictNumericInput(rawVal, {
        fieldLabelAr: fLabel,
        allowZero: fKey !== 'q3CogsPricing.unitExample.sellingPriceSar',
      });
      let fStatus: FieldValidationStatus = 'validated';
      let fConf: FieldConfirmationStatus = 'confirmed';
      if (!parsed.ok) {
        fStatus = 'unverified';
        fConf = 'rejected';
      } else if (parsed.isEmpty) {
        fStatus = 'missing';
        fConf = 'unconfirmed';
      } else if (unitCheck.status === 'paused_pending_confirmation') {
        fStatus = 'requires_confirmation';
        fConf = 'pending_confirmation';
      }

      fieldLedger.push({
        fieldKey: fKey,
        labelAr: fLabel,
        originalInput: rawVal ?? null,
        normalizedValue: parsed.ok ? parsed.value : null,
        confirmedValue: fStatus === 'validated' ? parsed.value : null,
        dataType: 'number',
        currencyCode: currencyRes.normalizedCode,
        validationStatus: fStatus,
        confirmationStatus: fConf,
        source,
        issueReasonAr: parsed.errorMessageAr ?? unitCheck.warningsAr[0] ?? null,
        missingIndicator: parsed.isEmpty,
        updatedAt: now,
      });
    }

    if (!unitCheck.okToCalculate && unitCheck.status !== 'missing_fields') {
      pausedSet.add('unit_economics');
      pausedSet.add('before_after_pricing');
      for (const msg of [...unitCheck.errorsAr, ...unitCheck.warningsAr]) {
        pausedReasonsAr.push(msg);
      }
      if (
        unitCheck.clarificationRequired &&
        !resolvedIds.has(unitCheck.clarificationRequired.id) &&
        !pendingClarifications.some((c) => c.id === unitCheck.clarificationRequired!.id)
      ) {
        pendingClarifications.push({
          ...unitCheck.clarificationRequired,
          askedCount: askedIds.has(unitCheck.clarificationRequired.id) ? 1 : 0,
        });
      }
    } else if (unitCheck.status === 'missing_fields') {
      pausedSet.add('unit_economics');
      pausedSet.add('before_after_pricing');
      pausedReasonsAr.push(...unitCheck.warningsAr);
    }
  }

  // 2. Cross-Field Contradiction & Financial Consistency Rules

  // 2A. Monthly COGS exceeds Monthly Revenue (when rev > 0)
  if (
    revCheck.validValue !== null &&
    revCheck.validValue > 0 &&
    cogsSarCheck.validValue !== null &&
    cogsSarCheck.validValue > revCheck.validValue &&
    !options.allowConfirmedSuspiciousValues &&
    !resolvedIds.has('clarify_monthly_cogs_exceeds_revenue')
  ) {
    const msg = `تكلفة البضاعة الشهرية (${cogsSarCheck.validValue}) تتجاوز إجمالي المبيعات الشهرية (${revCheck.validValue})! أوقف نِصاب حساب قائمة الدخل والتقييم حتى التأكد من صحة الرقمين.`;
    pausedSet.add('financial_pnl');
    pausedSet.add('evaluation_score');
    pausedReasonsAr.push(msg);

    for (const fKey of ['q2SalesRevenue.monthlyRevenueSar', 'q3CogsPricing.monthlyCogsSar']) {
      const entry = fieldLedger.find((f) => f.fieldKey === fKey);
      if (entry) {
        entry.validationStatus = 'requires_confirmation';
        entry.confirmationStatus = 'pending_confirmation';
        entry.issueReasonAr = msg;
      }
    }

    pendingClarifications.push({
      id: 'clarify_monthly_cogs_exceeds_revenue',
      category: 'cost_exceeds_price',
      severity: 'blocking',
      fieldKeys: ['q2SalesRevenue.monthlyRevenueSar', 'q3CogsPricing.monthlyCogsSar'],
      affectedCalculations: ['financial_pnl', 'evaluation_score'],
      originalInputs: {
        monthlyRevenueSar: revCheck.validValue,
        monthlyCogsSar: cogsSarCheck.validValue,
      },
      issueExplanationAr: msg,
      clarificationQuestionAr: `هل تكلفة البضاعة المباعة فعلاً (${cogsSarCheck.validValue}) مقابل مبيعات (${revCheck.validValue}) (خسارة مباشرة) أم أُدخلت تكلفة مخزون عدة أشهر؟`,
      suggestedCorrectionHintAr: 'تأكد من إدخال تكلفة البضاعة التي بيعت خلال الشهر نفسه فقط.',
      canConfirmAsIs: true,
      askedCount: askedIds.has('clarify_monthly_cogs_exceeds_revenue') ? 1 : 0,
      status: 'pending',
    });
  }

  // 2B. Both Monthly COGS (SAR) & Estimated COGS % provided and inconsistent (> 15 percentage points gap)
  if (
    revCheck.validValue !== null &&
    revCheck.validValue > 0 &&
    cogsSarCheck.validValue !== null &&
    cogsPctCheck.validValue !== null &&
    !resolvedIds.has('clarify_conflicting_cogs_sar_and_pct')
  ) {
    const impliedPct = Math.round((cogsSarCheck.validValue / revCheck.validValue) * 10000) / 100;
    if (Math.abs(impliedPct - cogsPctCheck.validValue) > 15) {
      const msg = `تعارض في تكلفة البضاعة: القيمة الشهرية (${cogsSarCheck.validValue}) تمثل ${impliedPct}% من المبيعات، بينما النسبة التقديرية المدخلة هي ${cogsPctCheck.validValue}%.`;
      pausedSet.add('financial_pnl');
      pausedSet.add('evaluation_score');
      pausedReasonsAr.push(msg);

      for (const fKey of ['q3CogsPricing.monthlyCogsSar', 'q3CogsPricing.estimatedCogsPercent']) {
        const entry = fieldLedger.find((f) => f.fieldKey === fKey);
        if (entry) {
          entry.validationStatus = 'conflicting';
          entry.confirmationStatus = 'pending_confirmation';
          entry.issueReasonAr = msg;
        }
      }

      pendingClarifications.push({
        id: 'clarify_conflicting_cogs_sar_and_pct',
        category: 'inconsistent_totals',
        severity: 'blocking',
        fieldKeys: ['q3CogsPricing.monthlyCogsSar', 'q3CogsPricing.estimatedCogsPercent'],
        affectedCalculations: ['financial_pnl', 'evaluation_score'],
        originalInputs: {
          monthlyCogsSar: cogsSarCheck.validValue,
          estimatedCogsPercent: cogsPctCheck.validValue,
        },
        issueExplanationAr: msg,
        clarificationQuestionAr: `أي الرقمين نعتمد في الحساب: التكلفة الفعلية (${cogsSarCheck.validValue}) أم النسبة التقديرية (${cogsPctCheck.validValue}%)؟`,
        suggestedCorrectionHintAr: 'صحّح أحد الرقمين أو أكّد اعتماد القيمة الشهرية الفعلية.',
        canConfirmAsIs: true,
        askedCount: askedIds.has('clarify_conflicting_cogs_sar_and_pct') ? 1 : 0,
        status: 'pending',
      });
    }
  }

  // 2C. Declared Average Selling Price vs Calculated AOV extreme mismatch (> 3x)
  if (
    revCheck.validValue !== null &&
    revCheck.validValue > 0 &&
    ordersCheck.validValue !== null &&
    ordersCheck.validValue > 0 &&
    avgPriceCheck.validValue !== null &&
    avgPriceCheck.validValue > 0 &&
    !resolvedIds.has('clarify_asp_vs_aov_mismatch')
  ) {
    const computedAov = Math.round((revCheck.validValue / ordersCheck.validValue) * 100) / 100;
    const ratio = Math.max(
      computedAov / avgPriceCheck.validValue,
      avgPriceCheck.validValue / computedAov
    );
    if (ratio >= 3) {
      const msg = `تعارض في متوسط سعر البيع: المبيعات ÷ الطلبات تعطي متوسط سلة (${computedAov})، بينما متوسط السعر المصرح به هو (${avgPriceCheck.validValue}).`;
      pausedSet.add('average_order_value');
      pausedReasonsAr.push(msg);

      const aspEntry = fieldLedger.find(
        (f) => f.fieldKey === 'q1BusinessProfile.averageSellingPriceSar'
      );
      if (aspEntry) {
        aspEntry.validationStatus = 'conflicting';
        aspEntry.confirmationStatus = 'pending_confirmation';
        aspEntry.issueReasonAr = msg;
      }

      pendingClarifications.push({
        id: 'clarify_asp_vs_aov_mismatch',
        category: 'contradictory_answers',
        severity: 'warning',
        fieldKeys: [
          'q1BusinessProfile.averageSellingPriceSar',
          'q2SalesRevenue.monthlyRevenueSar',
          'q2SalesRevenue.monthlyOrdersCount',
        ],
        affectedCalculations: ['average_order_value'],
        originalInputs: {
          averageSellingPriceSar: avgPriceCheck.validValue,
          monthlyRevenueSar: revCheck.validValue,
          monthlyOrdersCount: ordersCheck.validValue,
        },
        issueExplanationAr: msg,
        clarificationQuestionAr: `هل متوسط الطلب لديك فعلاً (${computedAov}) أم (${avgPriceCheck.validValue})، وهل يشتري العميل عادةً عدة قطع في الطلب الواحد؟`,
        suggestedCorrectionHintAr: 'صحّح عدد الطلبات أو المبيعات إذا كان متوسط الطلب غير دقيق.',
        canConfirmAsIs: true,
        askedCount: askedIds.has('clarify_asp_vs_aov_mismatch') ? 1 : 0,
        status: 'pending',
      });
    }
  }

  // 2D. Contradictory Team / Operations / Tracking Answers
  const teamSize = answers.q2SalesRevenue.teamSize;
  const opsSystem = answers.q5OperationsManagement.operationsSystem;
  const trackingMethod = answers.q2SalesRevenue.trackingMethod;
  const accountingLevel = answers.q5OperationsManagement.accountingLevel;

  const isSoloHeavyVolume =
    teamSize === 'solo' &&
    ordersCheck.validValue !== null &&
    ordersCheck.validValue >= 3000 &&
    opsSystem === 'manual_chat';

  const isSoloEnterpriseMismatch =
    teamSize === 'solo' && opsSystem === 'integrated_erp';

  const isTrackingAccountingConflict =
    (trackingMethod === 'accounting_system' && accountingLevel === 'none') ||
    (trackingMethod === 'paper_notebook' && accountingLevel === 'accounting_software');

  if (
    (isSoloHeavyVolume || isSoloEnterpriseMismatch || isTrackingAccountingConflict) &&
    !resolvedIds.has('clarify_contradictory_team_operations')
  ) {
    const conflictParts: string[] = [];
    if (isSoloHeavyVolume && ordersCheck.validValue !== null) {
      conflictParts.push(
        `أشرت إلى إدارة المتجر بمفردك وعبر المحادثات اليدوية مع ${ordersCheck.validValue} طلب شهرياً (ما يعادل ~${Math.round(
          ordersCheck.validValue / 30
        )} طلباً يومياً).`
      );
    }
    if (isSoloEnterpriseMismatch) {
      conflictParts.push(
        'أشرت إلى العمل بمفردك تماماً وفي الوقت نفسه استخدام نظام ERP متكامل متعدد الأقسام.'
      );
    }
    if (isTrackingAccountingConflict) {
      conflictParts.push(
        `تعارض بين طريقة تتبع الطلبات (${trackingMethod}) ومستوى التتبع المحاسبي (${accountingLevel}).`
      );
    }

    const msg = conflictParts.join(' ');
    pausedReasonsAr.push(msg);

    fieldLedger.push({
      fieldKey: 'q2SalesRevenue.teamSize',
      labelAr: 'حجم فريق التشغيل والتتبع',
      originalInput: { teamSize, opsSystem, trackingMethod, accountingLevel },
      normalizedValue: teamSize ?? null,
      confirmedValue: null,
      dataType: 'enum',
      validationStatus: 'conflicting',
      confirmationStatus: 'pending_confirmation',
      source,
      issueReasonAr: msg,
      missingIndicator: false,
      updatedAt: now,
    });

    pendingClarifications.push({
      id: 'clarify_contradictory_team_operations',
      category: 'contradictory_answers',
      severity: 'warning',
      fieldKeys: [
        'q2SalesRevenue.teamSize',
        'q2SalesRevenue.monthlyOrdersCount',
        'q5OperationsManagement.operationsSystem',
        'q5OperationsManagement.accountingLevel',
      ],
      affectedCalculations: ['evaluation_score'],
      originalInputs: {
        teamSize: teamSize ?? null,
        monthlyOrdersCount: ordersCheck.validValue,
        operationsSystem: opsSystem,
        trackingMethod: trackingMethod ?? null,
        accountingLevel,
      },
      issueExplanationAr: msg,
      clarificationQuestionAr:
        'يرجى تأكيد حجم الفريق الفعلي أو نظام الإدارة والمحاسبة المستخدم حتى لا يعطيك نِصاب توصيات لا تناسب طاقة متجرك.',
      suggestedCorrectionHintAr: 'اختر حجم الفريق الدقيق أو صحّح عدد الطلبات/نظام التتبع.',
      canConfirmAsIs: true,
      askedCount: askedIds.has('clarify_contradictory_team_operations') ? 1 : 0,
      status: 'pending',
    });
  }

  // 2E. Orders > 0 with Revenue === 0 (or Revenue > 0 with Orders === 0)
  if (
    revCheck.validValue !== null &&
    ordersCheck.validValue !== null &&
    ((revCheck.validValue === 0 && ordersCheck.validValue > 0) ||
      (revCheck.validValue > 0 && ordersCheck.validValue === 0)) &&
    !resolvedIds.has('clarify_revenue_orders_zero_conflict')
  ) {
    const msg =
      revCheck.validValue === 0
        ? `تعارض رقمي: المبيعات الشهرية تساوي 0 بينما عدد الطلبات ${ordersCheck.validValue}.`
        : `تعارض رقمي: المبيعات الشهرية ${revCheck.validValue} بينما عدد الطلبات يساوي 0.`;
    pausedSet.add('average_order_value');
    pausedSet.add('financial_pnl');
    pausedReasonsAr.push(msg);

    pendingClarifications.push({
      id: 'clarify_revenue_orders_zero_conflict',
      category: 'contradictory_answers',
      severity: 'blocking',
      fieldKeys: ['q2SalesRevenue.monthlyRevenueSar', 'q2SalesRevenue.monthlyOrdersCount'],
      affectedCalculations: ['average_order_value', 'financial_pnl'],
      originalInputs: {
        monthlyRevenueSar: revCheck.validValue,
        monthlyOrdersCount: ordersCheck.validValue,
      },
      issueExplanationAr: msg,
      clarificationQuestionAr: 'كيف تتحقق طلبات بمبيعات صفرية (أو مبيعات دون طلبات)؟ يرجى تصحيح أحد الرقمين.',
      suggestedCorrectionHintAr: 'أدخل إجمالي المبيعات الفعلية أو عدد الطلبات الصحيح.',
      canConfirmAsIs: false,
      askedCount: askedIds.has('clarify_revenue_orders_zero_conflict') ? 1 : 0,
      status: 'pending',
    });
  }

  const hasInvalidStatus = fieldLedger.some((f) => f.validationStatus === 'unverified');
  const hasBlockingPending = pendingClarifications.some((c) => c.severity === 'blocking');
  const pausedCalculations = Array.from(pausedSet);

  let overallStatus: DataIntegrityReport['overallStatus'] = 'verified';
  if (hasInvalidStatus) {
    overallStatus = 'blocked_invalid';
  } else if (hasBlockingPending || pausedCalculations.length > 0) {
    overallStatus = 'paused_pending_confirmation';
  } else if (pendingClarifications.length > 0 || fieldLedger.some((f) => f.validationStatus === 'missing')) {
    overallStatus = 'partial_with_warnings';
  }

  return {
    engineVersion: '1.0.0',
    evaluatedAt: now,
    overallStatus,
    currencyCode: currencyRes.normalizedCode,
    currencyValidationStatus: currencyRes.status,
    currencyWarningAr: currencyRes.warningAr,
    pausedCalculations,
    pausedReasonsAr: Array.from(new Set(pausedReasonsAr)),
    fieldLedger,
    pendingClarifications,
    resolvedClarifications: resolvedList,
    hasBlockingIssues: hasInvalidStatus || hasBlockingPending,
    isIncompleteOrPaused:
      hasInvalidStatus || hasBlockingPending || pausedCalculations.length > 0,
  };
}

/**
 * Applies a user clarification resolution ("confirm_as_is" or "correct"):
 * - NEVER overwrites the original snapshot (returns originalAnswers preserved + updated confirmedAnswers).
 * - Prevents duplicate clarification requests by appending to resolvedClarifications.
 */
export function applyClarificationResolution(params: {
  originalAnswers: NisabDiagnosticAnswers;
  currentConfirmedAnswers?: NisabDiagnosticAnswers;
  existingResolutions?: ResolvedClarificationRecord[];
  resolution: ClarificationResolutionInput;
  pendingClarifications?: ClarificationRequestItem[];
}): {
  ok: boolean;
  error?: string;
  originalAnswersPreserved: NisabDiagnosticAnswers;
  updatedAnswers: NisabDiagnosticAnswers;
  resolvedRecord?: ResolvedClarificationRecord;
  allResolutions: ResolvedClarificationRecord[];
} {
  const {
    originalAnswers,
    currentConfirmedAnswers,
    existingResolutions = [],
    resolution,
    pendingClarifications = [],
  } = params;

  const updated = structuredClone(currentConfirmedAnswers ?? originalAnswers);
  const targetClar = pendingClarifications.find((c) => c.id === resolution.clarificationId);
  const originalInputs: Record<string, unknown> = targetClar?.originalInputs ?? {};

  const existingIdx = existingResolutions.findIndex(
    (r) => r.clarificationId === resolution.clarificationId
  );

  if (resolution.action === 'confirm_as_is') {
    if (targetClar && !targetClar.canConfirmAsIs) {
      return {
        ok: false,
        error: 'هذا التنبيه ناتج عن قيمة غير صالحة أو عملة غير مدعومة ويتطلب تصحيح الرقم قبل الاعتماد.',
        originalAnswersPreserved: structuredClone(originalAnswers),
        updatedAnswers: updated,
        allResolutions: existingResolutions,
      };
    }

    const record: ResolvedClarificationRecord = {
      clarificationId: resolution.clarificationId,
      category: targetClar?.category ?? 'contradictory_answers',
      action: 'confirm_as_is',
      originalInputs,
      confirmedOrCorrectedValues: originalInputs,
      confirmationStatus: 'confirmed',
      resolvedAt: new Date().toISOString(),
      noteAr: resolution.noteAr,
    };

    const nextResolutions =
      existingIdx >= 0
        ? existingResolutions.map((r, i) => (i === existingIdx ? record : r))
        : [...existingResolutions, record];

    return {
      ok: true,
      originalAnswersPreserved: structuredClone(originalAnswers),
      updatedAnswers: updated,
      resolvedRecord: record,
      allResolutions: nextResolutions,
    };
  }

  if (resolution.action === 'dismiss') {
    const record: ResolvedClarificationRecord = {
      clarificationId: resolution.clarificationId,
      category: targetClar?.category ?? 'contradictory_answers',
      action: 'dismiss',
      originalInputs,
      confirmedOrCorrectedValues: {},
      confirmationStatus: 'rejected',
      resolvedAt: new Date().toISOString(),
      noteAr: resolution.noteAr,
    };
    const nextResolutions =
      existingIdx >= 0
        ? existingResolutions.map((r, i) => (i === existingIdx ? record : r))
        : [...existingResolutions, record];
    return {
      ok: true,
      originalAnswersPreserved: structuredClone(originalAnswers),
      updatedAnswers: updated,
      resolvedRecord: record,
      allResolutions: nextResolutions,
    };
  }

  // action === 'correct'
  const corrections = resolution.corrections ?? {};
  if (Object.keys(corrections).length === 0) {
    return {
      ok: false,
      error: 'يرجى تزويد القيم المصححة لتطبيق التعديل.',
      originalAnswersPreserved: structuredClone(originalAnswers),
      updatedAnswers: updated,
      allResolutions: existingResolutions,
    };
  }

  const confirmedValues: Record<string, unknown> = {};

  for (const [key, rawVal] of Object.entries(corrections)) {
    if (key === 'currencyCode') {
      const curr = validateCurrencyCode(rawVal);
      if (!curr.ok || !curr.normalizedCode) {
        return {
          ok: false,
          error: curr.warningAr ?? 'رمز العملة غير صالح.',
          originalAnswersPreserved: structuredClone(originalAnswers),
          updatedAnswers: updated,
          allResolutions: existingResolutions,
        };
      }
      updated.currencyCode = curr.normalizedCode;
      updated.q1BusinessProfile.currencyCode = curr.normalizedCode;
      if (updated.q3CogsPricing.unitExample) {
        updated.q3CogsPricing.unitExample.currencyCode = curr.normalizedCode;
      }
      confirmedValues[key] = curr.normalizedCode;
      continue;
    }

    if (
      key === 'q2SalesRevenue.teamSize' &&
      (rawVal === 'solo' || rawVal === 'two_to_three' || rawVal === 'four_plus')
    ) {
      updated.q2SalesRevenue.teamSize = rawVal;
      confirmedValues[key] = rawVal;
      continue;
    }

    if (
      key === 'q5OperationsManagement.operationsSystem' &&
      (rawVal === 'manual_chat' ||
        rawVal === 'spreadsheets' ||
        rawVal === 'ecommerce_platform' ||
        rawVal === 'integrated_erp')
    ) {
      updated.q5OperationsManagement.operationsSystem = rawVal;
      confirmedValues[key] = rawVal;
      continue;
    }

    if (
      key === 'q5OperationsManagement.accountingLevel' &&
      (rawVal === 'none' ||
        rawVal === 'basic_notes' ||
        rawVal === 'structured_sheets' ||
        rawVal === 'accounting_software')
    ) {
      updated.q5OperationsManagement.accountingLevel = rawVal;
      confirmedValues[key] = rawVal;
      continue;
    }

    const numParsed = parseStrictNumericInput(rawVal, {
      fieldLabelAr: key,
      allowZero: key !== 'q3CogsPricing.unitExample.sellingPriceSar',
      integerOnly: key === 'q2SalesRevenue.monthlyOrdersCount',
    });
    if (!numParsed.ok) {
      return {
        ok: false,
        error: numParsed.errorMessageAr ?? `قيمة التصحيح للحقل ${key} غير صالحة.`,
        originalAnswersPreserved: structuredClone(originalAnswers),
        updatedAnswers: updated,
        allResolutions: existingResolutions,
      };
    }

    const val = numParsed.value;
    confirmedValues[key] = val;

    switch (key) {
      case 'q1BusinessProfile.averageSellingPriceSar':
        updated.q1BusinessProfile.averageSellingPriceSar = val;
        break;
      case 'q2SalesRevenue.monthlyRevenueSar':
        updated.q2SalesRevenue.monthlyRevenueSar = val;
        break;
      case 'q2SalesRevenue.monthlyOrdersCount':
        updated.q2SalesRevenue.monthlyOrdersCount = val;
        break;
      case 'q3CogsPricing.monthlyCogsSar':
        updated.q3CogsPricing.monthlyCogsSar = val;
        break;
      case 'q3CogsPricing.estimatedCogsPercent':
        updated.q3CogsPricing.estimatedCogsPercent = val;
        break;
      case 'q4OperatingExpenses.monthlyFixedOpexSar':
        updated.q4OperatingExpenses.monthlyFixedOpexSar = val;
        break;
      case 'q4OperatingExpenses.monthlyMarketingSpendSar':
        updated.q4OperatingExpenses.monthlyMarketingSpendSar = val;
        break;
      case 'q6BudgetCapacity.available90DayBudgetSar':
        updated.q6BudgetCapacity.available90DayBudgetSar = val;
        break;
      case 'q6BudgetCapacity.cashRunwayMonths':
        updated.q6BudgetCapacity.cashRunwayMonths = val;
        break;
      case 'q6BudgetCapacity.monthlyToolsBudgetUsd':
        updated.q6BudgetCapacity.monthlyToolsBudgetUsd = val;
        break;
      case 'q3CogsPricing.unitExample.productCostSar':
      case 'productCostSar':
        updated.q3CogsPricing.unitExample = {
          productCostSar: val,
          packagingCostSar: updated.q3CogsPricing.unitExample?.packagingCostSar ?? null,
          deliveryCostSar: updated.q3CogsPricing.unitExample?.deliveryCostSar ?? null,
          sellingPriceSar: updated.q3CogsPricing.unitExample?.sellingPriceSar ?? null,
          productNameAr: updated.q3CogsPricing.unitExample?.productNameAr,
          currencyCode: updated.q3CogsPricing.unitExample?.currencyCode,
        };
        break;
      case 'q3CogsPricing.unitExample.packagingCostSar':
      case 'packagingCostSar':
        updated.q3CogsPricing.unitExample = {
          productCostSar: updated.q3CogsPricing.unitExample?.productCostSar ?? null,
          packagingCostSar: val,
          deliveryCostSar: updated.q3CogsPricing.unitExample?.deliveryCostSar ?? null,
          sellingPriceSar: updated.q3CogsPricing.unitExample?.sellingPriceSar ?? null,
          productNameAr: updated.q3CogsPricing.unitExample?.productNameAr,
          currencyCode: updated.q3CogsPricing.unitExample?.currencyCode,
        };
        break;
      case 'q3CogsPricing.unitExample.deliveryCostSar':
      case 'deliveryCostSar':
        updated.q3CogsPricing.unitExample = {
          productCostSar: updated.q3CogsPricing.unitExample?.productCostSar ?? null,
          packagingCostSar: updated.q3CogsPricing.unitExample?.packagingCostSar ?? null,
          deliveryCostSar: val,
          sellingPriceSar: updated.q3CogsPricing.unitExample?.sellingPriceSar ?? null,
          productNameAr: updated.q3CogsPricing.unitExample?.productNameAr,
          currencyCode: updated.q3CogsPricing.unitExample?.currencyCode,
        };
        break;
      case 'q3CogsPricing.unitExample.sellingPriceSar':
      case 'sellingPriceSar':
        updated.q3CogsPricing.unitExample = {
          productCostSar: updated.q3CogsPricing.unitExample?.productCostSar ?? null,
          packagingCostSar: updated.q3CogsPricing.unitExample?.packagingCostSar ?? null,
          deliveryCostSar: updated.q3CogsPricing.unitExample?.deliveryCostSar ?? null,
          sellingPriceSar: val,
          productNameAr: updated.q3CogsPricing.unitExample?.productNameAr,
          currencyCode: updated.q3CogsPricing.unitExample?.currencyCode,
        };
        break;
      default:
        break;
    }
  }

  const record: ResolvedClarificationRecord = {
    clarificationId: resolution.clarificationId,
    category: targetClar?.category ?? 'contradictory_answers',
    action: 'correct',
    originalInputs,
    confirmedOrCorrectedValues: confirmedValues,
    confirmationStatus: 'corrected_and_confirmed',
    resolvedAt: new Date().toISOString(),
    noteAr: resolution.noteAr,
  };

  const nextResolutions =
    existingIdx >= 0
      ? existingResolutions.map((r, i) => (i === existingIdx ? record : r))
      : [...existingResolutions, record];

  return {
    ok: true,
    originalAnswersPreserved: structuredClone(originalAnswers),
    updatedAnswers: updated,
    resolvedRecord: record,
    allResolutions: nextResolutions,
  };
}

/**
 * Separates the diagnostic output into the 6 mandated integrity sections so
 * unverified assumptions, estimates, confirmed financial facts, and missing inputs
 * can NEVER be confused.
 */
export function buildDataIntegrityReportSections(
  analysis: NisabAnalysisResult,
  integrityReport: DataIntegrityReport
): IntegrityReportSections {
  const unitLabel = integrityReport.currencyCode ?? 'SAR';

  const confirmedFinancialResultsAr: string[] = [];
  if (analysis.financialReport) {
    const p = analysis.financialReport.currentPeriod;
    const confirmedMetrics = [
      p.totalRevenue,
      p.cogs,
      p.operatingExpenses,
      p.totalExpenses,
      p.grossProfit,
      p.netProfit,
    ].filter((m) => m.status === 'verified' && m.value !== null);

    for (const m of confirmedMetrics) {
      confirmedFinancialResultsAr.push(
        `${m.labelAr}: ${m.value} ${m.unit === '%' ? '%' : unitLabel}`
      );
    }
  }
  if (
    analysis.beforeAfterSummary?.status === 'calculated' &&
    analysis.beforeAfterSummary.beforeNisab.apparentProfitBeforeUnrecordedSar !== null
  ) {
    confirmedFinancialResultsAr.push(
      `الربح الظاهري للوحدة (قبل المصاريف غير المسجلة): ${analysis.beforeAfterSummary.beforeNisab.apparentProfitBeforeUnrecordedSar} ${unitLabel} من تكلفة مباشرة ${analysis.beforeAfterSummary.beforeNisab.totalKnownDirectCostSar} ${unitLabel}`
    );
  }

  const calculatedIndicatorsAr: string[] = analysis.financialSnapshot.calculatedFacts.map(
    (f) => `${f.labelAr}: ${f.value} ${f.unit === '%' ? '%' : f.unit === 'SAR' ? unitLabel : f.unit}`
  );
  if (analysis.financialReport?.currentPeriod.averageOrderValue.value !== null && analysis.financialReport?.currentPeriod.averageOrderValue.value !== undefined) {
    const aovText = `${analysis.financialReport.currentPeriod.averageOrderValue.labelAr}: ${analysis.financialReport.currentPeriod.averageOrderValue.value} ${unitLabel}`;
    if (!calculatedIndicatorsAr.some((x) => x.includes('متوسط قيمة الطلب'))) {
      calculatedIndicatorsAr.push(aovText);
    }
  }

  const estimatesAr: string[] = analysis.financialSnapshot.estimates.map(
    (e) => `${e.labelAr}: ${e.estimatedValue} ${e.unit === '%' ? '%' : unitLabel} (${e.disclaimerAr})`
  );

  const potentialProblemsAr: string[] =
    analysis.problemDetectionReport?.problems.map(
      (prob) => `[${prob.domainLabelAr}] ${prob.titleAr} — الخطورة: ${prob.severityScore}/100`
    ) ??
    analysis.topTwoProblems.map((p) => `${p.titleAr}: ${p.businessImpactAr}`);

  const unverifiedInputsAndPendingAssumptionsAr: string[] = [];
  for (const clar of integrityReport.pendingClarifications) {
    unverifiedInputsAndPendingAssumptionsAr.push(
      `[معلّق للتوضيح] ${clar.issueExplanationAr}`
    );
  }
  for (const field of integrityReport.fieldLedger) {
    if (
      field.validationStatus === 'unverified' ||
      field.validationStatus === 'requires_confirmation' ||
      field.validationStatus === 'conflicting'
    ) {
      const line = `${field.labelAr}: (${field.issueReasonAr ?? field.validationStatus})`;
      if (!unverifiedInputsAndPendingAssumptionsAr.some((x) => x.includes(field.labelAr))) {
        unverifiedInputsAndPendingAssumptionsAr.push(line);
      }
    }
  }
  if (
    analysis.beforeAfterSummary?.status === 'calculated' &&
    analysis.beforeAfterSummary.beforeNisab.unrecordedCostItemsAr.length > 0
  ) {
    unverifiedInputsAndPendingAssumptionsAr.push(
      `بنود غير مدمجة في تسعير المثال الحالي: ${analysis.beforeAfterSummary.beforeNisab.unrecordedCostItemsAr.join('، ')}`
    );
  }

  const missingDataAr: string[] = Array.from(
    new Set([
      ...analysis.financialSnapshot.missingData.map((m) => `${m.labelAr}: ${m.impactAr}`),
      ...integrityReport.fieldLedger
        .filter((f) => f.validationStatus === 'missing')
        .map((f) => `ناقص: ${f.labelAr}`),
    ])
  );

  return {
    confirmedFinancialResultsAr,
    calculatedIndicatorsAr,
    estimatesAr,
    potentialProblemsAr,
    unverifiedInputsAndPendingAssumptionsAr,
    missingDataAr,
  };
}
