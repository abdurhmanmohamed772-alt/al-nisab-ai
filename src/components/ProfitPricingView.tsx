/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  FileUp,
  Info,
  Printer,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  calculateBeforeAfterComparison,
  calculateUnitEconomics,
  deriveUnitEconomicsFromAnswers,
  formatExecutiveReportMarkdown,
  generateNisabExecutiveReport,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  parseStrictNumericInput,
  SmartImportExtractedData,
  SUPPORTED_CURRENCIES,
  SupportedCurrencyCode,
  validateCurrencyCode,
} from '../core/nisab';
import { SmartImportModal } from './SmartImportModal';

interface ProfitPricingViewProps {
  answers: NisabDiagnosticAnswers | null;
  analysis: NisabAnalysisResult | null;
  onStartWizard: (stepIndex?: number) => void;
}

function fmtMoney(val: number, symbolAr = 'ر.س'): string {
  return `${new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(val)} ${symbolAr}`;
}

function StrictCalcField({
  id,
  label,
  value,
  onValidChange,
  onInvalidStateChange,
  placeholder,
  disabled = false,
  minAllowed,
  maxAllowed,
  requiredValue = false,
  className = '',
  labelClassName = 'mb-1 block text-xs font-semibold text-[#123B70]',
}: {
  id: string;
  label: string;
  value: number | null;
  onValidChange: (val: number | null) => void;
  onInvalidStateChange: (id: string, err: string | null) => void;
  placeholder?: string;
  disabled?: boolean;
  minAllowed?: number;
  maxAllowed?: number;
  requiredValue?: boolean;
  className?: string;
  labelClassName?: string;
}) {
  const [rawText, setRawText] = useState<string>(value === null ? '' : String(value));
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const lastEmittedRef = useRef<number | null>(value);

  useEffect(() => {
    if (disabled) {
      setRawText('');
      setErrorAr(null);
      onInvalidStateChange(id, null);
      lastEmittedRef.current = null;
      return;
    }
    if (value !== lastEmittedRef.current) {
      setRawText(value === null ? '' : String(value));
      setErrorAr(null);
      onInvalidStateChange(id, null);
      lastEmittedRef.current = value;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, disabled]);

  return (
    <div>
      <label htmlFor={id} className={labelClassName}>
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={disabled ? '' : rawText}
        placeholder={placeholder}
        onChange={(e) => {
          const raw = e.target.value;
          setRawText(raw);
          if (raw.trim() === '') {
            if (requiredValue) {
              const reqErr = `حقل "${label}" مطلوب ولا يُفترض بصفر.`;
              setErrorAr(reqErr);
              onInvalidStateChange(id, reqErr);
              return;
            }
            setErrorAr(null);
            onInvalidStateChange(id, null);
            lastEmittedRef.current = null;
            onValidChange(null);
            return;
          }
          const parsed = parseStrictNumericInput(raw, {
            fieldLabelAr: label,
            allowNegative: false,
            minAllowed,
            maxAllowed,
          });
          if (!parsed.ok) {
            const msg = parsed.errorMessageAr ?? `قيمة "${label}" غير صالحة.`;
            setErrorAr(msg);
            onInvalidStateChange(id, msg);
            return;
          }
          setErrorAr(null);
          onInvalidStateChange(id, null);
          lastEmittedRef.current = parsed.value;
          onValidChange(parsed.value);
        }}
        className={`${className} ${
          errorAr ? 'border-[#D64545] bg-[#FDF1F1]' : 'border-[#CBD5E1]'
        }`}
      />
      {errorAr && (
        <p role="alert" className="mt-1 text-[11px] font-semibold text-[#D64545]">
          {errorAr}
        </p>
      )}
    </div>
  );
}

export function ProfitPricingView({
  answers,
  analysis,
  onStartWizard,
}: ProfitPricingViewProps) {
  const [currencyCode, setCurrencyCode] = useState<SupportedCurrencyCode>(
    validateCurrencyCode(answers?.currencyCode ?? answers?.q1BusinessProfile.currencyCode)
      .normalizedCode ?? 'SAR'
  );
  const currencySymbol = SUPPORTED_CURRENCIES[currencyCode]?.symbolAr ?? 'ر.س';
  const fmtSar = (val: number) => fmtMoney(val, currencySymbol);

  const [sellingPrice, setSellingPrice] = useState<number | null>(null);
  const [productCost, setProductCost] = useState<number | null>(null);
  const [packagingCost, setPackagingCost] = useState<number | null>(null);
  const [shippingCost, setShippingCost] = useState<number | null>(null);
  const [paymentFeePercent, setPaymentFeePercent] = useState<number | null>(null);
  const [paymentFixedFee, setPaymentFixedFee] = useState<number | null>(null);
  const [adCostPerSale, setAdCostPerSale] = useState<number | null>(null);
  const [otherCosts, setOtherCosts] = useState<number | null>(null);
  const [includeReturns, setIncludeReturns] = useState<boolean>(false);
  const [returnRatePercent, setReturnRatePercent] = useState<number | null>(null);
  const [returnHandlingCost, setReturnHandlingCost] = useState<number | null>(null);
  const [monthlyFixedOpex, setMonthlyFixedOpex] = useState<number | null>(null);
  const [targetMarginPercent, setTargetMarginPercent] = useState<number>(30);
  const [copiedReport, setCopiedReport] = useState<boolean>(false);
  const [smartImportOpen, setSmartImportOpen] = useState<boolean>(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  // Strict invalid-input tracking & explicit pause confirmations (zero silent clamping)
  const [baErrors, setBaErrors] = useState<Record<string, string | null>>({});
  const [unitErrors, setUnitErrors] = useState<Record<string, string | null>>({});
  const [allowBaSuspiciousConfirmed, setAllowBaSuspiciousConfirmed] = useState<boolean>(false);
  const [allowUnitSuspiciousConfirmed, setAllowUnitSuspiciousConfirmed] = useState<boolean>(false);

  const handleBaErrorChange = (id: string, err: string | null) => {
    setBaErrors((prev) => (prev[id] === err ? prev : { ...prev, [id]: err }));
  };
  const handleUnitErrorChange = (id: string, err: string | null) => {
    setUnitErrors((prev) => (prev[id] === err ? prev : { ...prev, [id]: err }));
  };

  // Interactive What-If Simulator sliders state
  const [simPrice, setSimPrice] = useState<number>(120);
  const [simAdCost, setSimAdCost] = useState<number>(20);
  const [simReturnRate, setSimReturnRate] = useState<number>(5);

  // Interactive BEFORE vs AFTER NISAB Calculator state (zero silent defaults)
  const [baProductName, setBaProductName] = useState<string>('المنتج الأساسي');
  const [baProductCost, setBaProductCost] = useState<number | null>(null);
  const [baPackagingCost, setBaPackagingCost] = useState<number | null>(null);
  const [baDeliveryCost, setBaDeliveryCost] = useState<number | null>(null);
  const [baSellingPrice, setBaSellingPrice] = useState<number | null>(null);
  const [baTargetMargin, setBaTargetMargin] = useState<number>(25);
  const [baAdCost, setBaAdCost] = useState<number | null>(null);
  const [baWasteReturn, setBaWasteReturn] = useState<number | null>(null);
  const [baPaymentFeePct, setBaPaymentFeePct] = useState<number | null>(null);
  const [baFixedFee, setBaFixedFee] = useState<number | null>(null);
  const [baTaxPct, setBaTaxPct] = useState<number | null>(null);
  const [baLaborCost, setBaLaborCost] = useState<number | null>(null);

  useEffect(() => {
    if (answers?.currencyCode || answers?.q1BusinessProfile.currencyCode) {
      const nextCur =
        validateCurrencyCode(answers.currencyCode ?? answers.q1BusinessProfile.currencyCode)
          .normalizedCode ?? 'SAR';
      setCurrencyCode(nextCur);
    }
    const unitEx = answers?.q3CogsPricing.unitExample;
    setBaProductName(unitEx?.productNameAr?.trim() || 'المنتج الأساسي');
    setBaProductCost(unitEx?.productCostSar ?? null);
    setBaPackagingCost(unitEx?.packagingCostSar ?? null);
    setBaDeliveryCost(unitEx?.deliveryCostSar ?? null);
    setBaSellingPrice(
      unitEx?.sellingPriceSar ?? answers?.q1BusinessProfile.averageSellingPriceSar ?? null
    );
    setBaAdCost(null);
    setBaWasteReturn(null);
    setBaPaymentFeePct(null);
    setBaFixedFee(null);
    setBaTaxPct(null);
    setBaLaborCost(null);
    setAllowBaSuspiciousConfirmed(false);
    setAllowUnitSuspiciousConfirmed(false);
  }, [answers]);

  useEffect(() => {
    if (!answers) {
      setSellingPrice(null);
      setProductCost(null);
      setPackagingCost(null);
      setShippingCost(null);
      setPaymentFeePercent(null);
      setPaymentFixedFee(null);
      setAdCostPerSale(null);
      setOtherCosts(null);
      setMonthlyFixedOpex(null);
      setIncludeReturns(false);
      setReturnRatePercent(null);
      setReturnHandlingCost(null);
      return;
    }

    const derived = deriveUnitEconomicsFromAnswers(answers);
    setSellingPrice(derived.sellingPriceSar);
    setProductCost(derived.productCostSar);
    setPackagingCost(derived.packagingCostSar ?? null);
    setShippingCost(derived.shippingCostSar ?? null);
    setPaymentFeePercent(derived.paymentFeePercent ?? null);
    setPaymentFixedFee(derived.paymentFixedFeeSar ?? null);
    setAdCostPerSale(derived.adCostPerSaleSar);
    setOtherCosts(derived.otherCostsSar ?? null);
    setMonthlyFixedOpex(derived.monthlyFixedOpexSar);
    setIncludeReturns(false);
    setReturnRatePercent(null);
    setReturnHandlingCost(null);
  }, [answers]);

  // Keep What-If sliders anchored cleanly whenever baseline values change
  useEffect(() => {
    setSimPrice(sellingPrice ?? 120);
    setSimAdCost(adCostPerSale ?? 20);
    setSimReturnRate(includeReturns ? returnRatePercent ?? 5 : 0);
  }, [sellingPrice, adCostPerSale, includeReturns, returnRatePercent]);

  const handleApplySmartImport = (extracted: SmartImportExtractedData) => {
    const derivedAvgPrice =
      extracted.averageSellingPriceSar ??
      (extracted.monthlyRevenueSar && extracted.monthlyOrdersCount
        ? Math.round((extracted.monthlyRevenueSar / extracted.monthlyOrdersCount) * 100) / 100
        : null);

    const derivedUnitProductCost =
      extracted.monthlyCogsSar && extracted.monthlyOrdersCount
        ? Math.round((extracted.monthlyCogsSar / extracted.monthlyOrdersCount) * 100) / 100
        : extracted.estimatedCogsPercent !== null && derivedAvgPrice !== null
        ? Math.round(((derivedAvgPrice * extracted.estimatedCogsPercent) / 100) * 100) / 100
        : null;

    const derivedAdPerSale =
      extracted.monthlyMarketingSpendSar !== null && extracted.monthlyOrdersCount
        ? Math.round((extracted.monthlyMarketingSpendSar / extracted.monthlyOrdersCount) * 100) /
          100
        : null;

    if (derivedAvgPrice !== null) setSellingPrice(derivedAvgPrice);
    if (derivedUnitProductCost !== null) setProductCost(derivedUnitProductCost);
    if (extracted.unitPackagingCostSar !== null) setPackagingCost(extracted.unitPackagingCostSar);
    if (extracted.unitShippingCostSar !== null) setShippingCost(extracted.unitShippingCostSar);
    if (extracted.paymentFeePercent !== null) setPaymentFeePercent(extracted.paymentFeePercent);
    if (derivedAdPerSale !== null) setAdCostPerSale(derivedAdPerSale);
    if (extracted.monthlyFixedOpexSar !== null) setMonthlyFixedOpex(extracted.monthlyFixedOpexSar);
    if (extracted.returnRatePercent !== null) {
      setIncludeReturns(true);
      setReturnRatePercent(extracted.returnRatePercent);
      setReturnHandlingCost((prev) => prev ?? extracted.unitShippingCostSar ?? 20);
    }

    setImportFeedback(extracted.extractionNotesAr);
  };

  const activeBaErrors = Object.values(baErrors).filter((e): e is string => Boolean(e));
  const activeUnitErrors = Object.values(unitErrors).filter((e): e is string => Boolean(e));

  const unitResult = calculateUnitEconomics({
    sellingPriceSar: sellingPrice,
    productCostSar: productCost,
    packagingCostSar: packagingCost,
    shippingCostSar: shippingCost,
    paymentFeePercent,
    paymentFixedFeeSar: paymentFixedFee,
    adCostPerSaleSar: adCostPerSale,
    otherCostsSar: otherCosts,
    returnRatePercent: includeReturns ? returnRatePercent : null,
    returnHandlingCostPerReturnSar: includeReturns ? returnHandlingCost : null,
    monthlyFixedOpexSar: monthlyFixedOpex,
    targetContributionMarginPercent: targetMarginPercent,
    currencyCode,
    allowCostExceedingPriceConfirmed: allowUnitSuspiciousConfirmed,
    allowOutlierConfirmed: allowUnitSuspiciousConfirmed,
  });

  const beforeAfterResult = calculateBeforeAfterComparison({
    unitExample: {
      productNameAr: baProductName,
      productCostSar: baProductCost,
      packagingCostSar: baPackagingCost,
      deliveryCostSar: baDeliveryCost,
      sellingPriceSar: baSellingPrice,
      currencyCode,
    },
    targetNetMarginPercent: baTargetMargin,
    assumptions: {
      adCostPerOrderSar: baAdCost,
      wasteAndReturnPerOrderSar: baWasteReturn,
      paymentFeePercent: baPaymentFeePct,
      platformOrFixedFeePerOrderSar: baFixedFee,
      taxPercent: baTaxPct,
      laborCostPerOrderSar: baLaborCost,
    },
    allowCostExceedingPriceConfirmed: allowBaSuspiciousConfirmed,
    allowOutlierConfirmed: allowBaSuspiciousConfirmed,
  });

  // What-If Simulator live calculation (Zero-Fabrication: requires valid confirmed baseline fields)
  const unitResultReadyForSim =
    activeUnitErrors.length === 0 &&
    (unitResult.status === 'complete' || unitResult.status === 'partial_without_returns');
  const baseSimSelling = unitResultReadyForSim ? sellingPrice! : 0;
  const baseSimProduct = unitResultReadyForSim ? productCost! : 0;
  const baseSimPackaging = unitResultReadyForSim ? packagingCost! : 0;
  const baseSimShipping = unitResultReadyForSim ? shippingCost! : 0;
  const baseSimPayPct = unitResultReadyForSim ? paymentFeePercent : null;
  const baseSimPayFix = unitResultReadyForSim ? paymentFixedFee : null;
  const baseSimAd = unitResultReadyForSim ? (adCostPerSale ?? 0) : 0;
  const baseSimOther = unitResultReadyForSim ? otherCosts : null;
  const baseSimFixedOpex = monthlyFixedOpex;
  const monthlyOrdersBasis = answers?.q2SalesRevenue.monthlyOrdersCount ?? null;

  const effectiveSimReturnHandling =
    simReturnRate > 0 ? returnHandlingCost ?? (baseSimShipping > 0 ? baseSimShipping : null) : 0;

  const baselineSimResult = unitResultReadyForSim
    ? unitResult
    : null;

  const liveSimResult = unitResultReadyForSim
    ? calculateUnitEconomics({
        sellingPriceSar: simPrice,
        productCostSar: baseSimProduct,
        packagingCostSar: baseSimPackaging,
        shippingCostSar: baseSimShipping,
        paymentFeePercent: baseSimPayPct,
        paymentFixedFeeSar: baseSimPayFix,
        adCostPerSaleSar: simAdCost,
        otherCostsSar: baseSimOther,
        returnRatePercent: simReturnRate > 0 ? simReturnRate : null,
        returnHandlingCostPerReturnSar: effectiveSimReturnHandling,
        monthlyFixedOpexSar: baseSimFixedOpex,
        targetContributionMarginPercent: targetMarginPercent,
      })
    : null;

  const baseMonthlyProfit =
    baselineSimResult &&
    baselineSimResult.profitability.contributionMarginPerUnitSar !== null &&
    monthlyOrdersBasis !== null &&
    baseSimFixedOpex !== null
      ? Math.round(
          baselineSimResult.profitability.contributionMarginPerUnitSar * monthlyOrdersBasis -
            baseSimFixedOpex
        )
      : null;
  const liveMonthlyProfit =
    liveSimResult &&
    liveSimResult.profitability.contributionMarginPerUnitSar !== null &&
    monthlyOrdersBasis !== null &&
    baseSimFixedOpex !== null
      ? Math.round(
          liveSimResult.profitability.contributionMarginPerUnitSar * monthlyOrdersBasis -
            baseSimFixedOpex
        )
      : null;
  const monthlyProfitDelta =
    baseMonthlyProfit !== null && liveMonthlyProfit !== null
      ? liveMonthlyProfit - baseMonthlyProfit
      : null;

  const revenue = answers?.q2SalesRevenue.monthlyRevenueSar ?? null;
  const exactCogs = answers?.q3CogsPricing.monthlyCogsSar ?? null;
  const estCogsPercent = answers?.q3CogsPricing.estimatedCogsPercent ?? null;
  const resolvedCogs =
    exactCogs !== null
      ? exactCogs
      : revenue !== null && estCogsPercent !== null
      ? Math.round((revenue * estCogsPercent) / 100)
      : null;
  const fixedOpex = answers?.q4OperatingExpenses.monthlyFixedOpexSar ?? null;
  const adSpend = answers?.q4OperatingExpenses.monthlyMarketingSpendSar ?? null;

  const opNetFact = analysis?.financialSnapshot.calculatedFacts.find(
    (f) => f.key === 'operating_net_profit'
  );
  const opNetEst = analysis?.financialSnapshot.estimates.find(
    (e) => e.key === 'estimated_operating_net_profit'
  );
  const resolvedOpNet = opNetFact?.value ?? opNetEst?.estimatedValue ?? null;

  const chartItems = [
    revenue !== null
      ? { label: 'المبيعات الشهرية', value: revenue, color: '#123B70', isEst: false }
      : null,
    resolvedCogs !== null
      ? {
          label: 'تكلفة المنتجات',
          value: resolvedCogs,
          color: '#2878D0',
          isEst: exactCogs === null,
        }
      : null,
    fixedOpex !== null
      ? { label: 'المصاريف الثابتة', value: fixedOpex, color: '#64748B', isEst: false }
      : null,
    adSpend !== null
      ? { label: 'التسويق والإعلانات', value: adSpend, color: '#60A5FA', isEst: false }
      : null,
    resolvedOpNet !== null
      ? {
          label: resolvedOpNet >= 0 ? 'صافي التشغيل' : 'عجز تشغيلي',
          value: Math.abs(resolvedOpNet),
          color: resolvedOpNet >= 0 ? '#16865B' : '#D64545',
          isEst: opNetFact === undefined,
        }
      : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);

  const maxChartVal = chartItems.reduce((m, item) => Math.max(m, item.value), 1);

  const executiveReport =
    answers && analysis
      ? generateNisabExecutiveReport({
          answers,
          analysis,
          unitEconomicsOverrides: {
            sellingPriceSar: sellingPrice,
            productCostSar: productCost,
            packagingCostSar: packagingCost,
            shippingCostSar: shippingCost,
            paymentFeePercent,
            paymentFixedFeeSar: paymentFixedFee,
            adCostPerSaleSar: adCostPerSale,
            otherCostsSar: otherCosts,
            returnRatePercent: includeReturns ? returnRatePercent : null,
            returnHandlingCostPerReturnSar: includeReturns ? returnHandlingCost : null,
            monthlyFixedOpexSar: monthlyFixedOpex,
            targetContributionMarginPercent: targetMarginPercent,
          },
        })
      : null;

  const handleCopyReport = async () => {
    if (!executiveReport) return;
    const md = formatExecutiveReportMarkdown(executiveReport);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="space-y-6">
      {/* Unified Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-2xl font-bold text-[#123B70]">حاسبة الأرباح والتسعير</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="calc-currency-select" className="sr-only">
            العملة
          </label>
          <select
            id="calc-currency-select"
            value={currencyCode}
            onChange={(e) => setCurrencyCode(e.target.value as SupportedCurrencyCode)}
            className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#123B70] focus:border-[#2878D0] focus:outline-none"
          >
            {Object.values(SUPPORTED_CURRENCIES).map((cur) => (
              <option key={cur.code} value={cur.code}>
                {cur.code} ({cur.symbolAr})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setSmartImportOpen(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#2878D0]/40 bg-[#E8F2FF] px-3.5 py-1.5 text-xs font-bold text-[#123B70] hover:bg-[#D8E9FF] transition-colors whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
            <span>استيراد البيانات</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#123B70] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0E2E59] transition-colors whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5 text-[#E8F2FF]" aria-hidden="true" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {importFeedback && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#16865B]/25 bg-[#EBF7F2] px-4 py-2.5 text-xs text-[#16865B] print:hidden">
          <span>{importFeedback}</span>
          <button
            type="button"
            onClick={() => setImportFeedback(null)}
            className="font-bold hover:underline"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* BEFORE NISAB vs AFTER NISAB Financial Calculator */}
      <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print-avoid-break">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#D8E2F0] pb-4">
          <div>
            <h2 className="text-lg font-bold text-[#123B70]">مقارنة التسعير (قبل وبعد نِصاب)</h2>
          </div>
        </div>

        {/* Inputs Row: Direct Costs & Editable Assumptions */}
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
              <p className="mb-3 text-xs font-bold text-[#123B70]">
                1. التكاليف المباشرة وسعر البيع الحالي
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <StrictCalcField
                  id="ba-prod"
                  label="تكلفة المنتج المباشرة"
                  labelClassName="mb-1 block text-[11px] font-semibold text-[#475569]"
                  value={baProductCost}
                  placeholder="0"
                  onValidChange={(val) => {
                    setAllowBaSuspiciousConfirmed(false);
                    setBaProductCost(val);
                  }}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
                <StrictCalcField
                  id="ba-pkg"
                  label="تكلفة التغليف"
                  labelClassName="mb-1 block text-[11px] font-semibold text-[#475569]"
                  value={baPackagingCost}
                  placeholder="0"
                  onValidChange={(val) => {
                    setAllowBaSuspiciousConfirmed(false);
                    setBaPackagingCost(val);
                  }}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
                <StrictCalcField
                  id="ba-del"
                  label="تكلفة التوصيل"
                  labelClassName="mb-1 block text-[11px] font-semibold text-[#475569]"
                  value={baDeliveryCost}
                  placeholder="0"
                  onValidChange={(val) => {
                    setAllowBaSuspiciousConfirmed(false);
                    setBaDeliveryCost(val);
                  }}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
                <StrictCalcField
                  id="ba-sell"
                  label="سعر البيع الحالي"
                  labelClassName="mb-1 block text-[11px] font-semibold text-[#475569]"
                  value={baSellingPrice}
                  placeholder="0"
                  onValidChange={(val) => {
                    setAllowBaSuspiciousConfirmed(false);
                    setBaSellingPrice(val);
                  }}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#123B70]">
                  2. التكاليف الخفية (اختيارية)
                </p>
              </div>

              <div className="mb-3">
                <div className="mb-1 flex items-center justify-between text-xs">
                  <label htmlFor="ba-margin" className="font-semibold text-[#123B70]">
                    هامش الربح الصافي المستهدف بعد نِصاب
                  </label>
                  <span className="font-mono font-bold text-[#2878D0]">{baTargetMargin}%</span>
                </div>
                <input
                  id="ba-margin"
                  type="range"
                  min={10}
                  max={60}
                  step={1}
                  value={baTargetMargin}
                  onChange={(e) => setBaTargetMargin(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#2878D0]"
                />
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <StrictCalcField
                  id="ba-ad"
                  label="إعلان متوقع للطلب"
                  labelClassName="mb-1 block text-[11px] font-medium text-[#475569]"
                  value={baAdCost}
                  placeholder="غير محدد"
                  onValidChange={setBaAdCost}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
                <StrictCalcField
                  id="ba-waste"
                  label="هالك / مرتجع للطلب"
                  labelClassName="mb-1 block text-[11px] font-medium text-[#475569]"
                  value={baWasteReturn}
                  placeholder="غير محدد"
                  onValidChange={setBaWasteReturn}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
                <StrictCalcField
                  id="ba-pay-pct"
                  label="رسوم بوابة دفع (%)"
                  labelClassName="mb-1 block text-[11px] font-medium text-[#475569]"
                  value={baPaymentFeePct}
                  maxAllowed={50}
                  placeholder="غير محدد"
                  onValidChange={setBaPaymentFeePct}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
                <StrictCalcField
                  id="ba-fixed-fee"
                  label="رسوم منصة / تحصيل ثابتة"
                  labelClassName="mb-1 block text-[11px] font-medium text-[#475569]"
                  value={baFixedFee}
                  placeholder="غير محدد"
                  onValidChange={setBaFixedFee}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
                <StrictCalcField
                  id="ba-tax"
                  label="ضرائب (%)"
                  labelClassName="mb-1 block text-[11px] font-medium text-[#475569]"
                  value={baTaxPct}
                  maxAllowed={50}
                  placeholder="غير محدد"
                  onValidChange={setBaTaxPct}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
                <StrictCalcField
                  id="ba-labor"
                  label="تجهيز / عمالة للطلب"
                  labelClassName="mb-1 block text-[11px] font-medium text-[#475569]"
                  value={baLaborCost}
                  placeholder="غير محدد"
                  onValidChange={setBaLaborCost}
                  onInvalidStateChange={handleBaErrorChange}
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Two-Column BEFORE NISAB vs AFTER NISAB Comparison */}
          <div className="flex flex-col justify-between gap-4 lg:col-span-7">
            {(activeBaErrors.length > 0 ||
              beforeAfterResult.status === 'invalid_input' ||
              beforeAfterResult.status === 'paused_pending_confirmation') && (
              <div
                role="alert"
                className="rounded-xl border border-[#D64545]/35 bg-[#FDF1F1] p-4 text-xs text-[#123B70]"
              >
                <p className="font-bold text-[#D64545]">
                  {activeBaErrors.length > 0 || beforeAfterResult.status === 'invalid_input'
                    ? 'تم إيقاف المقارنة بسبب مدخل غير صالح:'
                    : 'الحساب متوقف مؤقتاً بانتظار تأكيدك:'}
                </p>
                <p className="mt-1 leading-relaxed text-[#1E293B]">
                  {activeBaErrors[0] ??
                    beforeAfterResult.pausedReasonAr ??
                    beforeAfterResult.comparisonSummaryAr}
                </p>
                {beforeAfterResult.clarificationRequired && (
                  <p className="mt-1.5 font-medium text-[#D64545]">
                    {beforeAfterResult.clarificationRequired.clarificationQuestionAr}
                  </p>
                )}
                {activeBaErrors.length === 0 &&
                  beforeAfterResult.status === 'paused_pending_confirmation' &&
                  beforeAfterResult.clarificationRequired?.canConfirmAsIs && (
                    <button
                      type="button"
                      onClick={() => setAllowBaSuspiciousConfirmed(true)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#123B70] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#0E2E59]"
                    >
                      تأكيد الأرقام المدخلة والمتابعة
                    </button>
                  )}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              {/* BEFORE NISAB CARD */}
              <div className="flex flex-col justify-between rounded-xl border border-[#CBD5E1] bg-[#F3F6FA] p-5">
                <div>
                  <p className="text-[11px] font-bold text-[#D64545]">قبل نِصاب</p>
                  <h3 className="mt-1 text-sm font-bold text-[#123B70]">
                    {beforeAfterResult.beforeNisab.clarityLabelAr}
                  </h3>

                  <div className="mt-4 space-y-2 border-t border-[#D8E2F0] pt-3 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#475569]">التكاليف المباشرة المعروفة</span>
                      <span className="font-mono font-bold text-[#1E293B]">
                        {activeBaErrors.length === 0 &&
                        beforeAfterResult.beforeNisab.totalKnownDirectCostSar !== null
                          ? fmtSar(beforeAfterResult.beforeNisab.totalKnownDirectCostSar)
                          : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#475569]">سعر البيع الحالي</span>
                      <span className="font-mono font-bold text-[#1E293B]">
                        {activeBaErrors.length === 0 &&
                        beforeAfterResult.beforeNisab.sellingPriceSar !== null
                          ? fmtSar(beforeAfterResult.beforeNisab.sellingPriceSar)
                          : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#D8E2F0] pt-2">
                      <span className="font-bold text-[#D64545]">الربح الظاهري للقطعة</span>
                      <span className="font-mono text-base font-bold text-[#D64545]">
                        {activeBaErrors.length === 0 &&
                        beforeAfterResult.beforeNisab.apparentProfitBeforeUnrecordedSar !== null
                          ? `${fmtSar(beforeAfterResult.beforeNisab.apparentProfitBeforeUnrecordedSar)} (${beforeAfterResult.beforeNisab.apparentMarginPercent}%)`
                          : beforeAfterResult.status === 'paused_pending_confirmation'
                          ? 'موقوف للتأكيد'
                          : 'ناقص'}
                      </span>
                    </div>
                  </div>
                </div>

                {beforeAfterResult.beforeNisab.unrecordedCostItemsAr.length > 0 && (
                  <div className="mt-4 border-t border-[#D8E2F0] pt-3">
                    <p className="text-[11px] font-bold text-[#D64545]">
                      بنود غير مسجلة قد تستهلك هذا الربح الظاهري:
                    </p>
                    <ul className="mt-1.5 space-y-1 text-[11px] text-[#475569]">
                      {beforeAfterResult.beforeNisab.unrecordedCostItemsAr.map((item) => (
                        <li key={item}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* AFTER NISAB CARD */}
              <div className="flex flex-col justify-between rounded-xl border border-[#123B70] bg-[#123B70] p-5 text-white">
                <div>
                  <p className="text-[11px] font-bold text-[#E8F2FF]">بعد نِصاب</p>
                  <h3 className="mt-1 text-sm font-bold text-white">
                    التسعير المقترح وفق الافتراضات المعلنة ({baTargetMargin}%)
                  </h3>

                  <div className="mt-4 space-y-2 border-t border-white/15 pt-3 text-xs">
                    <div className="flex justify-between">
                      <span className="text-white/80">السعر المقترح للبيع</span>
                      <span className="font-mono text-lg font-bold text-[#E8F2FF]">
                        {activeBaErrors.length === 0 &&
                        beforeAfterResult.status === 'calculated' &&
                        beforeAfterResult.afterNisab.suggestedSellingPriceSar !== null
                          ? fmtSar(beforeAfterResult.afterNisab.suggestedSellingPriceSar)
                          : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-white/80">التكلفة المنمذجة عند السعر المقترح</span>
                      <span className="font-mono font-bold text-white">
                        {activeBaErrors.length === 0 &&
                        beforeAfterResult.status === 'calculated' &&
                        beforeAfterResult.afterNisab.modeledTotalUnitCostAtSuggestedPriceSar !==
                          null
                          ? fmtSar(
                              beforeAfterResult.afterNisab.modeledTotalUnitCostAtSuggestedPriceSar
                            )
                          : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center border-t border-white/15 pt-2">
                      <span className="font-bold text-white">الربح المتوقع وفق الافتراضات</span>
                      <span className="rounded bg-[#EBF7F2] px-2 py-0.5 font-mono text-sm font-bold text-[#16865B]">
                        {activeBaErrors.length === 0 &&
                        beforeAfterResult.status === 'calculated' &&
                        beforeAfterResult.afterNisab.projectedNetProfitPerUnitSar !== null
                          ? fmtSar(beforeAfterResult.afterNisab.projectedNetProfitPerUnitSar)
                          : '—'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 border-t border-white/15 pt-3 text-[11px] leading-relaxed text-white/85">
                  <p>{beforeAfterResult.afterNisab.projectionBasisNoteAr}</p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#2878D0]/30 bg-[#E8F2FF] p-3.5 text-xs leading-relaxed text-[#1E293B]">
              <p className="font-semibold text-[#123B70]">{beforeAfterResult.comparisonSummaryAr}</p>
              <p className="mt-1 text-[11px] font-medium text-[#D64545]">
                {beforeAfterResult.disclaimerAr}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive What-If Scenario Simulator */}
      <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print:hidden">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#D8E2F0] pb-4">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-5 w-5 text-[#2878D0]" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-bold text-[#123B70]">محاكي السيناريوهات (ماذا لو؟)</h2>
              {monthlyOrdersBasis !== null && (
                <p className="text-xs text-[#475569]">
                  بناءً على {monthlyOrdersBasis} طلب/شهر
                </p>
              )}
            </div>
          </div>

          {unitResultReadyForSim && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSellingPrice(simPrice);
                  setAdCostPerSale(simAdCost);
                  setIncludeReturns(simReturnRate > 0);
                  setReturnRatePercent(simReturnRate > 0 ? simReturnRate : null);
                }}
                className="rounded-lg bg-[#123B70] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0E2E59] transition-colors whitespace-nowrap"
              >
                تطبيق في الحاسبة
              </button>
              <button
                type="button"
                onClick={() => {
                  setSimPrice(baseSimSelling);
                  setSimAdCost(baseSimAd);
                  setSimReturnRate(includeReturns ? returnRatePercent ?? 0 : 0);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E2F0] px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-[#123B70] whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>إعادة ضبط</span>
              </button>
            </div>
          )}
        </div>

        {!unitResultReadyForSim || !liveSimResult ? (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F3F6FA] p-5 text-center">
            <p className="text-sm font-bold text-[#123B70]">أكمل حقول الحاسبة أدناه لتفعيل المحاكي</p>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
            {/* 3 Interactive Sliders */}
            <div className="space-y-4 lg:col-span-7">
              {/* Slider 1: Selling Price */}
              <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-3.5">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <label htmlFor="sim-price-range" className="font-bold text-[#123B70]">
                    سعر البيع للطلب
                  </label>
                  <span className="font-mono text-sm font-bold tabular-nums text-[#123B70]">
                    {fmtSar(simPrice)}
                  </span>
                </div>
                <input
                  id="sim-price-range"
                  type="range"
                  min={Math.max(10, Math.round(baseSimSelling * 0.5))}
                  max={Math.max(250, Math.round(baseSimSelling * 2))}
                  step={1}
                  value={simPrice}
                  onChange={(e) => setSimPrice(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#123B70]"
                />
              </div>

              {/* Slider 2: Ad Cost per Sale */}
              <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-3.5">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <label htmlFor="sim-ad-range" className="font-bold text-[#123B70]">
                    تكلفة الإعلان لكل طلب (CPA)
                  </label>
                  <span className="font-mono text-sm font-bold tabular-nums text-[#2878D0]">
                    {fmtSar(simAdCost)}
                  </span>
                </div>
                <input
                  id="sim-ad-range"
                  type="range"
                  min={0}
                  max={Math.max(80, Math.round(baseSimAd * 3))}
                  step={1}
                  value={simAdCost}
                  onChange={(e) => setSimAdCost(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#2878D0]"
                />
              </div>

              {/* Slider 3: Return Rate % */}
              <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-3.5">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <label htmlFor="sim-return-range" className="font-bold text-[#123B70]">
                    نسبة المرتجعات المتوقعة
                  </label>
                  <span className="font-mono text-sm font-bold tabular-nums text-[#D64545]">
                    {simReturnRate}%
                  </span>
                </div>
                <input
                  id="sim-return-range"
                  type="range"
                  min={0}
                  max={35}
                  step={0.5}
                  value={simReturnRate}
                  onChange={(e) => setSimReturnRate(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#D64545]"
                />
              </div>
            </div>

            {/* Live Financial Outcome Card */}
            <div className="grid gap-3 rounded-xl border border-[#123B70] bg-[#123B70] p-5 text-white lg:col-span-5">
              <div className="border-b border-white/15 pb-3">
                <p className="text-xs font-medium text-[#E8F2FF]">صافي الربح الشهري المتوقع</p>
                {monthlyOrdersBasis === null || baseSimFixedOpex === null ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-white/80">
                    يتطلب إدخال عدد الطلبات الشهرية والمصاريف الثابتة لاحتساب الإجمالي الشهري.
                  </p>
                ) : (
                  <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-xl font-bold tabular-nums ${
                        liveMonthlyProfit !== null && liveMonthlyProfit < 0
                          ? 'bg-[#FDF1F1] text-[#D64545]'
                          : 'bg-[#EBF7F2] text-[#16865B]'
                      }`}
                    >
                      {liveMonthlyProfit !== null ? fmtSar(liveMonthlyProfit) : '—'}
                    </span>
                    {monthlyProfitDelta !== null && monthlyProfitDelta !== 0 && (
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums ${
                          monthlyProfitDelta > 0
                            ? 'bg-[#EBF7F2] text-[#16865B]'
                            : 'bg-[#FDF1F1] text-[#D64545]'
                        }`}
                      >
                        ({monthlyProfitDelta > 0 ? '+' : ''}
                        {fmtSar(monthlyProfitDelta)})
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-baseline justify-between border-b border-white/15 pb-2.5 text-xs">
                <span className="text-white/80">صافي المساهمة للطلب</span>
                <span className="font-mono text-sm font-bold tabular-nums text-white">
                  {liveSimResult.profitability.contributionMarginPerUnitSar !== null
                    ? `${fmtSar(liveSimResult.profitability.contributionMarginPerUnitSar)} (${liveSimResult.profitability.contributionMarginPercent}%)`
                    : '—'}
                </span>
              </div>

              <div className="flex items-baseline justify-between text-xs">
                <span className="text-white/80">نقطة التعادل الجديدة</span>
                <span className="font-bold tabular-nums text-[#E8F2FF]">
                  {liveSimResult.breakEven.status === 'calculated'
                    ? `${liveSimResult.breakEven.breakEvenUnits} طلب شهرياً`
                    : liveSimResult.breakEven.status === 'unreachable_negative_margin'
                    ? 'غير ممكنة (خسارة للطلب)'
                    : 'تتطلب المصاريف الثابتة'}
                </span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Revenue vs Cost Structure Chart */}
      <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print-avoid-break">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E2F0] pb-4">
          <div>
            <h2 className="text-lg font-bold text-[#123B70]">هيكل الإيرادات والتكاليف الشهرية</h2>
          </div>
          {answers && (
            <button
              type="button"
              onClick={() => onStartWizard(2)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2878D0] hover:underline print:hidden"
            >
              <span>تعديل أرقام التكلفة</span>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {chartItems.length >= 2 ? (
          <div className="space-y-4">
            {chartItems.map((item) => {
              const widthPct = Math.max(Math.round((item.value / maxChartVal) * 100), 4);
              return (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs sm:text-sm">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#123B70]">{item.label}</span>
                      {item.isEst && (
                        <span className="text-[11px] font-medium text-[#2878D0]">
                          · تقدير استرشادي
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#123B70]">
                      {fmtSar(item.value)}
                    </span>
                  </div>
                  <div className="h-3.5 w-full overflow-hidden rounded-md bg-[#F3F6FA]">
                    <div
                      className="h-full rounded-md transition-all duration-300"
                      style={{ width: `${widthPct}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F3F6FA] p-6 text-center">
            <p className="text-sm font-bold text-[#123B70]">
              أكمل أرقام المبيعات والتكلفة لعرض الرسم البياني الشهري
            </p>
            <button
              type="button"
              onClick={() => onStartWizard(1)}
              className="mt-3 inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#123B70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0E2E59] print:hidden"
            >
              <span>إدخال الأرقام المالية الآن</span>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      {/* Facts vs Estimates Separation */}
      {analysis && (
        <div className="grid gap-6 lg:grid-cols-2 print-avoid-break">
          <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[#D8E2F0] pb-3">
              <h2 className="text-base font-bold text-[#123B70]">الحقائق المحسوبة رياضياً</h2>
              <span className="text-xs font-semibold text-[#16865B]">بيانات موثقة</span>
            </div>

            {analysis.financialSnapshot.calculatedFacts.length > 0 ? (
              <div className="divide-y divide-[#D8E2F0]">
                {analysis.financialSnapshot.calculatedFacts.map((fact) => (
                  <div key={fact.key} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-sm font-semibold text-[#123B70]">{fact.labelAr}</span>
                      <span
                        className={`font-mono text-base font-bold tabular-nums ${
                          fact.value < 0 ? 'text-[#D64545]' : 'text-[#123B70]'
                        }`}
                      >
                        {new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(
                          fact.value
                        )}{' '}
                        {fact.unit === 'SAR' ? 'ر.س' : fact.unit === '%' ? '%' : ''}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#475569]">المعادلة: {fact.formulaAr}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[#475569]">
                لم تتوفر أرقام كافية لحساب حقائق مالية مباشرة بعد.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6">
            <div className="mb-4 flex items-center justify-between border-b border-[#D8E2F0] pb-3">
              <h2 className="text-base font-bold text-[#123B70]">التقديرات الاسترشادية</h2>
              <span className="text-xs font-semibold text-[#2878D0]">مفصولة عن الحقائق</span>
            </div>

            {analysis.financialSnapshot.estimates.length > 0 ? (
              <div className="divide-y divide-[#D8E2F0]">
                {analysis.financialSnapshot.estimates.map((est) => (
                  <div key={est.key} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-sm font-semibold text-[#123B70]">{est.labelAr}</span>
                      <span className="font-mono text-base font-bold tabular-nums text-[#2878D0]">
                        {new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(
                          est.estimatedValue
                        )}{' '}
                        {est.unit === 'SAR' ? 'ر.س' : '%'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#475569]">{est.basisAr}</p>
                    <p className="mt-1 text-[11px] font-medium text-[#D64545]">
                      تنبيه: {est.disclaimerAr}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-start gap-2.5 text-xs leading-relaxed text-[#475569]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2878D0]" aria-hidden="true" />
                <span>
                  لا توجد تقديرات حالياً.
                </span>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Deterministic Unit Economics & Break-Even Calculator */}
      <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print-avoid-break">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4 border-b border-[#D8E2F0] pb-4">
          <div className="flex items-center gap-2.5">
            <Calculator className="h-5 w-5 text-[#2878D0]" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-bold text-[#123B70]">حاسبة الوحدة ونقطة التعادل</h2>
            </div>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="grid gap-4 sm:grid-cols-2">
              <StrictCalcField
                id="calc-selling-price"
                label={`سعر البيع الحالي للطلب (${currencySymbol})`}
                value={sellingPrice}
                placeholder="أدخل سعر البيع..."
                onValidChange={(val) => {
                  setAllowUnitSuspiciousConfirmed(false);
                  setSellingPrice(val);
                }}
                onInvalidStateChange={handleUnitErrorChange}
                className="w-full rounded-lg border px-3.5 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
              />

              <StrictCalcField
                id="calc-product-cost"
                label={`تكلفة المنتج المباشرة (${currencySymbol})`}
                value={productCost}
                placeholder="أدخل تكلفة المنتج..."
                onValidChange={(val) => {
                  setAllowUnitSuspiciousConfirmed(false);
                  setProductCost(val);
                }}
                onInvalidStateChange={handleUnitErrorChange}
                className="w-full rounded-lg border px-3.5 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
              />

              <StrictCalcField
                id="calc-packaging-cost"
                label={`تكلفة التغليف والتجهيز (${currencySymbol})`}
                value={packagingCost}
                placeholder="أدخل تكلفة التغليف..."
                onValidChange={(val) => {
                  setAllowUnitSuspiciousConfirmed(false);
                  setPackagingCost(val);
                }}
                onInvalidStateChange={handleUnitErrorChange}
                className="w-full rounded-lg border px-3.5 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
              />

              <StrictCalcField
                id="calc-shipping-cost"
                label={`الشحن المحمّل على المتجر (${currencySymbol})`}
                value={shippingCost}
                placeholder="أدخل تكلفة الشحن..."
                onValidChange={(val) => {
                  setAllowUnitSuspiciousConfirmed(false);
                  setShippingCost(val);
                }}
                onInvalidStateChange={handleUnitErrorChange}
                className="w-full rounded-lg border px-3.5 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
              />

              <StrictCalcField
                id="calc-payment-fee-pct"
                label="رسوم الدفع النسبية (%)"
                value={paymentFeePercent}
                maxAllowed={25}
                placeholder="2.5"
                onValidChange={setPaymentFeePercent}
                onInvalidStateChange={handleUnitErrorChange}
                className="w-full rounded-lg border px-3.5 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
              />

              <StrictCalcField
                id="calc-payment-fixed-fee"
                label={`رسوم الدفع الثابتة للطلب (${currencySymbol})`}
                value={paymentFixedFee}
                placeholder="1"
                onValidChange={setPaymentFixedFee}
                onInvalidStateChange={handleUnitErrorChange}
                className="w-full rounded-lg border px-3.5 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
              />

              <StrictCalcField
                id="calc-ad-cost"
                label={`تكلفة الإعلان لكل عملية بيع (${currencySymbol})`}
                value={adCostPerSale}
                placeholder="أدخل تكلفة الإعلان..."
                onValidChange={(val) => {
                  setAllowUnitSuspiciousConfirmed(false);
                  setAdCostPerSale(val);
                }}
                onInvalidStateChange={handleUnitErrorChange}
                className="w-full rounded-lg border px-3.5 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
              />

              <StrictCalcField
                id="calc-other-costs"
                label={`تكاليف أخرى منطبقة (${currencySymbol})`}
                value={otherCosts}
                placeholder="اختياري..."
                onValidChange={(val) => {
                  setAllowUnitSuspiciousConfirmed(false);
                  setOtherCosts(val);
                }}
                onInvalidStateChange={handleUnitErrorChange}
                className="w-full rounded-lg border px-3.5 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
              />

              <StrictCalcField
                id="calc-target-margin"
                label="هامش المساهمة المستهدف (%)"
                value={targetMarginPercent}
                minAllowed={5}
                maxAllowed={80}
                requiredValue
                onValidChange={(val) => {
                  if (val !== null) setTargetMarginPercent(val);
                }}
                onInvalidStateChange={handleUnitErrorChange}
                className="w-full rounded-lg border px-3.5 py-2 font-mono text-sm tabular-nums text-[#123B70] focus:border-[#2878D0] focus:outline-none"
              />
            </div>

            <div className="grid gap-4 rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4 sm:grid-cols-2">
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="calc-include-returns" className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[#123B70]">
                  <input
                    id="calc-include-returns"
                    type="checkbox"
                    checked={includeReturns}
                    onChange={(e) => setIncludeReturns(e.target.checked)}
                    className="h-4 w-4 rounded border-[#CBD5E1] accent-[#123B70]"
                  />
                  <span>تضمين بيانات المرتجعات الفعلية</span>
                </label>
              </div>

              {includeReturns && (
                <>
                  <StrictCalcField
                    id="calc-return-rate"
                    label="نسبة المرتجعات (%)"
                    value={returnRatePercent}
                    maxAllowed={99}
                    placeholder="8"
                    onValidChange={setReturnRatePercent}
                    onInvalidStateChange={handleUnitErrorChange}
                    className="w-full rounded-lg border bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
                  />
                  <StrictCalcField
                    id="calc-return-handling"
                    label="تكلفة المرتجع الواحد (شحن وتجهيز)"
                    value={returnHandlingCost}
                    placeholder="25"
                    onValidChange={setReturnHandlingCost}
                    onInvalidStateChange={handleUnitErrorChange}
                    className="w-full rounded-lg border bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums text-[#123B70] placeholder:font-sans placeholder:text-xs focus:border-[#2878D0] focus:outline-none"
                  />
                </>
              )}

              <div className="sm:col-span-2 border-t border-[#D8E2F0] pt-3">
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="calc-fixed-opex" className="text-xs font-semibold text-[#123B70]">
                    المصاريف التشغيلية الثابتة الشهرية (لنقطة التعادل)
                  </label>
                  <label htmlFor="calc-fixed-opex-na" className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#475569]">
                    <input
                      id="calc-fixed-opex-na"
                      type="checkbox"
                      checked={monthlyFixedOpex === null}
                      onChange={(e) => setMonthlyFixedOpex(e.target.checked ? null : 0)}
                      className="h-3.5 w-3.5 rounded accent-[#123B70]"
                    />
                    <span>غير متوفر</span>
                  </label>
                </div>
                <StrictCalcField
                  id="calc-fixed-opex"
                  label=""
                  labelClassName="sr-only"
                  disabled={monthlyFixedOpex === null}
                  value={monthlyFixedOpex}
                  placeholder="غير متوفر"
                  onValidChange={setMonthlyFixedOpex}
                  onInvalidStateChange={handleUnitErrorChange}
                  className="w-full rounded-lg border bg-[#FFFFFF] px-3 py-2 font-mono text-sm tabular-nums text-[#123B70] disabled:bg-[#F3F6FA] focus:border-[#2878D0] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Calculator Output Panel */}
          <div className="flex flex-col justify-between rounded-xl border border-[#123B70] bg-[#123B70] p-5 text-white lg:col-span-5">
            {activeUnitErrors.length > 0 || unitResult.status === 'invalid_input' ? (
              <div className="flex flex-1 flex-col justify-center space-y-3 text-xs">
                <p className="inline-block w-fit rounded bg-[#FDF1F1] px-2 py-0.5 font-bold text-[#D64545]">
                  تم إيقاف الحساب بسبب مدخل غير صالح
                </p>
                <p className="leading-relaxed text-white/90">
                  {activeUnitErrors[0] ?? unitResult.pausedReasonAr ?? unitResult.targetPricing.noteAr}
                </p>
              </div>
            ) : unitResult.status === 'paused_pending_confirmation' ? (
              <div className="flex flex-1 flex-col justify-between space-y-4 text-xs">
                <div className="space-y-2">
                  <p className="font-bold text-[#E8F2FF]">
                    الحساب متوقف مؤقتاً بانتظار تأكيدك
                  </p>
                  <p className="leading-relaxed text-white/90">
                    {unitResult.pausedReasonAr ?? unitResult.targetPricing.noteAr}
                  </p>
                  {unitResult.clarificationRequired && (
                    <p className="rounded-lg border border-white/15 bg-white/5 p-3 leading-relaxed text-[#E8F2FF]">
                      {unitResult.clarificationRequired.clarificationQuestionAr}
                    </p>
                  )}
                </div>
                {unitResult.clarificationRequired?.canConfirmAsIs && (
                  <button
                    type="button"
                    onClick={() => setAllowUnitSuspiciousConfirmed(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#2878D0] px-4 py-2 text-xs font-bold text-white hover:bg-[#1F63B0]"
                  >
                    تأكيد الأرقام والمتابعة
                  </button>
                )}
              </div>
            ) : unitResult.status === 'insufficient_data' ? (
              <div className="flex flex-1 flex-col justify-between space-y-4 text-xs">
                <div>
                  <p className="font-semibold text-[#E8F2FF]">بيانات الحاسبة غير مكتملة بعد</p>
                  <ul className="mt-3 space-y-1.5 text-white/90">
                    {unitResult.missingRequiredFields.map((f) => (
                      <li key={f}>• {f}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-3.5 text-xs">
                  <div className="flex items-baseline justify-between border-b border-white/15 pb-2.5">
                    <span className="text-white/80">رسوم بوابة الدفع للطلب</span>
                    <span className="font-mono font-bold tabular-nums text-white">
                      {unitResult.costBreakdown.paymentFeeAmountSar !== null
                        ? fmtSar(unitResult.costBreakdown.paymentFeeAmountSar)
                        : '—'}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between border-b border-white/15 pb-2.5">
                    <span className="text-white/80">مخصص المرتجعات للطلب</span>
                    <span className="font-mono font-bold tabular-nums text-white">
                      {unitResult.returnsIncluded &&
                      unitResult.costBreakdown.expectedReturnCostPerSaleSar !== null
                        ? fmtSar(unitResult.costBreakdown.expectedReturnCostPerSaleSar)
                        : 'غير مدرج'}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between border-b border-white/15 pb-2.5">
                    <span className="text-white/80">التكلفة المتغيرة الإجمالية للطلب</span>
                    <span className="font-mono text-sm font-bold tabular-nums text-[#E8F2FF]">
                      {unitResult.costBreakdown.totalVariableCostPerUnitSar !== null
                        ? fmtSar(unitResult.costBreakdown.totalVariableCostPerUnitSar)
                        : '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between border-b border-white/15 pb-2.5">
                    <span className="text-white/80">صافي المساهمة للطلب الواحد</span>
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-sm font-bold tabular-nums ${
                        unitResult.profitability.isSellingAtLoss
                          ? 'bg-[#FDF1F1] text-[#D64545]'
                          : 'bg-[#EBF7F2] text-[#16865B]'
                      }`}
                    >
                      {unitResult.profitability.contributionMarginPerUnitSar !== null
                        ? `${fmtSar(unitResult.profitability.contributionMarginPerUnitSar)} (${unitResult.profitability.contributionMarginPercent}%)`
                        : '—'}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between border-b border-white/15 pb-2.5">
                    <span className="text-white/80">نقطة التعادل الشهرية</span>
                    <span className="font-bold tabular-nums text-white">
                      {unitResult.breakEven.status === 'calculated'
                        ? `${unitResult.breakEven.breakEvenUnits} طلب (${fmtSar(
                            unitResult.breakEven.breakEvenRevenueSar!
                          )})`
                        : unitResult.breakEven.status === 'unreachable_negative_margin'
                        ? 'غير ممكنة (خسارة)'
                        : 'يتطلب المصاريف الثابتة'}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between pt-1">
                    <span className="font-semibold text-[#E8F2FF]">
                      السعر المستهدف ({targetMarginPercent}% هامش)
                    </span>
                    <span className="font-mono text-xl font-bold tabular-nums text-[#E8F2FF]">
                      {unitResult.targetPricing.recommendedSellingPriceSar !== null
                        ? fmtSar(unitResult.targetPricing.recommendedSellingPriceSar)
                        : '—'}
                    </span>
                  </div>
                </div>

                <div className="mt-5 border-t border-white/15 pt-4 text-xs leading-relaxed">
                  {unitResult.profitability.isSellingAtLoss ? (
                    <div className="flex items-start gap-2 rounded-lg bg-[#FDF1F1] p-2.5 text-[#D64545]">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{unitResult.breakEven.noteAr}</span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 text-white/90">
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#E8F2FF]"
                        aria-hidden="true"
                      />
                      <span>{unitResult.targetPricing.noteAr}</span>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Executive Report Preview & Copy */}
      {executiveReport && (
        <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print-avoid-break">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4 border-b border-[#D8E2F0] pb-4">
            <div className="flex items-center gap-2.5">
              <FileText className="h-5 w-5 text-[#123B70]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[#123B70]">ملخص التسعير والتقرير</h2>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#F3F6FA] px-4 py-2 text-xs font-semibold text-[#123B70] hover:border-[#2878D0] transition-colors whitespace-nowrap print:hidden"
            >
              {copiedReport ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#16865B]" aria-hidden="true" />
                  <span>تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
                  <span>نسخ التقرير</span>
                </>
              )}
            </button>
          </div>

          <p className="text-sm leading-relaxed text-[#123B70]">
            {executiveReport.pricingAnalysis.pricingVerdictAr}
          </p>
        </section>
      )}

      <SmartImportModal
        isOpen={smartImportOpen}
        onClose={() => setSmartImportOpen(false)}
        onApply={handleApplySmartImport}
        titleAr="استيراد بيانات التسعير والربحية"
      />
    </div>
  );
}
