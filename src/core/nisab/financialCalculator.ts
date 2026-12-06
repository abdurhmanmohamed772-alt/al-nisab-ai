/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  parseStrictNumericInput,
  UNIT_SUSPICIOUS_MAX_SAR,
  validateCurrencyCode,
  validateUnitPricingIntegrity,
} from './dataIntegrity';
import {
  BeforeAfterAssumptions,
  BeforeAfterCalculationResult,
  ClarificationRequestItem,
  LowProfitMarginAlert,
  SupportedCurrencyCode,
  UnitPricingExample,
} from './types';
import { SUPPORTED_CURRENCIES } from './dataIntegrity';

export interface UnitEconomicsInput {
  /** رمز العملة (افتراضياً SAR) */
  currencyCode?: string;
  /** سعر البيع الحالي للوحدة / الطلب (ر.س) */
  sellingPriceSar: number | null;
  /** تكلفة شراء أو تصنيع المنتج للوحدة (ر.س) */
  productCostSar: number | null;
  /** تكلفة التغليف والتجهيز للطلب (ر.س) */
  packagingCostSar: number | null;
  /** تكلفة الشحن التي يتحملها المتجر لكل طلب (ر.س) */
  shippingCostSar: number | null;
  /** نسبة رسوم بوابة الدفع (%) مثل 2.75 */
  paymentFeePercent: number | null;
  /** رسوم ثابتة لبوابة الدفع لكل عملية (ر.س) مثل 1 */
  paymentFixedFeeSar: number | null;
  /** تكلفة الإعلان لكل عملية بيع ناجحة (ر.س) - اختياري */
  adCostPerSaleSar: number | null;
  /** تكاليف أخرى منطبقة على الطلب (ر.س) - اختياري */
  otherCostsSar?: number | null;
  /** نسبة المرتجعات (%) — اختياري: لا يُفترض إن كان null */
  returnRatePercent: number | null;
  /** متوسط خسارة/تكلفة المرتجع الواحد (شحن ذهاب وعودة + تغليف تالف) (ر.س) */
  returnHandlingCostPerReturnSar: number | null;
  /** المصاريف التشغيلية الثابتة الشهرية لحساب نقطة التعادل (ر.س) */
  monthlyFixedOpexSar: number | null;
  /** هامش المساهمة المستهدف (%) لحساب السعر المقترح */
  targetContributionMarginPercent: number | null;
  /** تأكيدات المستخدم الصريحة لحالات الشك (مثل البيع بخسارة أو القيم الكبيرة) */
  confirmedClarificationIds?: string[];
  allowCostExceedingPriceConfirmed?: boolean;
  allowOutlierConfirmed?: boolean;
}

export type BreakEvenStatus =
  | 'calculated'
  | 'unreachable_negative_margin'
  | 'missing_fixed_opex'
  | 'missing_unit_data';

export type TargetPriceStatus =
  | 'calculated'
  | 'invalid_margin_and_fee_sum'
  | 'missing_unit_data';

export interface UnitEconomicsResult {
  status:
    | 'complete'
    | 'partial_without_returns'
    | 'insufficient_data'
    | 'paused_pending_confirmation'
    | 'invalid_input';
  currencyCode: string | null;
  missingRequiredFields: string[];
  missingOptionalFields: string[];
  integrityWarningsAr?: string[];
  pausedReasonAr?: string | null;
  clarificationRequired?: ClarificationRequestItem | null;
  returnsIncluded: boolean;
  costBreakdown: {
    productCostSar: number | null;
    packagingCostSar: number | null;
    shippingCostSar: number | null;
    paymentFeeAmountSar: number | null;
    adCostPerSaleSar: number | null;
    otherCostsSar: number | null;
    expectedReturnCostPerSaleSar: number | null;
    totalVariableCostPerUnitSar: number | null;
  };
  profitability: {
    sellingPriceSar: number | null;
    contributionMarginPerUnitSar: number | null;
    contributionMarginPercent: number | null;
    isSellingAtLoss: boolean | null;
  };
  breakEven: {
    status: BreakEvenStatus;
    monthlyFixedOpexSar: number | null;
    breakEvenUnits: number | null;
    breakEvenRevenueSar: number | null;
    noteAr: string;
  };
  targetPricing: {
    status: TargetPriceStatus;
    targetMarginPercent: number | null;
    recommendedSellingPriceSar: number | null;
    priceDeltaSar: number | null;
    noteAr: string;
  };
  formulasUsedAr: string[];
}

function isNonNegative(val: number | null | undefined): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Deterministic Unit Economics & Break-Even Financial Calculator.
 * Performs 100% pure TypeScript arithmetic with zero LLM guessing, zero silent clamping,
 * and strict validation against negative, non-numeric, invalid-currency, or unconfirmed inputs.
 */
