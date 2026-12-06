/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Calculator,
  CheckCircle2,
  History,
  Info,
  Loader2,
  MessageSquareText,
  PencilLine,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  AiStructuredDiagnosticInterpretation,
  buildDeterministicDashboardFallback,
  buildDiagnosticPricingSummary,
  buildLowProfitMarginAlert,
  calculateUnitEconomics,
  ClarificationResolutionInput,
  deriveUnitEconomicsFromAnswers,
  DimensionScore,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  parseStrictNumericInput,
  QuestionId,
  SUPPORTED_CURRENCIES,
  SupportedCurrencyCode,
  UnitEconomicsInput,
  validateCurrencyCode,
} from '../core/nisab';
import { interpretDiagnosticWithAiOnServer } from '../services/api';
import { SavedDiagnosticEntry } from '../context/AuthSessionProvider';

interface DashboardViewProps {
  answers: NisabDiagnosticAnswers | null;
  analysis: NisabAnalysisResult | null;
  onStartWizard: (stepIndex?: number) => void;
  onRestartFresh: () => void;
  onOpenChat: () => void;
  onResolveClarification?: (resolution: ClarificationResolutionInput) => Promise<void>;
  savedDiagnosticsHistory?: SavedDiagnosticEntry[];
  activeHistoryEntryId?: string | null;
  onSelectHistoryEntry?: (entry: SavedDiagnosticEntry) => void;
  onDeleteHistoryEntry?: (entryId: string) => void;
  onSaveCurrentToHistory?: () => void;
  isGuestSession?: boolean;
  onRequestClaimAccount?: () => void;
}

const QUESTION_ID_TO_STEP: Record<QuestionId, number> = {
  business_profile: 0,
  sales_revenue: 1,
  cogs_pricing: 2,
  operating_expenses: 3,
  operations_management: 4,
  budget_capacity: 5,
};

const SECTOR_LABELS: Record<NisabDiagnosticAnswers['q1BusinessProfile']['sector'], string> = {
  fashion_apparel: 'الأزياء والملابس',
  electronics: 'الإلكترونيات والإكسسوارات',
  beauty_care: 'العناية والتجميل والعطور',
  food_beverage: 'الأغذية والمشروبات',
  digital_products: 'المنتجات الرقمية',
  home_lifestyle: 'المنزل والهدايا',
  services: 'الخدمات',
  other: 'نشاط تجاري آخر',
};

const CHANNEL_LABELS: Record<NisabDiagnosticAnswers['q1BusinessProfile']['primaryChannel'], string> = {
  standalone_store: 'متجر إلكتروني مستقل',
  social_dm: 'رسائل التواصل الاجتماعي',
  marketplace: 'منصات الأسواق الوسيطة',
  omnichannel: 'متعدد القنوات',
};

function formatNumber(
  val: number,
  unit: 'SAR' | '%' | 'plain' = 'plain',
  currencySymbol = 'ر.س'
): string {
  const formatted = new Intl.NumberFormat('ar-EG', {
    maximumFractionDigits: 2,
  }).format(val);
  if (unit === 'SAR') return `${formatted} ${currencySymbol}`;
  if (unit === '%') return `${formatted}%`;
  return formatted;
}

function getStatusLabel(status: DimensionScore['status']): {
  text: string;
  colorClass: string;
} {
  if (status === 'evaluated') {
    return { text: 'مكتمل', colorClass: 'text-[#16865B]' };
  }
  if (status === 'partial_data') {
    return { text: 'جزئي', colorClass: 'text-[#2878D0]' };
  }
  return { text: 'ناقص', colorClass: 'text-[#D64545]' };
}