export function calculateUnitEconomics(
  input: UnitEconomicsInput
): UnitEconomicsResult {
  const missingRequiredFields: string[] = [];
  const missingOptionalFields: string[] = [];
  const formulasUsedAr: string[] = [];
  const integrityWarningsAr: string[] = [];

  const currencyRes = validateCurrencyCode(input.currencyCode);
  if (!currencyRes.ok && currencyRes.warningAr) {
    return {
      status: 'invalid_input',
      currencyCode: null,
      missingRequiredFields: [],
      missingOptionalFields: [],
      integrityWarningsAr: [currencyRes.warningAr],
      pausedReasonAr: currencyRes.warningAr,
      clarificationRequired: {
        id: 'clarify_unit_invalid_currency',
        category: 'invalid_or_ambiguous_currency',
        severity: 'blocking',
        fieldKeys: ['currencyCode'],
        affectedCalculations: ['unit_economics'],
        originalInputs: { currencyCode: input.currencyCode ?? null },
        issueExplanationAr: currencyRes.warningAr,
        clarificationQuestionAr: 'يرجى تحديد رمز عملة معتمد (مثل SAR أو USD أو AED) لإتمام الحساب.',
        canConfirmAsIs: false,
        askedCount: 1,
        status: 'pending',
      },
      returnsIncluded: false,
      costBreakdown: {
        productCostSar: null,
        packagingCostSar: null,
        shippingCostSar: null,
        paymentFeeAmountSar: null,
        adCostPerSaleSar: null,
        otherCostsSar: null,
        expectedReturnCostPerSaleSar: null,
        totalVariableCostPerUnitSar: null,
      },
      profitability: {
        sellingPriceSar: null,
        contributionMarginPerUnitSar: null,
        contributionMarginPercent: null,
        isSellingAtLoss: null,
      },
      breakEven: {
        status: 'missing_unit_data',
        monthlyFixedOpexSar: null,
        breakEvenUnits: null,
        breakEvenRevenueSar: null,
        noteAr: currencyRes.warningAr,
      },
      targetPricing: {
        status: 'missing_unit_data',
        targetMarginPercent:
          typeof input.targetContributionMarginPercent === 'number' &&
          Number.isFinite(input.targetContributionMarginPercent)
            ? input.targetContributionMarginPercent
            : null,
        recommendedSellingPriceSar: null,
        priceDeltaSar: null,
        noteAr: currencyRes.warningAr,
      },
      formulasUsedAr,
    };
  }

  const currencyCode = currencyRes.normalizedCode ?? 'SAR';

  // Reject negative, zero-where-disallowed, out-of-range percentages, or non-numeric inputs explicitly
  const strictNumericChecks: Array<{
    val: unknown;
    label: string;
    allowZero: boolean;
    maxAllowed?: number;
    strictLessThan?: number;
  }> = [
    { val: input.sellingPriceSar, label: 'سعر البيع الحالي للوحدة', allowZero: false },
    { val: input.productCostSar, label: 'تكلفة شراء/تصنيع المنتج', allowZero: true },
    { val: input.packagingCostSar, label: 'تكلفة التغليف والتجهيز', allowZero: true },
    { val: input.shippingCostSar, label: 'تكلفة الشحن المحمّلة على المتجر', allowZero: true },
    { val: input.paymentFeePercent, label: 'نسبة العمولة / بوابة الدفع (%)', allowZero: true, maxAllowed: 100 },
    { val: input.paymentFixedFeeSar, label: 'العمولة / الرسوم الثابتة للطلب', allowZero: true },
    { val: input.adCostPerSaleSar, label: 'تكلفة الإعلان لكل عملية بيع', allowZero: true },
    { val: input.otherCostsSar, label: 'التكاليف الأخرى المنطبقة', allowZero: true },
    { val: input.returnRatePercent, label: 'نسبة المرتجعات (%)', allowZero: true, maxAllowed: 100 },
    { val: input.returnHandlingCostPerReturnSar, label: 'تكلفة المرتجع الواحد', allowZero: true },
    { val: input.monthlyFixedOpexSar, label: 'المصاريف التشغيلية الثابتة الشهرية', allowZero: true },
    {
      val: input.targetContributionMarginPercent,
      label: 'هامش الربح المستهدف (%)',
      allowZero: false,
      strictLessThan: 100,
    },
  ];

  for (const check of strictNumericChecks) {
    if (check.val !== null && check.val !== undefined) {
      const parsed = parseStrictNumericInput(check.val, {
        fieldLabelAr: check.label,
        allowZero: check.allowZero,
        allowNegative: false,
        maxAllowed: check.maxAllowed,
      });
      if (!parsed.ok && parsed.errorMessageAr) {
        integrityWarningsAr.push(parsed.errorMessageAr);
      } else if (
        parsed.ok &&
        parsed.value !== null &&
        check.strictLessThan !== undefined &&
        parsed.value >= check.strictLessThan
      ) {
        integrityWarningsAr.push(
          `يجب أن تكون قيمة "${check.label}" أقل من ${check.strictLessThan}% لمنع القسمة على صفر أو السالب.`
        );
      }
    }
  }

  if (integrityWarningsAr.length > 0) {
    const reason = integrityWarningsAr.join(' ');
    return {
      status: 'invalid_input',
      currencyCode,
      missingRequiredFields: [],
      missingOptionalFields: [],
      integrityWarningsAr,
      pausedReasonAr: reason,
      clarificationRequired: {
        id: 'clarify_unit_invalid_input',
        category: 'negative_or_invalid_value',
        severity: 'blocking',
        fieldKeys: ['unitEconomics'],
        affectedCalculations: ['unit_economics'],
        originalInputs: {
          sellingPriceSar: input.sellingPriceSar,
          productCostSar: input.productCostSar,
          packagingCostSar: input.packagingCostSar,
          shippingCostSar: input.shippingCostSar,
          paymentFeePercent: input.paymentFeePercent,
          paymentFixedFeeSar: input.paymentFixedFeeSar,
          adCostPerSaleSar: input.adCostPerSaleSar,
          otherCostsSar: input.otherCostsSar ?? null,
          targetContributionMarginPercent: input.targetContributionMarginPercent,
        },
        issueExplanationAr: reason,
        clarificationQuestionAr: 'يرجى تصحيح القيم السالبة أو غير الرقمية أو النسب غير الصالحة قبل إجراء الحساب المالي.',
        canConfirmAsIs: false,
        askedCount: 1,
        status: 'pending',
      },
      returnsIncluded: false,
      costBreakdown: {
        productCostSar: null,
        packagingCostSar: null,
        shippingCostSar: null,
        paymentFeeAmountSar: null,
        adCostPerSaleSar: null,
        otherCostsSar: null,
        expectedReturnCostPerSaleSar: null,
        totalVariableCostPerUnitSar: null,
      },
      profitability: {
        sellingPriceSar: null,
        contributionMarginPerUnitSar: null,
        contributionMarginPercent: null,
        isSellingAtLoss: null,
      },
      breakEven: {
        status: 'missing_unit_data',
        monthlyFixedOpexSar: null,
        breakEvenUnits: null,
        breakEvenRevenueSar: null,
        noteAr: reason,
      },
      targetPricing: {
        status: 'missing_unit_data',
        targetMarginPercent: null,
        recommendedSellingPriceSar: null,
        priceDeltaSar: null,
        noteAr: reason,
      },
      formulasUsedAr,
    };
  }

  // Required core unit fields (never assumed to be 0 if missing)
  if (!isNonNegative(input.sellingPriceSar) || input.sellingPriceSar <= 0) {
    missingRequiredFields.push('سعر البيع الحالي للوحدة (ر.س)');
  }
  if (!isNonNegative(input.productCostSar)) {
    missingRequiredFields.push('تكلفة شراء/تصنيع المنتج (ر.س)');
  }
  if (!isNonNegative(input.packagingCostSar)) {
    missingRequiredFields.push('تكلفة التغليف والتجهيز (ر.س)');
  }
  if (!isNonNegative(input.shippingCostSar)) {
    missingRequiredFields.push('تكلفة الشحن المحمّلة على المتجر (ر.س)');
  }
  if (
    typeof input.targetContributionMarginPercent !== 'number' ||
    !Number.isFinite(input.targetContributionMarginPercent) ||
    input.targetContributionMarginPercent <= 0 ||
    input.targetContributionMarginPercent >= 100
  ) {
    missingRequiredFields.push('هامش الربح المستهدف (%)');
  }

  // Optional applicable order costs (tracked explicitly without fabricating 0 when omitted)
  const hasPaymentPct =
    isNonNegative(input.paymentFeePercent) && input.paymentFeePercent <= 100;
  const hasPaymentFixed = isNonNegative(input.paymentFixedFeeSar);
  const hasAdCost = isNonNegative(input.adCostPerSaleSar);
  const hasOtherCosts = isNonNegative(input.otherCostsSar);

  if (!hasPaymentPct) {
    missingOptionalFields.push('نسبة العمولة / بوابة الدفع (%)');
  }
  if (!hasPaymentFixed) {
    missingOptionalFields.push('العمولة / الرسوم الثابتة للطلب');
  }
  if (!hasAdCost) {
    missingOptionalFields.push('تكلفة الإعلان للطلب');
  }
  if (!hasOtherCosts) {
    missingOptionalFields.push('تكاليف أخرى منطبقة للطلب');
  }

  // Optional / Conditional: Returns & Monthly Fixed OPEX
  const hasReturnRate = isNonNegative(input.returnRatePercent) && input.returnRatePercent <= 100;
  const hasReturnCost = isNonNegative(input.returnHandlingCostPerReturnSar);
  let returnsIncluded = false;
  let expectedReturnCostPerSaleSar: number | null = null;

  if (hasReturnRate && input.returnRatePercent === 0) {
    returnsIncluded = true;
    expectedReturnCostPerSaleSar = 0;
  } else if (hasReturnRate && hasReturnCost) {
    returnsIncluded = true;
    expectedReturnCostPerSaleSar = round2(
      (input.returnRatePercent! / 100) * input.returnHandlingCostPerReturnSar!
    );
    formulasUsedAr.push(
      'متوسط تكلفة المرتجعات للطلب = (نسبة المرتجعات ÷ 100) × تكلفة المرتجع الواحد'
    );
  } else {
    if (!hasReturnRate) {
      missingOptionalFields.push('نسبة المرتجعات (%)');
    }
    if (!hasReturnCost && (!hasReturnRate || input.returnRatePercent! > 0)) {
      missingOptionalFields.push('تكلفة المرتجع الواحد (ر.س)');
    }
  }

  const hasFixedOpex = isNonNegative(input.monthlyFixedOpexSar);
  if (!hasFixedOpex) {
    missingOptionalFields.push('المصاريف التشغيلية الثابتة الشهرية (ر.س)');
  }

  const validatedTargetMargin =
    typeof input.targetContributionMarginPercent === 'number' &&
    Number.isFinite(input.targetContributionMarginPercent)
      ? round2(input.targetContributionMarginPercent)
      : null;

  if (missingRequiredFields.length > 0) {
    return {
      status: 'insufficient_data',
      currencyCode,
      missingRequiredFields,
      missingOptionalFields,
      returnsIncluded,
      costBreakdown: {
        productCostSar: isNonNegative(input.productCostSar) ? round2(input.productCostSar) : null,
        packagingCostSar: isNonNegative(input.packagingCostSar) ? round2(input.packagingCostSar) : null,
        shippingCostSar: isNonNegative(input.shippingCostSar) ? round2(input.shippingCostSar) : null,
        paymentFeeAmountSar: null,
        adCostPerSaleSar: hasAdCost ? round2(input.adCostPerSaleSar!) : null,
        otherCostsSar: hasOtherCosts ? round2(input.otherCostsSar!) : null,
        expectedReturnCostPerSaleSar,
        totalVariableCostPerUnitSar: null,
      },
      profitability: {
        sellingPriceSar:
          isNonNegative(input.sellingPriceSar) && input.sellingPriceSar > 0
            ? round2(input.sellingPriceSar)
            : null,
        contributionMarginPerUnitSar: null,
        contributionMarginPercent: null,
        isSellingAtLoss: null,
      },
      breakEven: {
        status: 'missing_unit_data',
        monthlyFixedOpexSar: hasFixedOpex ? round2(input.monthlyFixedOpexSar!) : null,
        breakEvenUnits: null,
        breakEvenRevenueSar: null,
        noteAr:
          'يتعذر حساب نقطة التعادل لعدم اكتمال بيانات التكلفة المباشرة وسعر البيع؛ لا تُفترض أي بنود مطلوبة مفقودة بصفر.',
      },
      targetPricing: {
        status: 'missing_unit_data',
        targetMarginPercent: validatedTargetMargin,
        recommendedSellingPriceSar: null,
        priceDeltaSar: null,
        noteAr: `يرجى إكمال الحقول المطلوبة التالية: ${missingRequiredFields.join('، ')}.`,
      },
      formulasUsedAr,
    };
  }

  // All required core unit inputs are verified valid numbers
  const sellingPriceSar = round2(input.sellingPriceSar!);
  const productCostSar = round2(input.productCostSar!);
  const packagingCostSar = round2(input.packagingCostSar!);
  const shippingCostSar = round2(input.shippingCostSar!);
  const feeRatio = hasPaymentPct ? input.paymentFeePercent! / 100 : 0;
  const effectiveFixedFeeSar = hasPaymentFixed ? round2(input.paymentFixedFeeSar!) : 0;
  const effectiveAdCostSar = hasAdCost ? round2(input.adCostPerSaleSar!) : 0;
  const effectiveOtherCostsSar = hasOtherCosts ? round2(input.otherCostsSar!) : 0;

  // Suspicious unit economics gate:
  // 1) Extremely large unit figures (> UNIT_SUSPICIOUS_MAX_SAR)
  // 2) Direct product cost alone exceeds selling price (productCostSar > sellingPriceSar)
  const confirmedSet = new Set(input.confirmedClarificationIds ?? []);
  const maxUnitVal = Math.max(
    sellingPriceSar,
    productCostSar,
    packagingCostSar,
    shippingCostSar,
    effectiveFixedFeeSar,
    effectiveAdCostSar,
    effectiveOtherCostsSar
  );
  const outlierConfirmed =
    Boolean(input.allowOutlierConfirmed) || confirmedSet.has('clarify_unit_extreme_value');
  const costExceedsConfirmed =
    Boolean(input.allowCostExceedingPriceConfirmed) ||
    confirmedSet.has('clarify_unit_cost_exceeds_price');

  if (maxUnitVal > UNIT_SUSPICIOUS_MAX_SAR && !outlierConfirmed) {
    const reason = `القيمة المدخلة للوحدة (${maxUnitVal} ${currencyCode}) مرتفعة جداً مقارنة بسقف الوحدة المعتاد (${UNIT_SUSPICIOUS_MAX_SAR}). أوقف نِصاب الحساب مؤقتاً للتأكد من عدم إدخال إجمالي شهري بدلاً من تكلفة القطعة.`;
    return {
      status: 'paused_pending_confirmation',
      currencyCode,
      missingRequiredFields: [],
      missingOptionalFields,
      integrityWarningsAr: [reason],
      pausedReasonAr: reason,
      clarificationRequired: {
        id: 'clarify_unit_extreme_value',
        category: 'extremely_large_value',
        severity: 'blocking',
        fieldKeys: ['productCostSar', 'sellingPriceSar'],
        affectedCalculations: ['unit_economics'],
        originalInputs: {
          sellingPriceSar,
          productCostSar,
          packagingCostSar,
          shippingCostSar,
          adCostPerSaleSar: hasAdCost ? effectiveAdCostSar : null,
          otherCostsSar: hasOtherCosts ? effectiveOtherCostsSar : null,
        },
        issueExplanationAr: reason,
        clarificationQuestionAr: `هل فعلاً سعر/تكلفة الوحدة الواحدة يبلغ (${maxUnitVal} ${currencyCode})؟`,
        canConfirmAsIs: true,
        askedCount: 1,
        status: 'pending',
      },
      returnsIncluded,
      costBreakdown: {
        productCostSar,
        packagingCostSar,
        shippingCostSar,
        paymentFeeAmountSar: null,
        adCostPerSaleSar: hasAdCost ? effectiveAdCostSar : null,
        otherCostsSar: hasOtherCosts ? effectiveOtherCostsSar : null,
        expectedReturnCostPerSaleSar,
        totalVariableCostPerUnitSar: null,
      },
      profitability: {
        sellingPriceSar,
        contributionMarginPerUnitSar: null,
        contributionMarginPercent: null,
        isSellingAtLoss: null,
      },
      breakEven: {
        status: 'missing_unit_data',
        monthlyFixedOpexSar: hasFixedOpex ? round2(input.monthlyFixedOpexSar!) : null,
        breakEvenUnits: null,
        breakEvenRevenueSar: null,
        noteAr: reason,
      },
      targetPricing: {
        status: 'missing_unit_data',
        targetMarginPercent: validatedTargetMargin,
        recommendedSellingPriceSar: null,
        priceDeltaSar: null,
        noteAr: reason,
      },
      formulasUsedAr,
    };
  }

  if (productCostSar > sellingPriceSar && !costExceedsConfirmed) {
    const reason = `تكلفة المنتج وحدها (${productCostSar} ${currencyCode}) تتجاوز سعر البيع (${sellingPriceSar} ${currencyCode})! تم إيقاف الحساب مؤقتاً للتحقق من عدم تبديل الرقمين.`;
    return {
      status: 'paused_pending_confirmation',
      currencyCode,
      missingRequiredFields: [],
      missingOptionalFields,
      integrityWarningsAr: [reason],
      pausedReasonAr: reason,
      clarificationRequired: {
        id: 'clarify_unit_cost_exceeds_price',
        category: 'cost_exceeds_price',
        severity: 'blocking',
        fieldKeys: ['productCostSar', 'sellingPriceSar'],
        affectedCalculations: ['unit_economics'],
        originalInputs: {
          productCostSar,
          packagingCostSar,
          shippingCostSar,
          sellingPriceSar,
        },
        issueExplanationAr: reason,
        clarificationQuestionAr: `هل فعلاً تبيع المنتج بسعر (${sellingPriceSar}) وتكلفته (${productCostSar}) أم هناك خطأ إدخال؟`,
        canConfirmAsIs: true,
        askedCount: 1,
        status: 'pending',
      },
      returnsIncluded,
      costBreakdown: {
        productCostSar,
        packagingCostSar,
        shippingCostSar,
        paymentFeeAmountSar: null,
        adCostPerSaleSar: hasAdCost ? effectiveAdCostSar : null,
        otherCostsSar: hasOtherCosts ? effectiveOtherCostsSar : null,
        expectedReturnCostPerSaleSar,
        totalVariableCostPerUnitSar: null,
      },
      profitability: {
        sellingPriceSar,
        contributionMarginPerUnitSar: null,
        contributionMarginPercent: null,
        isSellingAtLoss: null,
      },
      breakEven: {
        status: 'missing_unit_data',
        monthlyFixedOpexSar: hasFixedOpex ? round2(input.monthlyFixedOpexSar!) : null,
        breakEvenUnits: null,
        breakEvenRevenueSar: null,
        noteAr: reason,
      },
      targetPricing: {
        status: 'missing_unit_data',
        targetMarginPercent: validatedTargetMargin,
        recommendedSellingPriceSar: null,
        priceDeltaSar: null,
        noteAr: reason,
      },
      formulasUsedAr,
    };
  }

  const hasAnyCommission = hasPaymentPct || hasPaymentFixed;
  const paymentFeeAmountSar = hasAnyCommission
    ? round2(sellingPriceSar * feeRatio + effectiveFixedFeeSar)
    : null;
  const effectiveCommissionSar = paymentFeeAmountSar ?? 0;
  const effectiveReturnCost = expectedReturnCostPerSaleSar ?? 0;

  const totalVariableCostPerUnitSar = round2(
    productCostSar +
      packagingCostSar +
      shippingCostSar +
      effectiveCommissionSar +
      effectiveAdCostSar +
      effectiveOtherCostsSar +
      effectiveReturnCost
  );

  const contributionMarginPerUnitSar = round2(
    sellingPriceSar - totalVariableCostPerUnitSar
  );
  const contributionMarginPercent = round2(
    (contributionMarginPerUnitSar / sellingPriceSar) * 100
  );
  const isSellingAtLoss = contributionMarginPerUnitSar <= 0;

  formulasUsedAr.push(
    'إجمالي التكلفة للطلب = تكلفة الشراء + التغليف + الشحن + العمولة + التكاليف الأخرى المنطبقة' +
      (returnsIncluded ? ' + مخصص المرتجعات' : ''),
    'صافي الربح للطلب = سعر البيع - إجمالي التكلفة',
    'هامش الربح (%) = (صافي الربح ÷ سعر البيع) × 100'
  );

  // Break-Even Calculation
  let breakEven: UnitEconomicsResult['breakEven'];
  if (!hasFixedOpex) {
    breakEven = {
      status: 'missing_fixed_opex',
      monthlyFixedOpexSar: null,
      breakEvenUnits: null,
      breakEvenRevenueSar: null,
      noteAr:
        'أدخل المصاريف التشغيلية الثابتة الشهرية لحساب عدد الطلبات المطلوب لنقطة التعادل.',
    };
  } else if (contributionMarginPerUnitSar <= 0) {
    breakEven = {
      status: 'unreachable_negative_margin',
      monthlyFixedOpexSar: round2(input.monthlyFixedOpexSar!),
      breakEvenUnits: null,
      breakEvenRevenueSar: null,
      noteAr:
        'نقطة التعادل غير قابلة للتحقق بالسعر الحالي لأن صافي الربح للطلب صفر أو سالب؛ كل عملية بيع تزيد الخسارة.',
    };
  } else {
    const fixedOpex = round2(input.monthlyFixedOpexSar!);
    const breakEvenUnits = Math.ceil(fixedOpex / contributionMarginPerUnitSar);
    const breakEvenRevenueSar = round2(breakEvenUnits * sellingPriceSar);
    formulasUsedAr.push(
      'نقطة التعادل (عدد الطلبات) = تقريب للأعلى(المصاريف الثابتة الشهرية ÷ صافي الربح للطلب)'
    );
    breakEven = {
      status: 'calculated',
      monthlyFixedOpexSar: fixedOpex,
      breakEvenUnits,
      breakEvenRevenueSar,
      noteAr: `يحتاج المتجر إلى ${breakEvenUnits} طلب شهرياً بمبيعات ${breakEvenRevenueSar} ${currencyCode} لتغطية كافة المصاريف الثابتة والتكاليف المتغيرة.`,
    };
  }

  // Target Selling Price Calculation
  const targetMarginValue = validatedTargetMargin!;
  const targetMarginRatio = targetMarginValue / 100;
  const denominator = 1 - feeRatio - targetMarginRatio;
  let targetPricing: UnitEconomicsResult['targetPricing'];

  if (denominator <= 0.0001) {
    targetPricing = {
      status: 'invalid_margin_and_fee_sum',
      targetMarginPercent: targetMarginValue,
      recommendedSellingPriceSar: null,
      priceDeltaSar: null,
      noteAr:
        'مجموع هامش الربح المستهدف ورسوم العمولة النسبية يساوي أو يتجاوز 100%؛ يرجى خفض الهامش المستهدف.',
    };
  } else {
    const nonPriceDependentCost =
      productCostSar +
      packagingCostSar +
      shippingCostSar +
      effectiveFixedFeeSar +
      effectiveAdCostSar +
      effectiveOtherCostsSar +
      effectiveReturnCost;
    const recommendedSellingPriceSar = round2(nonPriceDependentCost / denominator);
    const priceDeltaSar = round2(recommendedSellingPriceSar - sellingPriceSar);
    formulasUsedAr.push(
      feeRatio > 0
        ? 'السعر المقترح للبيع = التكاليف غير المرتبطة بنسبة السعر ÷ (1 - نسبة العمولة% - الهامش المستهدف%)'
        : 'السعر المقترح للبيع = إجمالي التكلفة ÷ (1 - الهامش المستهدف%)'
    );

    targetPricing = {
      status: 'calculated',
      targetMarginPercent: targetMarginValue,
      recommendedSellingPriceSar,
      priceDeltaSar,
      noteAr:
        priceDeltaSar > 0
          ? `لتحقيق هامش ربح ${targetMarginValue}% بعد التكاليف المدخلة، يلزم رفع السعر بمقدار ${priceDeltaSar} ${currencyCode} ليصبح ${recommendedSellingPriceSar} ${currencyCode}.`
          : `سعرك الحالي يحقق أو يتجاوز هامش الربح المستهدف (${targetMarginValue}%).`,
    };
  }

  return {
    status: returnsIncluded ? 'complete' : 'partial_without_returns',
    currencyCode,
    missingRequiredFields,
    missingOptionalFields,
    returnsIncluded,
    costBreakdown: {
      productCostSar,
      packagingCostSar,
      shippingCostSar,
      paymentFeeAmountSar,
      adCostPerSaleSar: hasAdCost ? effectiveAdCostSar : null,
      otherCostsSar: hasOtherCosts ? effectiveOtherCostsSar : null,
      expectedReturnCostPerSaleSar,
      totalVariableCostPerUnitSar,
    },
    profitability: {
      sellingPriceSar,
      contributionMarginPerUnitSar,
      contributionMarginPercent,
      isSellingAtLoss,
    },
    breakEven,
    targetPricing,
    formulasUsedAr,
  };
}

/**
 * Deterministic BEFORE vs AFTER NISAB Unit Pricing Calculator.
 * 1. Validates raw values strictly (no silent clamping, no negative acceptance, no treating missing delivery as 0).
 * 2. Pauses calculations when known direct costs exceed selling price or extreme outliers exist until confirmed.
 * 3. Separates apparent profit (BEFORE) from modeled suggested selling price (AFTER).
 */
export function calculateBeforeAfterComparison(params: {
  unitExample?: UnitPricingExample;
  targetNetMarginPercent: number;
  assumptions: BeforeAfterAssumptions;
  confirmedClarificationIds?: string[];
  allowCostExceedingPriceConfirmed?: boolean;
  allowOutlierConfirmed?: boolean;
}): BeforeAfterCalculationResult {
  const unit = params.unitExample;
  const assumptions = params.assumptions;
  const targetMargin = params.targetNetMarginPercent;
  const productNameAr = unit?.productNameAr?.trim() || 'المنتج التشخيصي';

  const integrity = validateUnitPricingIntegrity({
    unitExample: unit,
    confirmedClarificationIds: params.confirmedClarificationIds,
    allowCostExceedingPriceConfirmed: params.allowCostExceedingPriceConfirmed,
    allowOutlierConfirmed: params.allowOutlierConfirmed,
    requireAllDirectCosts: true,
  });

  const currencyCode = integrity.currencyCheck.normalizedCode ?? 'SAR';

  const unrecordedLabels: Array<{
    key: keyof BeforeAfterAssumptions;
    labelAr: string;
    isPercent?: boolean;
  }> = [
    { key: 'adCostPerOrderSar', labelAr: 'تكلفة الإعلان للطلب' },
    { key: 'wasteAndReturnPerOrderSar', labelAr: 'الهالك والمرتجعات للطلب' },
    { key: 'paymentFeePercent', labelAr: 'رسوم بوابة الدفع النسبية (%)', isPercent: true },
    { key: 'platformOrFixedFeePerOrderSar', labelAr: 'رسوم المنصة أو التحصيل الثابتة للطلب' },
    { key: 'taxPercent', labelAr: 'الضرائب (%)', isPercent: true },
    { key: 'laborCostPerOrderSar', labelAr: 'تكلفة العمالة / التجهيز للطلب' },
  ];

  const unrecordedCostItemsAr: string[] = [];
  const includedAssumptionsAr: string[] = [];
  const assumptionErrorsAr: string[] = [];
  let modeledAdditionalFixed = 0;
  let modeledPctFees = 0;

  for (const item of unrecordedLabels) {
    const raw = assumptions[item.key];
    if (raw === null || raw === undefined) {
      unrecordedCostItemsAr.push(item.labelAr);
      continue;
    }
    const parsed = parseStrictNumericInput(raw, {
      fieldLabelAr: item.labelAr,
      maxAllowed: item.isPercent ? 99 : undefined,
    });
    if (!parsed.ok) {
      if (parsed.errorMessageAr) assumptionErrorsAr.push(parsed.errorMessageAr);
      continue;
    }
    if (parsed.value !== null) {
      if (item.isPercent) {
        modeledPctFees = round2(modeledPctFees + parsed.value);
        includedAssumptionsAr.push(`${item.labelAr}: ${parsed.value}%`);
      } else {
        modeledAdditionalFixed = round2(modeledAdditionalFixed + parsed.value);
        includedAssumptionsAr.push(`${item.labelAr}: ${parsed.value}`);
      }
    }
  }

  const disclaimerAr =
    'تنبيه منهجي: الربح الظاهري (قبل نِصاب) لا يمثل صافي ربح مؤكداً لأنه يستثني التكاليف غير المسجلة أعلاه، كما أن السعر المقترح والربح المتوقع (بعد نِصاب) مبنيان حصراً على الافتراضات المدخلة وهامش الربح المستهدف وليسا ربحاً فعلياً مضموناً.';

  const emptyAfterNisab = (noteAr: string): BeforeAfterCalculationResult['afterNisab'] => ({
    targetNetMarginPercent: targetMargin,
    assumptionsUsed: assumptions,
    modeledAdditionalFixedCostPerOrderSar: modeledAdditionalFixed,
    modeledPercentageFeesPercent: modeledPctFees,
    modeledTotalUnitCostAtSuggestedPriceSar: null,
    suggestedSellingPriceSar: null,
    projectedNetProfitPerUnitSar: null,
    priceAdjustmentDeltaSar: null,
    includedAssumptionsAr,
    unmodeledCostsMissingAr: unrecordedCostItemsAr,
    projectionBasisNoteAr: noteAr,
  });

  if (integrity.status === 'invalid_input' || assumptionErrorsAr.length > 0) {
    const allErrors = [...integrity.errorsAr, ...assumptionErrorsAr];
    return {
      status: 'invalid_input',
      missingRequiredUnitFieldsAr: integrity.missingFieldsAr,
      integrityWarningsAr: allErrors,
      pausedReasonAr: allErrors.join(' '),
      clarificationRequired: integrity.clarificationRequired,
      currencyCode,
      beforeNisab: {
        productNameAr,
        productCostSar: null,
        packagingCostSar: null,
        deliveryCostSar: null,
        totalKnownDirectCostSar: null,
        sellingPriceSar: null,
        apparentProfitBeforeUnrecordedSar: null,
        apparentMarginPercent: null,
        unrecordedCostItemsAr,
        clarityLabelAr: 'مدخلات غير صالحة — تم إيقاف الحساب',
      },
      afterNisab: emptyAfterNisab(allErrors.join(' ')),
      comparisonSummaryAr: `تم رفض الحساب المالي لوجود مدخلات غير صالحة: ${allErrors.join(' ')}`,
      disclaimerAr,
    };
  }

  const productCost = isNonNegative(unit?.productCostSar) ? round2(unit!.productCostSar!) : null;
  const packagingCost = isNonNegative(unit?.packagingCostSar) ? round2(unit!.packagingCostSar!) : null;
  const deliveryCost = isNonNegative(unit?.deliveryCostSar) ? round2(unit!.deliveryCostSar!) : null;
  const sellingPrice =
    isNonNegative(unit?.sellingPriceSar) && unit!.sellingPriceSar! > 0
      ? round2(unit!.sellingPriceSar!)
      : null;

  if (integrity.status === 'paused_pending_confirmation') {
    const reason = integrity.warningsAr.join(' ');
    return {
      status: 'paused_pending_confirmation',
      missingRequiredUnitFieldsAr: [],
      integrityWarningsAr: integrity.warningsAr,
      pausedReasonAr: reason,
      clarificationRequired: integrity.clarificationRequired,
      currencyCode,
      beforeNisab: {
        productNameAr,
        productCostSar: productCost,
        packagingCostSar: packagingCost,
        deliveryCostSar: deliveryCost,
        totalKnownDirectCostSar: null,
        sellingPriceSar: sellingPrice,
        apparentProfitBeforeUnrecordedSar: null,
        apparentMarginPercent: null,
        unrecordedCostItemsAr,
        clarityLabelAr: 'الحساب متوقف بانتظار تأكيد أو تصحيح التاجر',
      },
      afterNisab: emptyAfterNisab(reason),
      comparisonSummaryAr: reason,
      disclaimerAr,
    };
  }

  if (integrity.status === 'missing_fields') {
    return {
      status: 'insufficient_unit_data',
      missingRequiredUnitFieldsAr: integrity.missingFieldsAr,
      integrityWarningsAr: integrity.warningsAr,
      pausedReasonAr: integrity.warningsAr.join(' '),
      clarificationRequired: integrity.clarificationRequired,
      currencyCode,
      beforeNisab: {
        productNameAr,
        productCostSar: productCost,
        packagingCostSar: packagingCost,
        deliveryCostSar: deliveryCost,
        totalKnownDirectCostSar: null,
        sellingPriceSar: sellingPrice,
        apparentProfitBeforeUnrecordedSar: null,
        apparentMarginPercent: null,
        unrecordedCostItemsAr,
        clarityLabelAr: 'بيانات مثال التسعير غير مكتملة',
      },
      afterNisab: emptyAfterNisab(
        `أدخل ${integrity.missingFieldsAr.join('، ')} لتفعيل المقارنة دون افتراض أي بند بصفر.`
      ),
      comparisonSummaryAr: `تعذر إكمال مقارنة قبل وبعد نِصاب لنقص: ${integrity.missingFieldsAr.join('، ')} (لم يتم افتراض أي قيمة مفقودة بصفر).`,
      disclaimerAr,
    };
  }

  const totalKnownDirectCostSar = round2(productCost! + packagingCost! + deliveryCost!);
  const apparentProfitBeforeUnrecordedSar = round2(sellingPrice! - totalKnownDirectCostSar);
  const apparentMarginPercent = round2((apparentProfitBeforeUnrecordedSar / sellingPrice!) * 100);

  const hasValidTarget =
    typeof targetMargin === 'number' &&
    Number.isFinite(targetMargin) &&
    targetMargin > 0 &&
    targetMargin < 100;
  const denominator = hasValidTarget ? 1 - modeledPctFees / 100 - targetMargin / 100 : 0;

  if (!hasValidTarget || denominator <= 0.0001) {
    return {
      status: 'invalid_target_margin',
      missingRequiredUnitFieldsAr: [],
      currencyCode,
      beforeNisab: {
        productNameAr,
        productCostSar: productCost,
        packagingCostSar: packagingCost,
        deliveryCostSar: deliveryCost,
        totalKnownDirectCostSar,
        sellingPriceSar: sellingPrice,
        apparentProfitBeforeUnrecordedSar,
        apparentMarginPercent,
        unrecordedCostItemsAr,
        clarityLabelAr: 'ربح ظاهري قبل المصاريف غير المسجلة',
      },
      afterNisab: emptyAfterNisab(
        'مجموع هامش الربح المستهدف والرسوم النسبية يساوي أو يتجاوز 100%؛ خفّض الهامش المستهدف.'
      ),
      comparisonSummaryAr:
        'الربح الظاهري محسوب من التكاليف المباشرة فقط، لكن تعذر حساب السعر المقترح لأن مجموع الهامش والرسوم النسبية غير صالح.',
      disclaimerAr,
    };
  }

  const fixedUnitBase = round2(totalKnownDirectCostSar + modeledAdditionalFixed);
  const suggestedSellingPriceSar = round2(fixedUnitBase / denominator);
  const modeledPctAmount = round2(suggestedSellingPriceSar * (modeledPctFees / 100));
  const modeledTotalUnitCostAtSuggestedPriceSar = round2(fixedUnitBase + modeledPctAmount);
  const projectedNetProfitPerUnitSar = round2(
    suggestedSellingPriceSar - modeledTotalUnitCostAtSuggestedPriceSar
  );
  const priceAdjustmentDeltaSar = round2(suggestedSellingPriceSar - sellingPrice!);

  const projectionBasisNoteAr =
    includedAssumptionsAr.length > 0
      ? `تم احتساب السعر المقترح بدمج التكاليف المباشرة (${totalKnownDirectCostSar}) + الافتراضات المدخلة (${includedAssumptionsAr.join('، ')}) مع هامش مستهدف ${targetMargin}%.`
      : `لم تدخل أي افتراضات للإعلان أو الهالك أو الرسوم؛ لذا فإن السعر المقترح يطبّق هامش ${targetMargin}% على التكاليف المباشرة (${totalKnownDirectCostSar}) فقط، وما زالت البنود الناقصة غير محمّلة على السعر.`;

  const comparisonSummaryAr =
    unrecordedCostItemsAr.length > 0
      ? `قبل نِصاب: ربح ظاهري ${apparentProfitBeforeUnrecordedSar} (${apparentMarginPercent}%) دون احتساب ${unrecordedCostItemsAr.length} بنود غير مسجلة. بعد نِصاب (وفق الافتراضات المدخلة): السعر المقترح ${suggestedSellingPriceSar} يحقق ربحاً متوقعاً قدره ${projectedNetProfitPerUnitSar} للوحدة (فارق ${priceAdjustmentDeltaSar > 0 ? `+${priceAdjustmentDeltaSar}` : priceAdjustmentDeltaSar}).`
      : `قبل نِصاب: ربح ظاهري ${apparentProfitBeforeUnrecordedSar} قبل ${includedAssumptionsAr.length} مصاريف مدمجة. بعد نِصاب: السعر المقترح ${suggestedSellingPriceSar} لتحقيق هامش صافي مستهدف ${targetMargin}% بربح متوقع ${projectedNetProfitPerUnitSar}.`;

  return {
    status: 'calculated',
    missingRequiredUnitFieldsAr: [],
    currencyCode,
    beforeNisab: {
      productNameAr,
      productCostSar: productCost,
      packagingCostSar: packagingCost,
      deliveryCostSar: deliveryCost,
      totalKnownDirectCostSar,
      sellingPriceSar: sellingPrice,
      apparentProfitBeforeUnrecordedSar,
      apparentMarginPercent,
      unrecordedCostItemsAr,
      clarityLabelAr: 'ربح ظاهري قبل المصاريف غير المسجلة',
    },
    afterNisab: {
      targetNetMarginPercent: targetMargin,
      assumptionsUsed: assumptions,
      modeledAdditionalFixedCostPerOrderSar: modeledAdditionalFixed,
      modeledPercentageFeesPercent: modeledPctFees,
      modeledTotalUnitCostAtSuggestedPriceSar,
      suggestedSellingPriceSar,
      projectedNetProfitPerUnitSar,
      priceAdjustmentDeltaSar,
      includedAssumptionsAr,
      unmodeledCostsMissingAr: unrecordedCostItemsAr,
      projectionBasisNoteAr,
    },
    comparisonSummaryAr,
    disclaimerAr,
  };
}