function CalcInputField({
  id,
  label,
  value,
  onChange,
  onInvalidStateChange,
  unit,
  allowZero = true,
  minAllowed,
  maxAllowed,
  strictLessThan,
  required = false,
  placeholder = '—',
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (val: number | null) => void;
  onInvalidStateChange: (id: string, err: string | null) => void;
  unit: string;
  allowZero?: boolean;
  minAllowed?: number;
  maxAllowed?: number;
  strictLessThan?: number;
  required?: boolean;
  placeholder?: string;
}) {
  const [raw, setRaw] = useState<string>(value === null ? '' : String(value));
  const [err, setErr] = useState<string | null>(null);
  const lastEmittedRef = useRef<number | null>(value);

  useEffect(() => {
    if (value !== lastEmittedRef.current) {
      setRaw(value === null ? '' : String(value));
      setErr(null);
      onInvalidStateChange(id, null);
      lastEmittedRef.current = value;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-[#123B70]">
        {label} ({unit})
        {required && <span className="mr-1 text-[#D64545]">*</span>}
      </label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={raw}
        placeholder={placeholder}
        onChange={(e) => {
          const text = e.target.value;
          setRaw(text);
          if (text.trim() === '') {
            setErr(null);
            onInvalidStateChange(id, null);
            lastEmittedRef.current = null;
            onChange(null);
            return;
          }
          const parsed = parseStrictNumericInput(text, {
            fieldLabelAr: label,
            allowZero,
            allowNegative: false,
            minAllowed,
            maxAllowed,
          });
          if (!parsed.ok) {
            const msg = parsed.errorMessageAr ?? 'قيمة غير صالحة';
            setErr(msg);
            onInvalidStateChange(id, msg);
            return;
          }
          if (
            strictLessThan !== undefined &&
            parsed.value !== null &&
            parsed.value >= strictLessThan
          ) {
            const msg = `يجب أن تكون قيمة "${label}" أقل من ${strictLessThan}% لمنع القسمة على صفر أو السالب.`;
            setErr(msg);
            onInvalidStateChange(id, msg);
            return;
          }
          setErr(null);
          onInvalidStateChange(id, null);
          lastEmittedRef.current = parsed.value;
          onChange(parsed.value);
        }}
        className={`min-h-[38px] w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-[#1E293B] focus:outline-none ${
          err
            ? 'border-[#D64545] bg-[#FDF1F1]'
            : 'border-[#CBD5E1] focus:border-[#2878D0]'
        }`}
      />
      {err && (
        <p role="alert" className="mt-1 text-[11px] font-semibold text-[#D64545]">
          {err}
        </p>
      )}
    </div>
  );
}

const AI_INTERPRET_CACHE_KEY = 'nisab_dashboard_ai_interpret_v1';

function readCachedAiInterpretation(
  signature: string
): AiStructuredDiagnosticInterpretation | null {
  if (!signature) return null;
  try {
    const raw = sessionStorage.getItem(AI_INTERPRET_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      entries?: Record<string, AiStructuredDiagnosticInterpretation>;
    };
    const entry = parsed?.entries?.[signature];
    if (!entry || typeof entry !== 'object') return null;
    return entry;
  } catch {
    return null;
  }
}

function writeCachedAiInterpretation(
  signature: string,
  interpretation: AiStructuredDiagnosticInterpretation
): void {
  if (!signature) return;
  try {
    const raw = sessionStorage.getItem(AI_INTERPRET_CACHE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as { entries?: Record<string, AiStructuredDiagnosticInterpretation> })
      : {};
    const entries = { ...(parsed?.entries ?? {}), [signature]: interpretation };
    const keys = Object.keys(entries);
    if (keys.length > 5) {
      for (const oldKey of keys.slice(0, keys.length - 5)) {
        delete entries[oldKey];
      }
    }
    sessionStorage.setItem(AI_INTERPRET_CACHE_KEY, JSON.stringify({ entries }));
  } catch {
    // Ignore storage quota issues
  }
}

export function DashboardView({
  answers,
  analysis,
  onStartWizard,
  onRestartFresh,
  onOpenChat,
  onResolveClarification,
  savedDiagnosticsHistory = [],
  activeHistoryEntryId = null,
  onSelectHistoryEntry,
  onDeleteHistoryEntry,
  onSaveCurrentToHistory,
  isGuestSession = true,
  onRequestClaimAccount,
}: DashboardViewProps) {
  const [clarificationInputs, setClarificationInputs] = useState<Record<string, string>>({});
  const [clarificationUiError, setClarificationUiError] = useState<string | null>(null);
  const [resolvingClarId, setResolvingClarId] = useState<string | null>(null);

  // Unit pricing & profit calculator state (strictly seeded from real answers, never fabricating 0)
  const [calcSellingPrice, setCalcSellingPrice] = useState<number | null>(null);
  const [calcProductCost, setCalcProductCost] = useState<number | null>(null);
  const [calcPackagingCost, setCalcPackagingCost] = useState<number | null>(null);
  const [calcShippingCost, setCalcShippingCost] = useState<number | null>(null);
  const [calcPaymentFeePct, setCalcPaymentFeePct] = useState<number | null>(null);
  const [calcFixedCommission, setCalcFixedCommission] = useState<number | null>(null);
  const [calcAdCostPerOrder, setCalcAdCostPerOrder] = useState<number | null>(null);
  const [calcOtherCosts, setCalcOtherCosts] = useState<number | null>(null);
  const [calcTargetMarginPct, setCalcTargetMarginPct] = useState<number | null>(30);
  const [calcErrors, setCalcErrors] = useState<Record<string, string | null>>({});
  const [allowCalcSuspiciousConfirmed, setAllowCalcSuspiciousConfirmed] = useState<boolean>(false);
  const [calcResetKey, setCalcResetKey] = useState<number>(0);
  const [manualShowCalc, setManualShowCalc] = useState<boolean>(false);

  const [aiInterpretation, setAiInterpretation] =
    useState<AiStructuredDiagnosticInterpretation | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiErrorAr, setAiErrorAr] = useState<string | null>(null);
  const aiRequestSeqRef = useRef<number>(0);
  const aiInFlightRef = useRef<boolean>(false);
  const initialAiEvaluatedAtRef = useRef<string | null>(null);
  const [lastInterpretedSignature, setLastInterpretedSignature] = useState<string>('');
  const [seededAnswersRefState, setSeededAnswersRefState] =
    useState<NisabDiagnosticAnswers | null>(null);

  const handleCalcErrorChange = useCallback((id: string, err: string | null) => {
    setCalcErrors((prev) => (prev[id] === err ? prev : { ...prev, [id]: err }));
  }, []);

  const seedCalculatorFromAnswers = useCallback((sourceAnswers: NisabDiagnosticAnswers) => {
    const base = deriveUnitEconomicsFromAnswers(sourceAnswers);
    const unitEx = sourceAnswers.q3CogsPricing.unitExample;
    setCalcSellingPrice(unitEx?.sellingPriceSar ?? base.sellingPriceSar ?? null);
    setCalcProductCost(unitEx?.productCostSar ?? base.productCostSar ?? null);
    setCalcPackagingCost(unitEx?.packagingCostSar ?? base.packagingCostSar ?? null);
    setCalcShippingCost(unitEx?.deliveryCostSar ?? base.shippingCostSar ?? null);
    setCalcPaymentFeePct(base.paymentFeePercent ?? null);
    setCalcFixedCommission(base.paymentFixedFeeSar ?? null);
    setCalcAdCostPerOrder(base.adCostPerSaleSar ?? null);
    setCalcOtherCosts(base.otherCostsSar ?? null);
    setCalcTargetMarginPct(30);
    setCalcErrors({});
    setAllowCalcSuspiciousConfirmed(false);
    setCalcResetKey((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!answers) {
      setSeededAnswersRefState(null);
      return;
    }
    seedCalculatorFromAnswers(answers);
    setSeededAnswersRefState(answers);
  }, [answers, seedCalculatorFromAnswers]);

  const activeUnitInput = useMemo<UnitEconomicsInput | null>(() => {
    if (!answers) return null;
    const activeCode =
      validateCurrencyCode(answers.currencyCode ?? answers.q1BusinessProfile.currencyCode)
        .normalizedCode ?? 'SAR';
    return {
      currencyCode: activeCode,
      sellingPriceSar: calcSellingPrice,
      productCostSar: calcProductCost,
      packagingCostSar: calcPackagingCost,
      shippingCostSar: calcShippingCost,
      paymentFeePercent: calcPaymentFeePct,
      paymentFixedFeeSar: calcFixedCommission,
      adCostPerSaleSar: calcAdCostPerOrder,
      otherCostsSar: calcOtherCosts,
      returnRatePercent: null,
      returnHandlingCostPerReturnSar: null,
      monthlyFixedOpexSar: answers.q4OperatingExpenses.monthlyFixedOpexSar,
      targetContributionMarginPercent: calcTargetMarginPct,
      allowCostExceedingPriceConfirmed: allowCalcSuspiciousConfirmed,
      allowOutlierConfirmed: allowCalcSuspiciousConfirmed,
    };
  }, [
    answers,
    calcSellingPrice,
    calcProductCost,
    calcPackagingCost,
    calcShippingCost,
    calcPaymentFeePct,
    calcFixedCommission,
    calcAdCostPerOrder,
    calcOtherCosts,
    calcTargetMarginPct,
    allowCalcSuspiciousConfirmed,
  ]);

  const inlineUnitEconomics = useMemo(() => {
    if (!activeUnitInput) return null;
    return calculateUnitEconomics(activeUnitInput);
  }, [activeUnitInput]);

  const activeCalcErrors = Object.values(calcErrors).filter((e): e is string => Boolean(e));

  const lowMarginAlert = useMemo(() => {
    if (activeCalcErrors.length > 0) return null;
    return buildLowProfitMarginAlert(inlineUnitEconomics);
  }, [activeCalcErrors.length, inlineUnitEconomics]);

  const requestAiInterpretation = useCallback(
    async (
      targetAnswers: NisabDiagnosticAnswers,
      unitInputPayload: UnitEconomicsInput | null,
      signatureAtRequest: string,
      options: { forceRefresh?: boolean } = {}
    ) => {
      if (!options.forceRefresh) {
        const cachedEntry = readCachedAiInterpretation(signatureAtRequest);
        if (cachedEntry) {
          setAiErrorAr(null);
          setAiInterpretation(cachedEntry);
          setLastInterpretedSignature(signatureAtRequest);
          return;
        }
      }
      if (aiInFlightRef.current) return;
      aiInFlightRef.current = true;
      const seq = ++aiRequestSeqRef.current;
      setAiLoading(true);
      setAiErrorAr(null);
      try {
        const res = await interpretDiagnosticWithAiOnServer({
          answers: targetAnswers,
          unitInput: unitInputPayload,
        });
        if (seq !== aiRequestSeqRef.current) return;
        const nextInterp: AiStructuredDiagnosticInterpretation = {
          maturity_score: res.maturity_score,
          problems: Array.isArray(res.problems) ? res.problems.slice(0, 2) : [],
          follow_up_question: res.follow_up_question ?? null,
        };
        writeCachedAiInterpretation(signatureAtRequest, nextInterp);
        setAiInterpretation(nextInterp);
        setLastInterpretedSignature(signatureAtRequest);
      } catch (err: unknown) {
        if (seq !== aiRequestSeqRef.current) return;
        setAiErrorAr(
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'توصيات الذكاء الاصطناعي غير متاحة مؤقتاً حالياً.'
        );
      } finally {
        aiInFlightRef.current = false;
        if (seq === aiRequestSeqRef.current) {
          setAiLoading(false);
        }
      }
    },
    []
  );

  const activeUnitSignature = useMemo(() => {
    if (!answers || !analysis || !activeUnitInput) return '';
    return `${analysis.evaluatedAt}::${JSON.stringify(activeUnitInput)}`;
  }, [answers, analysis, activeUnitInput]);

  const isAiStaleAfterCalcChange = Boolean(
    answers &&
      analysis &&
      lastInterpretedSignature &&
      activeUnitSignature &&
      activeUnitSignature !== lastInterpretedSignature &&
      activeCalcErrors.length === 0 &&
      inlineUnitEconomics?.status !== 'invalid_input'
  );

  // Clear stale AI results immediately when calculator inputs become invalid
  useEffect(() => {
    if (!answers || !analysis) {
      aiInFlightRef.current = false;
      initialAiEvaluatedAtRef.current = null;
      setAiInterpretation(null);
      setAiErrorAr(null);
      setLastInterpretedSignature('');
      return;
    }
    if (activeCalcErrors.length > 0 || inlineUnitEconomics?.status === 'invalid_input') {
      aiRequestSeqRef.current += 1;
      aiInFlightRef.current = false;
      setAiLoading(false);
      setAiInterpretation(null);
      setAiErrorAr(null);
      setLastInterpretedSignature('');
    }
  }, [answers, analysis, activeCalcErrors.length, inlineUnitEconomics?.status]);

  // Hydrate valid cached AI interpretation on dashboard open without triggering automatic AI quota calls;
  // fresh AI interpretation is always requested explicitly by the user.
  useEffect(() => {
    if (!answers || !analysis || !activeUnitInput || !activeUnitSignature) return;
    if (seededAnswersRefState !== answers) return;
    if (activeCalcErrors.length > 0 || inlineUnitEconomics?.status === 'invalid_input') return;
    if (initialAiEvaluatedAtRef.current === activeUnitSignature) return;

    const cachedEntry = readCachedAiInterpretation(activeUnitSignature);
    if (cachedEntry) {
      initialAiEvaluatedAtRef.current = activeUnitSignature;
      setAiErrorAr(null);
      setAiInterpretation(cachedEntry);
      setLastInterpretedSignature(activeUnitSignature);
    }
  }, [
    answers,
    analysis,
    seededAnswersRefState,
    activeUnitInput,
    activeUnitSignature,
    activeCalcErrors.length,
    inlineUnitEconomics?.status,
  ]);

  if (!answers || !analysis) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <div className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-8 text-center">
          <h2 className="text-xl font-bold text-[#123B70]">لا توجد نتائج تشخيص محفوظة بعد</h2>
          <div className="mt-6 flex items-center justify-center">
            <button
              type="button"
              onClick={onRestartFresh}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#2878D0] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1F63B0] transition-colors whitespace-nowrap"
            >
              <span>ابدأ التشخيص</span>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { maturityScore, financialSnapshot, topTwoProblems } = analysis;
  const evalResult = analysis.evaluationResult;
  const pricingSummary = buildDiagnosticPricingSummary(answers, analysis);
  const recommendedTools = analysis.recommendedTools ?? [];

  const isMaturityBlocked =
    Boolean(analysis.integrityReport?.hasBlockingIssues) ||
    !financialSnapshot.hasSufficientFinancialData ||
    (evalResult
      ? evalResult.evaluationStatus === 'insufficient_data' || evalResult.finalScore === null
      : false);
  const displayMaturityScore = isMaturityBlocked
    ? null
    : (evalResult?.finalScore ?? maturityScore.totalScore);
  const displayConfidenceLabel =
    evalResult?.overallConfidence === 'high'
      ? 'ثقة عالية'
      : evalResult?.overallConfidence === 'medium'
        ? 'ثقة متوسطة'
        : 'ثقة أولية';

  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const dashOffset =
    displayMaturityScore !== null
      ? circumference - (displayMaturityScore / 100) * circumference
      : circumference;

  const storeTitle = answers.q1BusinessProfile.storeName?.trim() || 'متجرك الإلكتروني';
  const sectorLabel = SECTOR_LABELS[answers.q1BusinessProfile.sector];
  const channelLabel = CHANNEL_LABELS[answers.q1BusinessProfile.primaryChannel];
  const activeCurrencyCode: SupportedCurrencyCode =
    analysis.integrityReport?.currencyCode ??
    validateCurrencyCode(answers.currencyCode ?? answers.q1BusinessProfile.currencyCode)
      .normalizedCode ??
    'SAR';
  const currencySymbol = SUPPORTED_CURRENCIES[activeCurrencyCode]?.symbolAr ?? 'ر.س';
  const integrity = analysis.integrityReport;

  const opNetFact = financialSnapshot.calculatedFacts.find(
    (f) => f.key === 'operating_net_profit'
  );
  const opNetEst = financialSnapshot.estimates.find(
    (e) => e.key === 'estimated_operating_net_profit'
  );
  const resolvedOpNet = opNetFact?.value ?? opNetEst?.estimatedValue ?? null;
  const isOpNetEstimate = !opNetFact && Boolean(opNetEst);

  // Include inline pricing/cost calculator when diagnosis indicates pricing/cost calculations are needed or user opens it
  const needsPricingCalculator =
    lowMarginAlert !== null ||
    pricingSummary.unmodeledUnitCostsWarningAr !== null ||
    pricingSummary.orderContributionSar === null ||
    pricingSummary.orderContributionSar <= 0 ||
    pricingSummary.grossMarginPercent === null ||
    pricingSummary.grossMarginPercent < 30 ||
    analysis.beforeAfterSummary?.status === 'calculated' ||
    topTwoProblems.some(
      (p) =>
        p.impactArea === 'pricing' ||
        p.impactArea === 'profitability' ||
        p.titleAr.includes('تسعير') ||
        p.titleAr.includes('هامش') ||
        p.titleAr.includes('تكلف')
    );
  const showPricingCalculator = needsPricingCalculator || manualShowCalc;

  // Merge main problems without clutter
  const additionalDetected =
    analysis.problemDetectionReport?.problems.filter(
      (dp) =>
        (dp.severity === 'critical' || dp.severity === 'high') &&
        !topTwoProblems.some((tp) => tp.titleAr === dp.titleAr)
    ) ?? [];

  const handleClarificationConfirmAsIs = async (clarificationId: string) => {
    if (!onResolveClarification || resolvingClarId) return;
    setClarificationUiError(null);
    setResolvingClarId(clarificationId);
    try {
      await onResolveClarification({
        clarificationId,
        action: 'confirm_as_is',
      });
    } catch (err: unknown) {
      setClarificationUiError(
        err instanceof Error ? err.message : 'تعذر تأكيد القيمة حالياً.'
      );
    } finally {
      setResolvingClarId(null);
    }
  };

  const handleClarificationCorrect = async (clarificationId: string, fieldKeys: string[]) => {
    if (!onResolveClarification || resolvingClarId) return;
    setClarificationUiError(null);
    const corrections: Record<string, unknown> = {};

    for (const fk of fieldKeys) {
      const key = `${clarificationId}::${fk}`;
      const raw = clarificationInputs[key]?.trim();
      if (!raw) continue;

      if (fk === 'currencyCode') {
        corrections[fk] = raw.toUpperCase();
      } else if (
        fk === 'operationsSystem' ||
        fk === 'teamSize' ||
        fk === 'cashflowClarity' ||
        fk === 'accountingLevel'
      ) {
        corrections[fk] = raw;
      } else {
        const parsed = parseStrictNumericInput(raw, {
          fieldLabelAr: fk,
          allowNegative: false,
        });
        if (!parsed.ok || parsed.isEmpty || parsed.value === null) {
          setClarificationUiError(
            parsed.errorMessageAr ?? 'أدخل قيمة رقمية صحيحة وغير سالبة للتصحيح.'
          );
          return;
        }
        corrections[fk] = parsed.value;
      }
    }

    if (Object.keys(corrections).length === 0) {
      setClarificationUiError('أدخل القيمة المصححة أولاً قبل الاعتماد.');
      return;
    }

    setResolvingClarId(clarificationId);
    try {
      await onResolveClarification({
        clarificationId,
        action: 'correct',
        corrections,
      });
    } catch (err: unknown) {
      setClarificationUiError(
        err instanceof Error ? err.message : 'تعذر اعتماد القيم المصححة.'
      );
    } finally {
      setResolvingClarId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Results Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#D8E2F0] pb-4 sm:flex-row sm:items-center print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
            <span className="font-semibold text-[#2878D0]">نتائج التشخيص</span>
            <span aria-hidden="true">·</span>
            <span>{sectorLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{channelLabel}</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold text-[#123B70]">{storeTitle}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#2878D0] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1F63B0] transition-colors whitespace-nowrap"
          >
            <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>اسأل المستشار الذكي</span>
          </button>

          <button
            type="button"
            onClick={() => onStartWizard(0)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#123B70] hover:border-[#2878D0] transition-colors whitespace-nowrap"
          >
            <PencilLine className="h-3.5 w-3.5 text-[#475569]" aria-hidden="true" />
            <span>تعديل الإجابات</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#123B70] hover:border-[#2878D0] transition-colors whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
            <span>PDF</span>
          </button>

          {onSaveCurrentToHistory && (
            <button
              type="button"
              onClick={onSaveCurrentToHistory}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#123B70] hover:border-[#2878D0] transition-colors whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-[#16865B]" aria-hidden="true" />
              <span>حفظ في السجل</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRestartFresh}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#D64545] hover:border-[#D64545] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>تشخيص جديد</span>
          </button>
        </div>
      </div>

      {/* Saved Diagnostics History Bar */}
      {savedDiagnosticsHistory.length > 0 && (
        <section
          aria-label="سجل التشخيصات المحفوظة"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] px-4 py-3 print:hidden"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
            <History className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
            <span className="font-bold text-[#123B70]">
              سجل التقارير المحفوظة ({savedDiagnosticsHistory.length})
            </span>
            <span aria-hidden="true">·</span>
            {savedDiagnosticsHistory.map((entry, idx) => {
              const isSelected = entry.entryId === activeHistoryEntryId;
              const dateLabel = new Date(entry.savedAt).toLocaleDateString('ar-SA', {
                month: 'short',
                day: 'numeric',
              });
              return (
                <div
                  key={entry.entryId}
                  className={`inline-flex items-center overflow-hidden rounded-lg border text-xs transition-colors ${
                    isSelected
                      ? 'border-[#2878D0] bg-[#E8F2FF] font-bold text-[#123B70]'
                      : 'border-[#D8E2F0] bg-[#F8FAFC] font-medium text-[#475569] hover:border-[#2878D0]/50 hover:text-[#123B70]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectHistoryEntry?.(entry)}
                    className="px-2.5 py-1 whitespace-nowrap"
                  >
                    {entry.storeName} · {dateLabel}
                    {entry.maturityScore !== null ? ` (${entry.maturityScore}%)` : ` #${idx + 1}`}
                  </button>
                  {onDeleteHistoryEntry && (
                    <button
                      type="button"
                      onClick={() => onDeleteHistoryEntry(entry.entryId)}
                      aria-label={`حذف تقرير ${entry.storeName}`}
                      title="حذف هذا التقرير من السجل"
                      className="border-r border-[#D8E2F0]/70 px-1.5 py-1 text-[#64748B] hover:bg-[#FDF1F1] hover:text-[#D64545] transition-colors"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {isGuestSession && onRequestClaimAccount && (
            <button
              type="button"
              onClick={onRequestClaimAccount}
              className="text-xs font-semibold text-[#2878D0] hover:text-[#123B70] hover:underline underline-offset-4 whitespace-nowrap"
            >
              سجّل دخولك لحفظ تقارير متجرك
            </button>
          )}
        </section>
      )}

      {/* Data Integrity Clarification Gate (Only if input verification/confirmation is needed) */}
      {integrity &&
        (integrity.isIncompleteOrPaused || integrity.pendingClarifications.length > 0) && (
          <section
            aria-label="تأكيد البيانات"
            className="rounded-xl border border-[#D64545]/35 bg-[#FDF1F1] p-5 print-avoid-break"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="h-5 w-5 shrink-0 text-[#D64545]" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold text-[#123B70]">
                    تأكيد بعض القيم لاستكمال الحسابات بدقة
                  </h2>
                  {integrity.pausedReasonsAr[0] && (
                    <p className="mt-0.5 text-xs text-[#D64545]">
                      {integrity.pausedReasonsAr[0]}
                    </p>
                  )}
                </div>
              </div>
              <span className="rounded-md bg-[#D64545] px-2.5 py-1 text-[11px] font-bold text-white">
                بانتظار التأكيد
              </span>
            </div>

            {clarificationUiError && (
              <div
                role="alert"
                className="mt-3 rounded-lg border border-[#D64545] bg-white px-3 py-2 text-xs font-semibold text-[#D64545]"
              >
                {clarificationUiError}
              </div>
            )}

            {integrity.pendingClarifications.length > 0 && (
              <div className="mt-4 space-y-3">
                {integrity.pendingClarifications.map((item) => {
                  const isResolving = resolvingClarId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#CBD5E1] bg-white p-4 text-xs"
                    >
                      <p className="font-semibold text-[#123B70]">{item.issueExplanationAr}</p>
                      <p className="mt-1 text-[#475569]">{item.clarificationQuestionAr}</p>

                      {onResolveClarification && (
                        <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-[#D8E2F0] pt-3 print:hidden">
                          {item.fieldKeys.map((fk) => {
                            const draftKey = `${item.id}::${fk}`;
                            return (
                              <div key={fk} className="min-w-[140px]">
                                <input
                                  id={`clar-${draftKey}`}
                                  type="text"
                                  value={clarificationInputs[draftKey] ?? ''}
                                  onChange={(e) =>
                                    setClarificationInputs((prev) => ({
                                      ...prev,
                                      [draftKey]: e.target.value,
                                    }))
                                  }
                                  placeholder={fk === 'currencyCode' ? 'SAR' : 'القيمة الصحيحة...'}
                                  className="w-full rounded-lg border border-[#CBD5E1] bg-[#F3F6FA] px-2.5 py-1.5 font-mono text-xs text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                                />
                              </div>
                            );
                          })}

                          <button
                            type="button"
                            disabled={isResolving}
                            onClick={() => void handleClarificationCorrect(item.id, item.fieldKeys)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#2878D0] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#1F63B0] disabled:opacity-50"
                          >
                            اعتماد وإعادة الحساب
                          </button>

                          {item.canConfirmAsIs && (
                            <button
                              type="button"
                              disabled={isResolving}
                              onClick={() => void handleClarificationConfirmAsIs(item.id)}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#2878D0]/40 bg-[#E8F2FF] px-3.5 py-1.5 text-xs font-semibold text-[#123B70] hover:bg-[#D8E9FF] disabled:opacity-50"
                            >
                              تأكيد كما هي
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

      {/* 1. Business Maturity Score (/100) + 2. Actual vs Estimated Financial Impact */}
      <div className="grid gap-6 lg:grid-cols-12 print-avoid-break">
        {/* Maturity Score /100 */}
        <section className="flex flex-col justify-between rounded-xl border border-[#123B70] bg-[#123B70] p-6 text-white lg:col-span-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#E8F2FF]">درجة نضج المتجر</p>
              <h2 className="mt-1 text-lg font-bold text-white">
                {evalResult?.ratingLabelAr ?? maturityScore.tierLabelAr}
              </h2>
            </div>
            <span className="text-xs font-semibold text-[#E8F2FF]">{displayConfidenceLabel}</span>
          </div>

          <div className="my-5 flex flex-col items-center gap-5 sm:flex-row">
            <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
              <svg className="h-28 w-28 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth="10"
                />
                {displayMaturityScore !== null && (
                  <circle
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke="#2878D0"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                {displayMaturityScore !== null ? (
                  <>
                    <span className="font-mono text-3xl font-bold tabular-nums text-white">
                      {displayMaturityScore}
                    </span>
                    <span className="font-mono text-xs text-[#E8F2FF]">/ 100</span>
                  </>
                ) : (
                  <>
                    <span className="text-xs font-bold text-[#E8F2FF]">غير مقيّم</span>
                    <span className="mt-0.5 text-[10px] text-white/75">بيانات ناقصة</span>
                  </>
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              {maturityScore.dimensions.map((dim) => {
                const st = getStatusLabel(dim.status);
                return (
                  <div key={dim.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-white/90">{dim.titleAr}</span>
                    <span className="shrink-0 font-mono font-bold tabular-nums text-[#E8F2FF]">
                      {dim.score}/{dim.maxScore}{' '}
                      <span className="font-sans text-[10px] font-normal opacity-80">
                        ({st.text})
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-3 text-xs text-white/80">
            <span className="tabular-nums">
              اكتمال البيانات: {financialSnapshot.dataCompletenessPercent}%
            </span>
            {displayMaturityScore === null ? (
              <button
                type="button"
                onClick={() => onStartWizard(1)}
                className="rounded-lg bg-[#2878D0] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1F63B0] transition-colors whitespace-nowrap shrink-0 print:hidden"
              >
                استكمال البيانات الناقصة
              </button>
            ) : (
              <span className="text-[#E8F2FF]">العملة: {currencySymbol}</span>
            )}
          </div>
        </section>

        {/* Financial Impact (Actual vs Estimated) */}
        <section className="flex flex-col justify-between rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E2F0] pb-3">
            <h2 className="text-base font-bold text-[#123B70]">الأثر المالي (فعلي مقابل تقديري)</h2>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="text-[#16865B]">● فعلي مؤكد</span>
              <span className="text-[#2878D0]">● تقديري</span>
              <span className="text-[#D64545]">● ناقص</span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {/* AOV */}
            <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#475569]">متوسط قيمة الطلب</span>
                <span
                  className={`font-semibold ${
                    pricingSummary.sellingPriceSource === 'missing'
                      ? 'text-[#D64545]'
                      : 'text-[#16865B]'
                  }`}
                >
                  {pricingSummary.sellingPriceSource === 'missing' ? 'ناقص' : 'فعلي مؤكد'}
                </span>
              </div>
              <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#123B70]">
                {pricingSummary.sellingPricePerOrderSar !== null
                  ? formatNumber(pricingSummary.sellingPricePerOrderSar, 'SAR', currencySymbol)
                  : 'غير متوفر'}
              </p>
            </div>

            {/* Product + Ad Cost per Order */}
            <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#475569]">تكلفة المنتج للطلب</span>
                <span
                  className={`font-semibold ${
                    pricingSummary.unitProductCostSource === 'exact_cogs'
                      ? 'text-[#16865B]'
                      : pricingSummary.unitProductCostSource === 'estimated_percent'
                        ? 'text-[#2878D0]'
                        : 'text-[#D64545]'
                  }`}
                >
                  {pricingSummary.unitProductCostSource === 'exact_cogs'
                    ? 'فعلي مؤكد'
                    : pricingSummary.unitProductCostSource === 'estimated_percent'
                      ? 'تقدير استرشادي'
                      : 'ناقص'}
                </span>
              </div>
              <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#123B70]">
                {pricingSummary.unitProductCostSar !== null
                  ? formatNumber(pricingSummary.unitProductCostSar, 'SAR', currencySymbol)
                  : 'غير متوفر'}
              </p>
              {pricingSummary.adCostPerOrderSar !== null && (
                <p className="mt-1 text-[11px] text-[#475569]">
                  + إعلان للطلب: {formatNumber(pricingSummary.adCostPerOrderSar, 'SAR', currencySymbol)}
                </p>
              )}
            </div>

            {/* Contribution Margin per Order */}
            <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#475569]">صافي المساهمة للطلب</span>
                <span
                  className={`font-semibold ${
                    pricingSummary.orderContributionSar === null ||
                    pricingSummary.orderContributionSar <= 0
                      ? 'text-[#D64545]'
                      : pricingSummary.orderContributionIsEstimate
                        ? 'text-[#2878D0]'
                        : 'text-[#16865B]'
                  }`}
                >
                  {pricingSummary.orderContributionSar === null
                    ? 'غير محسوب'
                    : pricingSummary.orderContributionIsEstimate
                      ? 'تقدير استرشادي'
                      : 'فعلي مؤكد'}
                </span>
              </div>
              <p
                className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
                  pricingSummary.orderContributionSar !== null &&
                  pricingSummary.orderContributionSar <= 0
                    ? 'text-[#D64545]'
                    : 'text-[#123B70]'
                }`}
              >
                {pricingSummary.orderContributionSar !== null
                  ? `${formatNumber(pricingSummary.orderContributionSar, 'SAR', currencySymbol)} (${pricingSummary.orderContributionPercent}%)`
                  : 'غير متوفر'}
              </p>
            </div>

            {/* Gross Margin & Net Operating Profit */}
            <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#475569]">صافي التشغيل الشهري</span>
                <span
                  className={`font-semibold ${
                    resolvedOpNet === null
                      ? 'text-[#D64545]'
                      : resolvedOpNet < 0
                        ? 'text-[#D64545]'
                        : isOpNetEstimate
                          ? 'text-[#2878D0]'
                          : 'text-[#16865B]'
                  }`}
                >
                  {resolvedOpNet === null
                    ? 'ناقص'
                    : isOpNetEstimate
                      ? 'تقدير استرشادي'
                      : 'فعلي مؤكد'}
                </span>
              </div>
              <p
                className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
                  resolvedOpNet !== null && resolvedOpNet < 0 ? 'text-[#D64545]' : 'text-[#123B70]'
                }`}
              >
                {resolvedOpNet !== null
                  ? formatNumber(resolvedOpNet, 'SAR', currencySymbol)
                  : 'غير متوفر'}
              </p>
              {pricingSummary.grossMarginPercent !== null && (
                <p className="mt-1 text-[11px] text-[#475569]">
                  الهامش الإجمالي: {formatNumber(pricingSummary.grossMarginPercent, '%')} (
                  {pricingSummary.grossMarginIsEstimate ? 'تقديري' : 'فعلي'})
                </p>
              )}
            </div>
          </div>

          {pricingSummary.unmodeledUnitCostsWarningAr && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#2878D0]/30 bg-[#E8F2FF] px-3.5 py-2.5 text-xs text-[#123B70]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2878D0]" aria-hidden="true" />
              <span>{pricingSummary.unmodeledUnitCostsWarningAr}</span>
            </div>
          )}

          {financialSnapshot.missingData.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D64545]/25 bg-[#FDF1F1] px-3.5 py-2 text-xs text-[#D64545]">
              <span>
                بيانات ناقصة ({financialSnapshot.missingData.length}):{' '}
                {financialSnapshot.missingData
                  .slice(0, 3)
                  .map((m) => m.labelAr)
                  .join(' · ')}
              </span>
              <button
                type="button"
                onClick={() => onStartWizard(QUESTION_ID_TO_STEP[financialSnapshot.missingData[0].questionId])}
                className="font-bold text-[#123B70] hover:underline print:hidden"
              >
                استكمال الآن
              </button>
            </div>
          )}
        </section>
      </div>

      {/* 3. Main Problems Discovered */}
      <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print-avoid-break">
        <div className="mb-4 flex items-center gap-2.5 border-b border-[#D8E2F0] pb-3">
          <ShieldAlert className="h-5 w-5 text-[#D64545]" aria-hidden="true" />
          <h2 className="text-lg font-bold text-[#123B70]">المشكلات الرئيسية المكتشفة</h2>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          {topTwoProblems.map((prob) => (
            <article
              key={prob.id}
              className="flex flex-col justify-between rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-5"
            >
              <div>
                <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#D64545]">المشكلة #{prob.rank}</span>
                  <span className="font-semibold tabular-nums text-[#475569]">
                    الخطورة: {prob.severityScore}/100
                  </span>
                </div>
                <h3 className="text-base font-bold text-[#123B70]">{prob.titleAr}</h3>

                {prob.evidenceAr.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs text-[#475569]">
                    {prob.evidenceAr.slice(0, 2).map((ev, i) => (
                      <li key={i}>• {ev}</li>
                    ))}
                  </ul>
                )}

                <p className="mt-2.5 text-xs font-semibold leading-relaxed text-[#D64545]">
                  الأثر: {prob.businessImpactAr}
                </p>

                <div className="mt-3.5 border-t border-[#D8E2F0] pt-3">
                  <p className="text-xs font-bold text-[#16865B]">الحل المقترح:</p>
                  <p className="mt-1 text-xs font-semibold leading-relaxed text-[#123B70]">
                    {prob.solutionSummaryAr}
                  </p>
                  {prob.solutionStepsAr && prob.solutionStepsAr.length > 0 && (
                    <ol className="mt-2 space-y-1 text-xs text-[#475569]">
                      {prob.solutionStepsAr.slice(0, 2).map((step, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="font-mono font-bold tabular-nums text-[#2878D0]">
                            {idx + 1}.
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>

              <p className="mt-3.5 border-t border-[#D8E2F0] pt-2.5 text-xs font-semibold text-[#16865B]">
                النتيجة المتوقعة: {prob.expectedFixOutcomeAr}
              </p>
            </article>
          ))}

          {additionalDetected.slice(0, 2).map((dp) => (
            <article
              key={dp.id}
              className="flex flex-col justify-between rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-5"
            >
              <div>
                <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#2878D0]">{dp.domainLabelAr}</span>
                  <span className="font-semibold tabular-nums text-[#D64545]">
                    {dp.severity === 'critical' ? 'حرج' : 'مرتفع'} · {dp.severityScore}/100
                  </span>
                </div>
                <h3 className="text-base font-bold text-[#123B70]">{dp.titleAr}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#475569]">{dp.symptomSummaryAr}</p>
                <p className="mt-2 text-xs font-semibold text-[#D64545]">
                  الأثر: {dp.businessImpactAr}
                </p>
              </div>
              <p className="mt-3.5 border-t border-[#D8E2F0] pt-2.5 text-xs font-semibold text-[#16865B]">
                الحل: {dp.recommendedActionAr}
              </p>
            </article>
          ))}
        </div>

        {/* AI Diagnostic Interpretation grounded strictly in validated data */}
        <div className="mt-5 border-t border-[#D8E2F0] pt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#123B70]">
                تفسير الذكاء الاصطناعي للبيانات الموثقة
              </h3>
            </div>
            <div className="flex items-center gap-2 print:hidden">
              {aiInterpretation && (
                <span className="rounded-md bg-[#E8F2FF] px-2.5 py-1 font-mono text-[11px] font-bold text-[#123B70]">
                  النضج:{' '}
                  {aiInterpretation.maturity_score !== null
                    ? `${aiInterpretation.maturity_score}/100`
                    : 'غير متاح'}
                </span>
              )}
              <button
                type="button"
                disabled={
                  aiLoading ||
                  activeCalcErrors.length > 0 ||
                  inlineUnitEconomics?.status === 'invalid_input'
                }
                onClick={() =>
                  void requestAiInterpretation(
                    answers,
                    activeCalcErrors.length === 0 &&
                      inlineUnitEconomics?.status !== 'invalid_input'
                      ? activeUnitInput
                      : null,
                    activeUnitSignature,
                    { forceRefresh: true }
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                  isAiStaleAfterCalcChange
                    ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70] hover:bg-[#DCEBFF]'
                    : 'border-[#D8E2F0] bg-[#F3F6FA] text-[#123B70] hover:border-[#2878D0]'
                }`}
              >
                <RefreshCw
                  className={`h-3 w-3 ${aiLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>تحديث التفسير الذكي</span>
              </button>
            </div>
          </div>

          {isAiStaleAfterCalcChange && !aiLoading && (
            <div
              role="status"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2878D0]/30 bg-[#E8F2FF]/70 px-3 py-2 text-xs text-[#123B70] print:hidden"
            >
              <span>
                تم تحديث الحسابات المالية والتنبيهات فورياً — اضغط «تحديث التفسير الذكي» عند الرغبة في إعادة تحليل الذكاء الاصطناعي.
              </span>
            </div>
          )}

          {aiLoading ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4 text-xs text-[#475569]">
              <Loader2 className="h-4 w-4 animate-spin text-[#2878D0]" aria-hidden="true" />
              <span>جارٍ تحليل الإجابات الست ونتائج المحرك المالي الموثقة...</span>
            </div>
          ) : aiErrorAr ? (
            (() => {
              const fallback = buildDeterministicDashboardFallback({
                answers,
                analysis,
                unitEconomics: inlineUnitEconomics,
              });
              return (
                <div className="space-y-4">
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4 text-xs text-[#1E293B]"
                  >
                    <div className="space-y-1">
                      <p className="font-bold text-[#123B70]">
                        توصيات الذكاء الاصطناعي غير متاحة مؤقتاً حالياً
                      </p>
                      <p className="text-[#475569]">
                        تستمر الحسابات المالية ورسائل التحقق وتنبيهات هامش الربح بالعمل بشكل طبيعي. ({aiErrorAr})
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={
                        activeCalcErrors.length > 0 || inlineUnitEconomics?.status === 'invalid_input'
                      }
                      onClick={() =>
                        void requestAiInterpretation(
                          answers,
                          activeCalcErrors.length === 0 &&
                            inlineUnitEconomics?.status !== 'invalid_input'
                            ? activeUnitInput
                            : null,
                          activeUnitSignature,
                          { forceRefresh: true }
                        )
                      }
                      className="rounded-lg bg-[#2878D0] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1F63B0] disabled:opacity-50"
                    >
                      إعادة المحاولة
                    </button>
                  </div>

                  <div
                    data-testid="dashboard-rule-fallback"
                    className="space-y-3 rounded-xl border border-[#123B70]/20 bg-[#FFFFFF] p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E2F0] pb-2.5">
                      <span className="inline-flex items-center gap-1.5 rounded bg-[#E8F2FF] px-2.5 py-1 text-[11px] font-bold text-[#123B70]">
                        <Calculator className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
                        <span>{fallback.badgeAr}</span>
                      </span>
                      <span className="text-[11px] font-semibold text-[#475569]">
                        محسوب برمجياً من أرقامك الموثقة
                      </span>
                    </div>

                    <p className="font-bold text-[#123B70]">{fallback.summaryHeadlineAr}</p>

                    {fallback.lowMarginExplanationAr && (
                      <p className="rounded-lg border border-[#D64545]/25 bg-[#FDF1F1] px-3 py-2 text-[#1E293B]">
                        {fallback.lowMarginExplanationAr}
                      </p>
                    )}

                    {fallback.costDrivers.length > 0 && (
                      <div className="rounded-lg border border-[#D8E2F0] bg-[#F3F6FA] p-3">
                        <p className="mb-2 font-bold text-[#123B70]">
                          محركات التكلفة لكل طلب (مرتبة حسب الأثر):
                        </p>
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {fallback.costDrivers.map((driver) => (
                            <div
                              key={driver.key}
                              className="flex items-center justify-between rounded bg-white px-2.5 py-1.5"
                            >
                              <span className="text-[#1E293B]">{driver.labelAr}</span>
                              <span className="font-mono font-bold tabular-nums text-[#123B70]">
                                {driver.amountSar} {fallback.currencySymbolAr}
                                {driver.shareOfPricePercent !== null
                                  ? ` (${driver.shareOfPricePercent}%)`
                                  : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {fallback.problems.length > 0 && (
                      <div className="grid gap-3 md:grid-cols-2">
                        {fallback.problems.slice(0, 2).map((item, idx) => (
                          <article
                            key={`${item.problem}-${idx}`}
                            className="flex flex-col justify-between rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-3.5"
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-[#123B70]">
                                  توصية برمجية #{idx + 1}
                                </span>
                                {item.tool && (
                                  <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-[#123B70]">
                                    {item.tool}
                                  </span>
                                )}
                              </div>
                              <p className="font-bold text-[#123B70]">{item.problem}</p>
                              <p className="leading-relaxed text-[#475569]">
                                <span className="font-semibold text-[#D64545]">الأثر: </span>
                                {item.impact}
                              </p>
                            </div>
                            <p className="mt-2.5 border-t border-[#D8E2F0] pt-2 leading-relaxed text-[#16865B]">
                              <span className="font-bold">الحل المقترح: </span>
                              {item.solution}
                            </p>
                          </article>
                        ))}
                      </div>
                    )}

                    {fallback.follow_up_question && (
                      <p className="rounded-lg border border-[#D8E2F0] bg-[#F3F6FA] px-3 py-2 text-[#123B70]">
                        <span className="font-bold text-[#2878D0]">بند يستحق استكماله: </span>
                        {fallback.follow_up_question}
                      </p>
                    )}
                  </div>
                </div>
              );
            })()
          ) : aiInterpretation ? (
            <div className="space-y-3">
              {aiInterpretation.problems.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-2">
                  {aiInterpretation.problems.slice(0, 2).map((item, idx) => (
                    <article
                      key={`${item.problem}-${idx}`}
                      className="flex flex-col justify-between rounded-xl border border-[#2878D0]/25 bg-[#E8F2FF]/45 p-4 text-xs"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#2878D0]">تشخيص #{idx + 1}</span>
                          {item.tool && (
                            <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-[#123B70]">
                              {item.tool}
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm font-bold text-[#123B70]">{item.problem}</h4>
                        <p className="font-semibold leading-relaxed text-[#D64545]">
                          الأثر: {item.impact}
                        </p>
                      </div>
                      <p className="mt-3 border-t border-[#D8E2F0] pt-2.5 font-semibold leading-relaxed text-[#16865B]">
                        التوصية: {item.solution}
                      </p>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4 text-xs text-[#475569]">
                  البيانات المالية المكتملة حالياً لا تكفي لإصدار توصية ذكية إضافية دون افتراضات؛ استكمل القيم الناقصة ثم حدّث التفسير الذكي.
                </div>
              )}

              {aiInterpretation.follow_up_question && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2878D0]/30 bg-[#E8F2FF] px-3.5 py-2.5 text-xs text-[#123B70]">
                  <span>
                    <strong className="font-bold">سؤال متابعة مقترح:</strong>{' '}
                    {aiInterpretation.follow_up_question}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenChat}
                    className="font-bold text-[#2878D0] hover:underline print:hidden"
                  >
                    أجب في المستشار الذكي
                  </button>
                </div>
              )}
            </div>
          ) : activeCalcErrors.length === 0 && inlineUnitEconomics?.status !== 'invalid_input' ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4 text-xs text-[#475569]">
              <span>
                التشخيص المالي والتوصيات الأساسية أعلاه محسوبة فورياً من أرقامك الموثقة دون استهلاك حصّة الذكاء الاصطناعي. اضغط للحصول على تفسير إضافي بالذكاء الاصطناعي عند الحاجة.
              </span>
              <button
                type="button"
                data-testid="dashboard-request-ai-btn"
                onClick={() =>
                  void requestAiInterpretation(
                    answers,
                    activeUnitInput,
                    activeUnitSignature,
                    { forceRefresh: true }
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2878D0] px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#1F63B0] transition-colors shrink-0 print:hidden"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>توليد التفسير الذكي</span>
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {/* 4. Cost & Pricing Calculator */}
      {!showPricingCalculator && (
        <div className="flex justify-end print:hidden">
          <button
            type="button"
            onClick={() => setManualShowCalc(true)}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[#2878D0]/40 bg-[#FFFFFF] px-4 py-1.5 text-xs font-semibold text-[#123B70] hover:bg-[#E8F2FF] transition-colors"
          >
            <Calculator className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
            <span>فتح حاسبة التسعير والتكلفة للطلب</span>
          </button>
        </div>
      )}

      {showPricingCalculator && inlineUnitEconomics && (
        <section className="rounded-xl border border-[#2878D0]/35 bg-[#FFFFFF] p-6 print-avoid-break">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E2F0] pb-3">
            <div className="flex items-center gap-2">
              <Calculator className="h-5 w-5 text-[#2878D0]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[#123B70]">حاسبة التسعير والتكلفة للطلب</h2>
            </div>
            <div className="flex items-center gap-3">
              {needsPricingCalculator && (
                <span className="text-xs font-medium text-[#2878D0]">
                  مطلوبة بناءً على فجوة التسعير أو التكاليف غير المدمجة
                </span>
              )}
              <button
                type="button"
                onClick={() => seedCalculatorFromAnswers(answers)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E2F0] bg-[#F3F6FA] px-2.5 py-1 text-[11px] font-semibold text-[#475569] hover:border-[#2878D0] hover:text-[#123B70] print:hidden"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>إعادة القيم</span>
              </button>
            </div>
          </div>

          <div key={calcResetKey} className="grid gap-3 sm:grid-cols-3 lg:grid-cols-3">
            <CalcInputField
              id="calc-selling-price"
              label="سعر البيع للطلب"
              value={calcSellingPrice}
              allowZero={false}
              required
              onChange={(val) => {
                setAllowCalcSuspiciousConfirmed(false);
                setCalcSellingPrice(val);
              }}
              onInvalidStateChange={handleCalcErrorChange}
              unit={currencySymbol}
            />
            <CalcInputField
              id="calc-product-cost"
              label="تكلفة الشراء / المنتج"
              value={calcProductCost}
              required
              onChange={(val) => {
                setAllowCalcSuspiciousConfirmed(false);
                setCalcProductCost(val);
              }}
              onInvalidStateChange={handleCalcErrorChange}
              unit={currencySymbol}
            />
            <CalcInputField
              id="calc-packaging-cost"
              label="تكلفة التغليف"
              value={calcPackagingCost}
              required
              onChange={(val) => {
                setAllowCalcSuspiciousConfirmed(false);
                setCalcPackagingCost(val);
              }}
              onInvalidStateChange={handleCalcErrorChange}
              unit={currencySymbol}
            />
            <CalcInputField
              id="calc-shipping-cost"
              label="تكلفة الشحن / التوصيل"
              value={calcShippingCost}
              required
              onChange={(val) => {
                setAllowCalcSuspiciousConfirmed(false);
                setCalcShippingCost(val);
              }}
              onInvalidStateChange={handleCalcErrorChange}
              unit={currencySymbol}
            />
            <CalcInputField
              id="calc-payment-fee"
              label="نسبة العمولة / الدفع"
              value={calcPaymentFeePct}
              maxAllowed={100}
              placeholder="اختياري"
              onChange={setCalcPaymentFeePct}
              onInvalidStateChange={handleCalcErrorChange}
              unit="%"
            />
            <CalcInputField
              id="calc-fixed-commission"
              label="عمولة ثابتة للطلب"
              value={calcFixedCommission}
              placeholder="اختياري"
              onChange={(val) => {
                setAllowCalcSuspiciousConfirmed(false);
                setCalcFixedCommission(val);
              }}
              onInvalidStateChange={handleCalcErrorChange}
              unit={currencySymbol}
            />
            <CalcInputField
              id="calc-ad-cost"
              label="تكلفة الإعلان للطلب"
              value={calcAdCostPerOrder}
              placeholder="اختياري"
              onChange={(val) => {
                setAllowCalcSuspiciousConfirmed(false);
                setCalcAdCostPerOrder(val);
              }}
              onInvalidStateChange={handleCalcErrorChange}
              unit={currencySymbol}
            />
            <CalcInputField
              id="calc-other-costs"
              label="تكاليف أخرى منطبقة"
              value={calcOtherCosts}
              placeholder="اختياري"
              onChange={(val) => {
                setAllowCalcSuspiciousConfirmed(false);
                setCalcOtherCosts(val);
              }}
              onInvalidStateChange={handleCalcErrorChange}
              unit={currencySymbol}
            />
            <CalcInputField
              id="calc-target-margin"
              label="هامش الربح المستهدف"
              value={calcTargetMarginPct}
              allowZero={false}
              strictLessThan={100}
              required
              onChange={setCalcTargetMarginPct}
              onInvalidStateChange={handleCalcErrorChange}
              unit="%"
            />
          </div>

          {activeCalcErrors.length > 0 || inlineUnitEconomics.status === 'invalid_input' ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#D64545]/35 bg-[#FDF1F1] p-3.5 text-xs font-semibold text-[#D64545]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p>تعذر إجراء الحساب المالي لوجود قيمة غير صالحة:</p>
                <p className="mt-1 font-normal text-[#1E293B]">
                  {activeCalcErrors[0] ?? inlineUnitEconomics.pausedReasonAr}
                </p>
              </div>
            </div>
          ) : inlineUnitEconomics.status === 'paused_pending_confirmation' ? (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-[#D64545]/35 bg-[#FDF1F1] p-4 text-xs text-[#1E293B]"
            >
              <p className="font-bold text-[#D64545]">
                تم إيقاف الحساب مؤقتاً للتحقق من القيم المدخلة:
              </p>
              <p className="mt-1 leading-relaxed">{inlineUnitEconomics.pausedReasonAr}</p>
              {inlineUnitEconomics.clarificationRequired?.clarificationQuestionAr && (
                <p className="mt-1 font-semibold text-[#123B70]">
                  {inlineUnitEconomics.clarificationRequired.clarificationQuestionAr}
                </p>
              )}
              {inlineUnitEconomics.clarificationRequired?.canConfirmAsIs && (
                <button
                  type="button"
                  onClick={() => setAllowCalcSuspiciousConfirmed(true)}
                  className="mt-3 inline-flex items-center rounded-lg bg-[#123B70] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#0E2E59]"
                >
                  تأكيد الأرقام والمتابعة
                </button>
              )}
            </div>
          ) : inlineUnitEconomics.status === 'insufficient_data' ? (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-[#CBD5E1] bg-[#F3F6FA] p-3.5 text-xs text-[#123B70]"
            >
              <p className="font-bold">
                أدخل جميع الحقول المطلوبة لحساب النتائج بدقة (لا تُفترض أي قيمة مفقودة بصفر):
              </p>
              <ul className="mt-1.5 list-inside list-disc space-y-0.5 text-[#D64545]">
                {inlineUnitEconomics.missingRequiredFields.map((fieldLabel) => (
                  <li key={fieldLabel}>{fieldLabel}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {lowMarginAlert && (
                <div
                  role="alert"
                  className={`rounded-xl border p-4 text-xs ${
                    lowMarginAlert.severity === 'critical'
                      ? 'border-[#D64545]/50 bg-[#FDF1F1] text-[#1E293B]'
                      : 'border-[#D97706]/50 bg-[#FFFBEB] text-[#1E293B]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle
                        className={`h-4 w-4 shrink-0 ${
                          lowMarginAlert.severity === 'critical'
                            ? 'text-[#D64545]'
                            : 'text-[#B45309]'
                        }`}
                        aria-hidden="true"
                      />
                      <p
                        className={`font-bold ${
                          lowMarginAlert.severity === 'critical'
                            ? 'text-[#D64545]'
                            : 'text-[#92400E]'
                        }`}
                      >
                        {lowMarginAlert.titleAr}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[11px] font-bold tabular-nums">
                      <span
                        className={
                          lowMarginAlert.severity === 'critical'
                            ? 'text-[#D64545]'
                            : 'text-[#B45309]'
                        }
                      >
                        الفعلي: {formatNumber(lowMarginAlert.actualMarginPercent, '%')}
                      </span>
                      <span className="text-[#123B70]">
                        المستهدف: {formatNumber(lowMarginAlert.targetMarginPercent, '%')}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2 leading-relaxed">{lowMarginAlert.explanationAr}</p>
                  <p className="mt-1.5 font-semibold text-[#123B70]">
                    {lowMarginAlert.recommendedActionAr}
                  </p>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
                  <p className="text-xs font-medium text-[#475569]">إجمالي التكلفة للطلب</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#123B70]">
                    {inlineUnitEconomics.costBreakdown.totalVariableCostPerUnitSar !== null
                      ? formatNumber(
                          inlineUnitEconomics.costBreakdown.totalVariableCostPerUnitSar,
                          'SAR',
                          currencySymbol
                        )
                      : '—'}
                  </p>
                </div>

                <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
                  <p className="text-xs font-medium text-[#475569]">صافي الربح للطلب</p>
                  <p
                    className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                      inlineUnitEconomics.profitability.isSellingAtLoss
                        ? 'text-[#D64545]'
                        : 'text-[#16865B]'
                    }`}
                  >
                    {inlineUnitEconomics.profitability.contributionMarginPerUnitSar !== null
                      ? formatNumber(
                          inlineUnitEconomics.profitability.contributionMarginPerUnitSar,
                          'SAR',
                          currencySymbol
                        )
                      : '—'}
                  </p>
                </div>

                <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
                  <p className="text-xs font-medium text-[#475569]">هامش الربح</p>
                  <p
                    className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                      inlineUnitEconomics.profitability.isSellingAtLoss
                        ? 'text-[#D64545]'
                        : 'text-[#16865B]'
                    }`}
                  >
                    {inlineUnitEconomics.profitability.contributionMarginPercent !== null
                      ? formatNumber(
                          inlineUnitEconomics.profitability.contributionMarginPercent,
                          '%'
                        )
                      : '—'}
                  </p>
                </div>

                <div className="rounded-xl border border-[#123B70] bg-[#123B70] p-4 text-white">
                  <p className="text-xs font-medium text-[#E8F2FF]">
                    السعر المقترح للبيع ({calcTargetMarginPct}% هامش)
                  </p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-white">
                    {inlineUnitEconomics.targetPricing.recommendedSellingPriceSar !== null
                      ? formatNumber(
                          inlineUnitEconomics.targetPricing.recommendedSellingPriceSar,
                          'SAR',
                          currencySymbol
                        )
                      : 'غير متاح'}
                  </p>
                </div>
              </div>

              {inlineUnitEconomics.targetPricing.status === 'invalid_margin_and_fee_sum' ? (
                <div
                  role="alert"
                  className="rounded-lg border border-[#D64545]/35 bg-[#FDF1F1] px-3.5 py-2.5 text-xs font-semibold text-[#D64545]"
                >
                  {inlineUnitEconomics.targetPricing.noteAr}
                </div>
              ) : (
                <p className="text-xs text-[#475569]">
                  {inlineUnitEconomics.targetPricing.noteAr}
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* 5. Specific Recommended Solutions */}
      <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print-avoid-break">
        <div className="mb-4 flex items-center gap-2.5 border-b border-[#D8E2F0] pb-3">
          <CheckCircle2 className="h-5 w-5 text-[#16865B]" aria-hidden="true" />
          <h2 className="text-lg font-bold text-[#123B70]">الحلول الموصى بها</h2>
        </div>

        {analysis.topThreeActions && analysis.topThreeActions.length > 0 && (
          <div className="grid gap-4 lg:grid-cols-3">
            {analysis.topThreeActions.slice(0, 3).map((act) => (
              <article
                key={act.rank}
                className="flex flex-col justify-between rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4"
              >
                <div className="space-y-2 text-xs">
                  <span className="font-mono font-bold text-[#2878D0]">#0{act.rank}</span>
                  <h3 className="text-sm font-bold leading-snug text-[#123B70]">{act.titleAr}</h3>
                  <p className="leading-relaxed text-[#1E293B]">{act.ownerActionAr}</p>
                </div>

                <div className="mt-3 space-y-1 border-t border-[#D8E2F0] pt-2.5 text-xs">
                  <p className="font-semibold text-[#16865B]">{act.expectedOutcomeAr}</p>
                  {act.estimatedCostAr && (
                    <p className="font-medium text-[#475569]">التكلفة: {act.estimatedCostAr}</p>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        {recommendedTools.length > 0 && (
          <div className="mt-5 border-t border-[#D8E2F0] pt-5">
            <div className="mb-3 flex items-center gap-2">
              <Wrench className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#123B70]">أدوات تنفيذية متوافقة مع ميزانيتك</h3>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {recommendedTools.map((tool) => (
                <div
                  key={tool.id}
                  className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#123B70]">{tool.nameAr}</span>
                    <span className="font-semibold text-[#16865B]">{tool.estimatedCostAr}</span>
                  </div>
                  <p className="mt-1.5 leading-relaxed text-[#475569]">{tool.whyRecommendedAr}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Direct Consultant Bar */}
      <section className="flex flex-col items-start justify-between gap-4 rounded-xl border border-[#123B70] bg-[#123B70] p-5 text-white sm:flex-row sm:items-center print:hidden">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-[#E8F2FF]" aria-hidden="true" />
          <span className="text-sm font-bold text-white">هل تحتاج توضيحاً إضافياً حول نتائجك؟</span>
        </div>

        <button
          type="button"
          onClick={onOpenChat}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#2878D0] px-5 py-2 text-xs font-bold text-white hover:bg-[#1F63B0] transition-colors whitespace-nowrap shrink-0"
        >
          <MessageSquareText className="h-4 w-4" aria-hidden="true" />
          <span>فتح المستشار الذكي</span>
        </button>
      </section>
    </div>
  );
}