/**
 * Generates a deterministic Arabic low-profit-margin alert strictly when:
 * 1) All required unit calculation values are verified and valid (never on missing/invalid/paused inputs)
 * 2) Calculated profit margin (%) is strictly below the merchant's target margin (%)
 * All numbers and practical actions are strictly grounded in provided verified cost & pricing inputs.
 */
export function buildLowProfitMarginAlert(
  unitEconomics: UnitEconomicsResult | null | undefined
): LowProfitMarginAlert | null {
  if (!unitEconomics) return null;

  if (
    unitEconomics.status !== 'complete' &&
    unitEconomics.status !== 'partial_without_returns'
  ) {
    return null;
  }

  const actualMarginPercent = unitEconomics.profitability.contributionMarginPercent;
  const actualNetProfitPerUnit = unitEconomics.profitability.contributionMarginPerUnitSar;
  const sellingPrice = unitEconomics.profitability.sellingPriceSar;
  const totalCostPerUnit = unitEconomics.costBreakdown.totalVariableCostPerUnitSar;
  const targetMarginPercent = unitEconomics.targetPricing.targetMarginPercent;

  if (
    actualMarginPercent === null ||
    actualNetProfitPerUnit === null ||
    sellingPrice === null ||
    totalCostPerUnit === null ||
    unitEconomics.targetPricing.status !== 'calculated' ||
    targetMarginPercent === null
  ) {
    return null;
  }

  // Trigger alert strictly when actual calculated profit margin is below target margin
  if (actualMarginPercent >= targetMarginPercent) {
    return null;
  }

  const currencyCode = unitEconomics.currencyCode ?? 'SAR';
  const currencySymbol =
    SUPPORTED_CURRENCIES[currencyCode as SupportedCurrencyCode]?.symbolAr ?? currencyCode;
  const marginGapPercent = round2(targetMarginPercent - actualMarginPercent);
  const recommendedSellingPrice = unitEconomics.targetPricing.recommendedSellingPriceSar;
  const isLossOrZero =
    unitEconomics.profitability.isSellingAtLoss === true || actualMarginPercent <= 0;

  // Identify highest provided operational variable cost driver (never reference null/omitted costs)
  const costDrivers: Array<{ labelAr: string; actionLabelAr: string; value: number }> = [];
  if (
    unitEconomics.costBreakdown.shippingCostSar !== null &&
    unitEconomics.costBreakdown.shippingCostSar > 0
  ) {
    costDrivers.push({
      labelAr: 'تكلفة الشحن / التوصيل',
      actionLabelAr: 'مراجعة تكلفة الشحن والتوصيل أو تقليل كلفة البوليصة',
      value: unitEconomics.costBreakdown.shippingCostSar,
    });
  }
  if (
    unitEconomics.costBreakdown.packagingCostSar !== null &&
    unitEconomics.costBreakdown.packagingCostSar > 0
  ) {
    costDrivers.push({
      labelAr: 'تكلفة التغليف',
      actionLabelAr: 'مراجعة تكلفة التغليف ومواد التجهيز لكل طلب',
      value: unitEconomics.costBreakdown.packagingCostSar,
    });
  }
  if (
    unitEconomics.costBreakdown.paymentFeeAmountSar !== null &&
    unitEconomics.costBreakdown.paymentFeeAmountSar > 0
  ) {
    costDrivers.push({
      labelAr: 'عمولة الدفع / المنصة',
      actionLabelAr: 'مراجعة عمولة الدفع الإلكتروني أو طريقة التحصيل',
      value: unitEconomics.costBreakdown.paymentFeeAmountSar,
    });
  }
  if (
    unitEconomics.costBreakdown.adCostPerSaleSar !== null &&
    unitEconomics.costBreakdown.adCostPerSaleSar > 0
  ) {
    costDrivers.push({
      labelAr: 'تكلفة الإعلان للطلب',
      actionLabelAr: 'مراجعة تكلفة الاستحواذ الإعلاني لكل طلب',
      value: unitEconomics.costBreakdown.adCostPerSaleSar,
    });
  }
  if (
    unitEconomics.costBreakdown.otherCostsSar !== null &&
    unitEconomics.costBreakdown.otherCostsSar > 0
  ) {
    costDrivers.push({
      labelAr: 'التكاليف الأخرى للطلب',
      actionLabelAr: 'مراجعة التكاليف التشغيلية الأخرى المحملة على الطلب',
      value: unitEconomics.costBreakdown.otherCostsSar,
    });
  }

  costDrivers.sort((a, b) => b.value - a.value);
  const topOperationalDriver = costDrivers[0] ?? null;

  const titleAr = isLossOrZero
    ? 'تنبيه حرج: هامش الربح الفعلي صفر أو بخسارة وأقل من المستهدف'
    : 'تنبيه: هامش الربح الفعلي أقل من الهامش المستهدف';

  const explanationAr = isLossOrZero
    ? `هامش الربح المحسوب حالياً هو ${actualMarginPercent}% (صافي ${actualNetProfitPerUnit} ${currencySymbol} للطلب) وهو أقل من الهامش المستهدف (${targetMarginPercent}%) بفجوة ${marginGapPercent}%؛ لأن إجمالي التكلفة (${totalCostPerUnit} ${currencySymbol}) يلتهم سعر البيع (${sellingPrice} ${currencySymbol}) بالكامل أو يتجاوزه.`
    : `هامش الربح الفعلي للطلب هو ${actualMarginPercent}% (بصافي ربح ${actualNetProfitPerUnit} ${currencySymbol}) مقابل هامش مستهدف ${targetMarginPercent}%، أي أن هناك فجوة بمقدار ${marginGapPercent} نقطة مئوية دون الهدف المطلوب.`;

  let recommendedActionAr = '';
  if (recommendedSellingPrice !== null && recommendedSellingPrice > sellingPrice) {
    const priceDiff = round2(recommendedSellingPrice - sellingPrice);
    if (topOperationalDriver) {
      recommendedActionAr = `الإجراء العملي: عدّل سعر البيع من ${sellingPrice} إلى ${recommendedSellingPrice} ${currencySymbol} (+${priceDiff} ${currencySymbol}) لتحقيق هامش ${targetMarginPercent}%، أو اعمل على ${topOperationalDriver.actionLabelAr} (${topOperationalDriver.value} ${currencySymbol} للطلب حالياً).`;
    } else if (
      unitEconomics.costBreakdown.productCostSar !== null &&
      unitEconomics.costBreakdown.productCostSar > 0
    ) {
      recommendedActionAr = `الإجراء العملي: عدّل سعر البيع من ${sellingPrice} إلى ${recommendedSellingPrice} ${currencySymbol} (+${priceDiff} ${currencySymbol}) لتحقيق هامش ${targetMarginPercent}%، أو تفاوض على خفض تكلفة شراء المنتج (${unitEconomics.costBreakdown.productCostSar} ${currencySymbol}).`;
    } else {
      recommendedActionAr = `الإجراء العملي: ارفع سعر البيع نحو السعر المقترح ${recommendedSellingPrice} ${currencySymbol} (+${priceDiff} ${currencySymbol}) للوصول إلى الهامش المستهدف ${targetMarginPercent}%.`;
    }
  } else if (topOperationalDriver) {
    recommendedActionAr = `الإجراء العملي: ركّز على ${topOperationalDriver.actionLabelAr} (${topOperationalDriver.value} ${currencySymbol}) لرفع هامش الربح من ${actualMarginPercent}% نحو ${targetMarginPercent}%.`;
  } else {
    recommendedActionAr = `الإجراء العملي: راجع بنود التكلفة المباشرة (${totalCostPerUnit} ${currencySymbol}) أو عدّل سعر البيع لتقليص الفجوة البالغة ${marginGapPercent}% نحو الهدف (${targetMarginPercent}%).`;
  }

  return {
    severity: isLossOrZero ? 'critical' : 'warning',
    actualMarginPercent,
    targetMarginPercent,
    marginGapPercent,
    actualNetProfitPerUnit,
    sellingPrice,
    totalCostPerUnit,
    recommendedSellingPrice,
    currencyCode,
    titleAr,
    explanationAr,
    recommendedActionAr,
  };
}

