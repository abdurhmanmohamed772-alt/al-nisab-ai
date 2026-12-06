/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  Loader2,
  MessageSquareText,
  RefreshCw,
} from 'lucide-react';
import {
  AccountingLevel,
  applyClarificationResolution,
  AutomationLevel,
  buildDeterministicWizardFallback,
  BusinessSector,
  CashflowClarity,
  ClarificationRequestItem,
  ConversationalExtractedSignals,
  CostInclusionScope,
  DigitalBudgetTier,
  evaluateDiagnosticIntegrity,
  GrowthBarrier,
  NISAB_DIAGNOSTIC_QUESTIONS,
  NisabDiagnosticAnswers,
  OperationsSystem,
  parseStrictNumericInput,
  PricingMethod,
  PrimaryGoal,
  ResolvedClarificationRecord,
  SalesChannel,
  SUPPORTED_CURRENCIES,
  SupportedCurrencyCode,
  TeamSizeOption,
  TrackingMethod,
  validateCurrencyCode,
  WizardStepAiAnalysisResult,
} from '../core/nisab';
import { analyzeWizardStepOnServer, ApiClientError } from '../services/api';
import { NisabLogo } from './NisabLogo';

interface DiagnosticWizardProps {
  initialAnswers?: NisabDiagnosticAnswers | null;
  initialStep?: number;
  onComplete: (
    answers: NisabDiagnosticAnswers,
    meta?: {
      originalAnswersSnapshot?: NisabDiagnosticAnswers;
      resolvedClarifications?: ResolvedClarificationRecord[];
    }
  ) => Promise<void>;
  onSaveDraft?: (stepIndex: number, answers: NisabDiagnosticAnswers) => void;
  onCancel: () => void;
}

export const DEFAULT_DIAGNOSTIC_ANSWERS: NisabDiagnosticAnswers = {
  q1BusinessProfile: {
    storeName: '',
    sector: 'fashion_apparel',
    primaryChannel: 'standalone_store',
    salesChannels: ['standalone_store'],
    averageOrderValueSar: null,
    averageSellingPriceSar: null,
  },
  q2SalesRevenue: {
    monthlyRevenueSar: null,
    monthlyOrdersCount: null,
    revenueStability: 'unknown',
    teamSize: 'solo',
    trackingMethod: 'paper_notebook',
  },
  q3CogsPricing: {
    monthlyCogsSar: null,
    estimatedCogsPercent: null,
    includesPackagingAndShippingInCost: 'unknown',
    pricingMethod: 'cost_plus_margin',
    costInclusionScope: 'goods_and_packaging_only',
    unitExample: {
      productNameAr: '',
      productCostSar: null,
      packagingCostSar: null,
      deliveryCostSar: null,
      sellingPriceSar: null,
    },
  },
  q4OperatingExpenses: {
    monthlyFixedOpexSar: null,
    monthlyMarketingSpendSar: null,
    tracksMarketingRoi: 'partial',
    cashflowClarity: 'rough_estimate',
  },
  q5OperationsManagement: {
    operationsSystem: 'ecommerce_platform',
    accountingLevel: 'structured_sheets',
    paymentAndShippingAutomation: 'semi_automated',
    growthBarrier: 'no_time_manual_replies',
    secondaryGrowthBarriers: [],
  },
  q6BudgetCapacity: {
    available90DayBudgetSar: null,
    cashRunwayMonths: null,
    primaryGoal: 'increase_net_profit',
    monthlyToolsBudgetTier: 'under_30_usd',
    monthlyToolsBudgetUsd: 30,
  },
};

const SECTORS: Array<{ value: BusinessSector; label: string }> = [
  { value: 'fashion_apparel', label: 'الأزياء والملابس والعبايات' },
  { value: 'beauty_care', label: 'العناية والتجميل والعطور' },
  { value: 'electronics', label: 'الإلكترونيات والإكسسوارات' },
  { value: 'food_beverage', label: 'الأغذية والمشروبات' },
  { value: 'home_lifestyle', label: 'المنزل والهدايا' },
  { value: 'digital_products', label: 'منتجات رقمية ودورات' },
  { value: 'services', label: 'خدمات واستشارات' },
  { value: 'other', label: 'نشاط تجاري آخر' },
];

const CHANNELS: Array<{ value: SalesChannel; label: string; desc: string }> = [
  { value: 'social_dm', label: 'إنستغرام / واتساب / تواصل مباشر', desc: 'استقبال الطلبات عبر الرسائل' },
  { value: 'standalone_store', label: 'متجر إلكتروني مستقل', desc: 'سلة، زد، شوبيفاي' },
  { value: 'marketplace', label: 'منصات الأسواق الوسيطة', desc: 'أمازون، نون، تطبيقات' },
  { value: 'omnichannel', label: 'متعدد القنوات', desc: 'متجر + تواصل أو فرع' },
];

const TEAM_SIZES: Array<{ value: TeamSizeOption; label: string; desc: string }> = [
  { value: 'solo', label: 'أدير المشروع بمفردي', desc: 'شخص واحد لكل المهام' },
  { value: 'two_to_three', label: 'فريق صغير (2 – 3 أشخاص)', desc: 'توزيع جزئي للرد والتجهيز' },
  { value: 'four_plus', label: 'فريق من 4 أشخاص فأكثر', desc: 'أقسام تشغيل وتسويق مستقلة' },
];

const TRACKING_METHODS: Array<{ value: TrackingMethod; label: string; desc: string }> = [
  { value: 'paper_notebook', label: 'دفتر ورقي', desc: 'تسجيل يدوي للفواتير والطلبات' },
  { value: 'mobile_notes', label: 'ملاحظات الجوال', desc: 'مفكرة الهاتف أو رسائل محفوظة' },
  { value: 'excel_sheets', label: 'جدول إكسل / Google Sheets', desc: 'تتبع رقمي منظم في جداول' },
  { value: 'accounting_system', label: 'برنامج محاسبي / منصة متجر', desc: 'ربط آلي للمبيعات والمخزون' },
];

const COST_INCLUSION_OPTIONS: Array<{ value: CostInclusionScope; label: string }> = [
  { value: 'goods_and_packaging_only', label: 'البضاعة والتغليف (أو التوصيل الأساسي) فقط' },
  { value: 'includes_delivery', label: 'البضاعة والتغليف والتوصيل بالكامل' },
  { value: 'includes_all_ads_and_waste', label: 'شامل الإعلانات والهالك ورسوم الدفع والضرائب' },
  { value: 'unknown', label: 'غير متأكد من جميع البنود الداخلة' },
];

const PRICING_METHODS: Array<{ value: PricingMethod; label: string; desc: string }> = [
  {
    value: 'value_and_margin',
    label: 'التكلفة الكاملة + هامش مستهدف',
    desc: 'يغطي كل التكاليف ويحقق ربحاً واضحاً',
  },
  {
    value: 'cost_plus_margin',
    label: 'تكلفة الشراء + نسبة أو مبلغ إضافي',
    desc: 'إضافة هامش فوق التكلفة المباشرة',
  },
  {
    value: 'competitor_matching',
    label: 'تقليد أسعار المنافسين',
    desc: 'سعر السوق دون حساب هامشك الفعلي',
  },
  {
    value: 'intuitive_guess',
    label: 'تقدير شخصي أو خصومات متكررة',
    desc: 'تحديد السعر حسب الإحساس والبيع السريع',
  },
  {
    value: 'unknown',
    label: 'لا توجد قاعدة تسعير موثقة',
    desc: 'يختلف التسعير من منتج لآخر دون معادلة',
  },
];

const CASHFLOW_OPTIONS: Array<{ value: CashflowClarity; label: string; desc: string }> = [
  {
    value: 'knows_exact_net_profit',
    label: 'نعم، أعرف صافي الربح الدقيق نهاية الشهر',
    desc: 'الإيرادات والمصاريف والسيولة مطابقة',
  },
  {
    value: 'rough_estimate',
    label: 'تقدير تقريبي فقط غير موثق',
    desc: 'أعرف المبيعات لكن الأرباح غير مفصولة بدقة',
  },
  {
    value: 'good_sales_disappearing_cash',
    label: 'المبيعات جيدة لكن السيولة تختفي آخر الشهر',
    desc: 'لا أعرف أين يذهب النقد أو كم الصافي الحقيقي',
  },
];

const GROWTH_BARRIERS: Array<{ value: GrowthBarrier; label: string; desc: string }> = [
  {
    value: 'no_time_manual_replies',
    label: 'ضيق الوقت والرد اليدوي على العملاء',
    desc: 'انشغال المؤسس بتنسيق الطلبات والمحادثات',
  },
  {
    value: 'lack_of_marketing_knowledge',
    label: 'نقص الخبرة التسويقية وجلب العملاء',
    desc: 'عدم وضوح خطة الحملات والمحتوى المربح',
  },
  {
    value: 'insufficient_working_capital',
    label: 'محدودية رأس المال العامل لتوفير مخزون جاهز',
    desc: 'صعوبة تمويل البضاعة قبل البيع',
  },
  {
    value: 'high_ad_costs',
    label: 'ارتفاع تكلفة الإعلانات مقارنة بهامش الربح',
    desc: 'تكلفة الاستحواذ تأكل جزءاً كبيراً من الهامش',
  },
];

const DIGITAL_BUDGET_TIERS: Array<{
  value: DigitalBudgetTier;
  label: string;
  suggestedUsd: number;
}> = [
  { value: 'free_only', label: '0 دولار (أدوات مجانية فقط حالياً)', suggestedUsd: 0 },
  { value: 'under_30_usd', label: 'حتى 30 دولار شهرياً (تقريباً 112 ر.س)', suggestedUsd: 30 },
  { value: 'between_30_100_usd', label: 'من 30 إلى 100 دولار شهرياً', suggestedUsd: 65 },
  { value: 'over_100_usd', label: 'أكثر من 100 دولار شهرياً', suggestedUsd: 120 },
];

const OPS_SYSTEMS: Array<{ value: OperationsSystem; label: string }> = [
  { value: 'manual_chat', label: 'يدوياً عبر المحادثات والدفاتر' },
  { value: 'spreadsheets', label: 'جداول إكسل / Google Sheets' },
  { value: 'ecommerce_platform', label: 'لوحة منصة متجر إلكتروني (سلة / زد)' },
  { value: 'integrated_erp', label: 'نظام متكامل يربط المخزون والمحاسبة' },
];

const ACCOUNTING_LEVELS: Array<{ value: AccountingLevel; label: string }> = [
  { value: 'none', label: 'لا يوجد تتبع محاسبي حالياً' },
  { value: 'basic_notes', label: 'ملاحظات وكشف الحساب البنكي فقط' },
  { value: 'structured_sheets', label: 'جداول منظمة للإيرادات والمصروفات' },
  { value: 'accounting_software', label: 'برنامج محاسبي متخصص وفواتير' },
];

const AUTOMATION_LEVELS: Array<{ value: AutomationLevel; label: string }> = [
  { value: 'manual', label: 'يدوي (تحويل وبوليصات يدوية)' },
  { value: 'semi_automated', label: 'شبه آلي (بوابة دفع + شحن يدوي)' },
  { value: 'automated', label: 'آلي بالكامل (دفع وشحن ومخزون)' },
];

const GOALS: Array<{ value: PrimaryGoal; label: string }> = [
  { value: 'increase_net_profit', label: 'رفع صافي الربح وتقليل نزيف السيولة' },
  { value: 'fix_pricing_and_costs', label: 'تصحيح أخطاء التسعير وكشف التكاليف الخفية' },
  { value: 'grow_sales', label: 'زيادة المبيعات بربحية سليمة دون هدر' },
  { value: 'automate_operations', label: 'تنظيم وأتمتة الطلبات وتقليل الرد اليدوي' },
];

function SelectionCheckBadge({
  active,
  mode,
}: {
  active: boolean;
  mode: 'checkbox' | 'radio';
}) {
  return (
    <span
      aria-hidden="true"
      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center border transition-colors ${
        mode === 'radio' ? 'rounded-full' : 'rounded'
      } ${
        active
          ? 'border-[#123B70] bg-[#123B70] text-white'
          : 'border-[#CBD5E1] bg-white'
      }`}
    >
      {active && <Check className={mode === 'radio' ? 'h-3 w-3' : 'h-3.5 w-3.5'} />}
    </span>
  );
}

function OptionalNumberField({
  id,
  label,
  helperText,
  unit,
  value,
  onChange,
  integerOnly = false,
  maxAllowed,
  unknownLabel = 'غير متوفر حالياً',
  onValidationError,
}: {
  id: string;
  label: string;
  helperText?: string;
  unit: string;
  value: number | null;
  onChange: (val: number | null) => void;
  integerOnly?: boolean;
  maxAllowed?: number;
  unknownLabel?: string;
  onValidationError?: (id: string, err: string | null) => void;
}) {
  const [isUnknownLocked, setIsUnknownLocked] = useState<boolean>(value === null);
  const [rawText, setRawText] = useState<string>(value === null ? '' : String(value));
  const [inlineError, setInlineError] = useState<string | null>(null);

  useEffect(() => {
    setIsUnknownLocked(value === null);
    setRawText(value === null ? '' : String(value));
    setInlineError(null);
    onValidationError?.(id, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (value !== null) {
      setIsUnknownLocked(false);
      const currentParsed = parseStrictNumericInput(rawText, {
        fieldLabelAr: label,
        allowNegative: false,
        integerOnly,
        maxAllowed,
      });
      if (!currentParsed.ok || currentParsed.value !== value) {
        setRawText(String(value));
        setInlineError(null);
        onValidationError?.(id, null);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div
      className={`rounded-xl border p-3 ${
        inlineError
          ? 'border-[#D64545]/60 bg-[#FDF1F1]'
          : 'border-[#D8E2F0] bg-[#F3F6FA]'
      }`}
    >
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs sm:text-sm font-semibold text-[#123B70]">
          {label}
        </label>
        <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#475569] select-none">
          <input
            type="checkbox"
            checked={isUnknownLocked}
            onChange={(e) => {
              const checked = e.target.checked;
              setIsUnknownLocked(checked);
              if (checked) {
                setRawText('');
                setInlineError(null);
                onValidationError?.(id, null);
                onChange(null);
              }
            }}
            className="h-4 w-4 rounded border-[#CBD5E1] accent-[#123B70]"
          />
          <span>{unknownLabel}</span>
        </label>
      </div>
      {helperText && (
        <p className="mb-2 text-[11px] leading-relaxed text-[#475569]">{helperText}</p>
      )}

      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          disabled={isUnknownLocked}
          value={isUnknownLocked ? '' : rawText}
          onChange={(e) => {
            const raw = e.target.value;
            setRawText(raw);
            if (raw.trim() === '') {
              setInlineError(null);
              onValidationError?.(id, null);
              onChange(null);
              return;
            }
            const parsed = parseStrictNumericInput(raw, {
              fieldLabelAr: label,
              allowNegative: false,
              integerOnly,
              maxAllowed,
            });
            if (!parsed.ok) {
              const msg = parsed.errorMessageAr ?? 'قيمة رقمية غير صالحة.';
              setInlineError(msg);
              onValidationError?.(id, msg);
              return;
            }
            setInlineError(null);
            onValidationError?.(id, null);
            onChange(parsed.value);
          }}
          placeholder={isUnknownLocked ? 'غير متوفر' : 'أدخل الرقم...'}
          className={`w-full rounded-lg border bg-[#FFFFFF] px-3.5 py-2 pe-16 font-mono text-sm tabular-nums text-[#1E293B] placeholder:font-sans placeholder:text-xs placeholder:text-[#94A3B8] focus:outline-none disabled:cursor-not-allowed disabled:bg-[#F3F6FA] disabled:text-[#94A3B8] ${
            inlineError
              ? 'border-[#D64545] focus:border-[#D64545]'
              : 'border-[#CBD5E1] focus:border-[#2878D0]'
          }`}
        />
        <span className="pointer-events-none absolute left-3 text-xs font-medium text-[#475569]">
          {unit}
        </span>
      </div>

      {inlineError && (
        <p role="alert" className="mt-1.5 text-[11px] font-semibold text-[#D64545]">
          {inlineError}
        </p>
      )}
    </div>
  );
}

export function DiagnosticWizard({
  initialAnswers,
  initialStep = 0,
  onComplete,
  onSaveDraft,
  onCancel,
}: DiagnosticWizardProps) {
  const [stepIndex, setStepIndex] = useState(
    Math.min(Math.max(initialStep, 0), NISAB_DIAGNOSTIC_QUESTIONS.length - 1)
  );
  const [answers, setAnswers] = useState<NisabDiagnosticAnswers>(() => {
    const mergedQ1 = {
      ...DEFAULT_DIAGNOSTIC_ANSWERS.q1BusinessProfile,
      ...(initialAnswers?.q1BusinessProfile ?? {}),
    };
    const resolvedChannels: SalesChannel[] =
      mergedQ1.salesChannels && mergedQ1.salesChannels.length > 0
        ? mergedQ1.salesChannels
        : [mergedQ1.primaryChannel];
    const resolvedAov =
      mergedQ1.averageOrderValueSar ?? mergedQ1.averageSellingPriceSar ?? null;
    return {
      ...DEFAULT_DIAGNOSTIC_ANSWERS,
      ...(initialAnswers ?? {}),
      q1BusinessProfile: {
        ...mergedQ1,
        salesChannels: resolvedChannels,
        averageOrderValueSar: resolvedAov,
        averageSellingPriceSar: resolvedAov,
      },
      q2SalesRevenue: {
        ...DEFAULT_DIAGNOSTIC_ANSWERS.q2SalesRevenue,
        ...(initialAnswers?.q2SalesRevenue ?? {}),
      },
      q3CogsPricing: {
        ...DEFAULT_DIAGNOSTIC_ANSWERS.q3CogsPricing,
        ...(initialAnswers?.q3CogsPricing ?? {}),
        unitExample: {
          ...DEFAULT_DIAGNOSTIC_ANSWERS.q3CogsPricing.unitExample!,
          ...(initialAnswers?.q3CogsPricing.unitExample ?? {}),
        },
      },
      q4OperatingExpenses: {
        ...DEFAULT_DIAGNOSTIC_ANSWERS.q4OperatingExpenses,
        ...(initialAnswers?.q4OperatingExpenses ?? {}),
      },
      q5OperationsManagement: {
        ...DEFAULT_DIAGNOSTIC_ANSWERS.q5OperationsManagement,
        ...(initialAnswers?.q5OperationsManagement ?? {}),
      },
      q6BudgetCapacity: {
        ...DEFAULT_DIAGNOSTIC_ANSWERS.q6BudgetCapacity,
        ...(initialAnswers?.q6BudgetCapacity ?? {}),
      },
    };
  });
  const [cogsInputMode, setCogsInputMode] = useState<'sar' | 'percent'>(
    initialAnswers?.q3CogsPricing.monthlyCogsSar === null &&
      initialAnswers?.q3CogsPricing.estimatedCogsPercent !== null
      ? 'percent'
      : 'sar'
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | null>>({});
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  // Real AI step-by-step diagnostic state
  const [aiResultsByStep, setAiResultsByStep] = useState<
    Record<number, WizardStepAiAnalysisResult>
  >({});
  const [activeAiDisplayStep, setActiveAiDisplayStep] = useState<number>(stepIndex);
  const [aiLoadingStep, setAiLoadingStep] = useState<number | null>(null);
  const [aiCooldownSeconds, setAiCooldownSeconds] = useState<number>(0);

  // Strict verification & original-vs-corrected snapshot tracking
  const originalSnapshotRef = useRef<NisabDiagnosticAnswers | null>(null);
  const [resolvedClarifications, setResolvedClarifications] = useState<
    ResolvedClarificationRecord[]
  >([]);
  const [editingClarId, setEditingClarId] = useState<string | null>(null);
  const [clarCorrectionValues, setClarCorrectionValues] = useState<Record<string, string>>({});
  const [clarError, setClarError] = useState<string | null>(null);

  useEffect(() => {
    if (aiCooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setAiCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [aiCooldownSeconds]);

  const handleFieldError = useCallback((id: string, err: string | null) => {
    setFieldErrors((prev) => {
      if (prev[id] === err) return prev;
      return { ...prev, [id]: err };
    });
  }, []);

  const activeCurrencyCode: SupportedCurrencyCode =
    validateCurrencyCode(answers.currencyCode ?? answers.q1BusinessProfile.currencyCode)
      .normalizedCode ?? 'SAR';
  const currencySymbol = SUPPORTED_CURRENCIES[activeCurrencyCode]?.symbolAr ?? 'ر.س';

  const currentQuestion = NISAB_DIAGNOSTIC_QUESTIONS[stepIndex];
  const progressPercent = Math.round(((stepIndex + 1) / NISAB_DIAGNOSTIC_QUESTIONS.length) * 100);

  const selectedSectors: BusinessSector[] =
    answers.q1BusinessProfile.sectors && answers.q1BusinessProfile.sectors.length > 0
      ? answers.q1BusinessProfile.sectors
      : [answers.q1BusinessProfile.sector];

  const selectedSalesChannels: SalesChannel[] =
    answers.q1BusinessProfile.salesChannels && answers.q1BusinessProfile.salesChannels.length > 0
      ? answers.q1BusinessProfile.salesChannels
      : [answers.q1BusinessProfile.primaryChannel];

  const selectedTrackingMethods: TrackingMethod[] =
    answers.q2SalesRevenue.trackingMethods && answers.q2SalesRevenue.trackingMethods.length > 0
      ? answers.q2SalesRevenue.trackingMethods
      : [answers.q2SalesRevenue.trackingMethod ?? 'paper_notebook'];

  const selectedRevenueStabilities: Array<
    NisabDiagnosticAnswers['q2SalesRevenue']['revenueStability']
  > =
    answers.q2SalesRevenue.revenueStabilities &&
    answers.q2SalesRevenue.revenueStabilities.length > 0
      ? answers.q2SalesRevenue.revenueStabilities
      : [answers.q2SalesRevenue.revenueStability];

  const selectedCostInclusionScopes: CostInclusionScope[] =
    answers.q3CogsPricing.costInclusionScopes &&
    answers.q3CogsPricing.costInclusionScopes.length > 0
      ? answers.q3CogsPricing.costInclusionScopes
      : [answers.q3CogsPricing.costInclusionScope ?? 'goods_and_packaging_only'];

  const selectedPricingMethods: PricingMethod[] =
    answers.q3CogsPricing.pricingMethods && answers.q3CogsPricing.pricingMethods.length > 0
      ? answers.q3CogsPricing.pricingMethods
      : [answers.q3CogsPricing.pricingMethod];

  const selectedCashflowClarities: CashflowClarity[] =
    answers.q4OperatingExpenses.cashflowClarities &&
    answers.q4OperatingExpenses.cashflowClarities.length > 0
      ? answers.q4OperatingExpenses.cashflowClarities
      : [answers.q4OperatingExpenses.cashflowClarity ?? 'rough_estimate'];

  const selectedGrowthBarriers: GrowthBarrier[] = useMemo(() => {
    const primary = answers.q5OperationsManagement.growthBarrier ?? 'no_time_manual_replies';
    const extra = answers.q5OperationsManagement.secondaryGrowthBarriers ?? [];
    return Array.from(new Set([primary, ...extra]));
  }, [
    answers.q5OperationsManagement.growthBarrier,
    answers.q5OperationsManagement.secondaryGrowthBarriers,
  ]);

  const selectedOperationsSystems: OperationsSystem[] =
    answers.q5OperationsManagement.operationsSystems &&
    answers.q5OperationsManagement.operationsSystems.length > 0
      ? answers.q5OperationsManagement.operationsSystems
      : [answers.q5OperationsManagement.operationsSystem];

  const selectedAccountingLevels: AccountingLevel[] =
    answers.q5OperationsManagement.accountingLevels &&
    answers.q5OperationsManagement.accountingLevels.length > 0
      ? answers.q5OperationsManagement.accountingLevels
      : [answers.q5OperationsManagement.accountingLevel];

  const selectedPrimaryGoals: PrimaryGoal[] =
    answers.q6BudgetCapacity.primaryGoals && answers.q6BudgetCapacity.primaryGoals.length > 0
      ? answers.q6BudgetCapacity.primaryGoals
      : [answers.q6BudgetCapacity.primaryGoal];

  const liveIntegrity = useMemo(
    () =>
      evaluateDiagnosticIntegrity(answers, {
        source: 'user_form',
        resolvedClarifications,
      }),
    [answers, resolvedClarifications]
  );

  // Capture original unverified snapshot before any in-wizard correction overwrites unusual values
  useEffect(() => {
    if (liveIntegrity.pendingClarifications.length > 0 && !originalSnapshotRef.current) {
      originalSnapshotRef.current = structuredClone(answers);
    }
  }, [liveIntegrity.pendingClarifications.length, answers]);

  // Auto-save progress cleanly when answers or step changes after initial mount
  const onSaveDraftRef = useRef(onSaveDraft);
  const hasDraftMountedRef = useRef(false);
  useEffect(() => {
    onSaveDraftRef.current = onSaveDraft;
  }, [onSaveDraft]);

  useEffect(() => {
    if (!hasDraftMountedRef.current) {
      hasDraftMountedRef.current = true;
      return;
    }
    onSaveDraftRef.current?.(stepIndex, answers);
  }, [stepIndex, answers]);

  const getStepNote = (idx: number): string => {
    switch (idx) {
      case 0:
        return answers.q1BusinessProfile.notes ?? '';
      case 1:
        return answers.q2SalesRevenue.notes ?? '';
      case 2:
        return answers.q3CogsPricing.notes ?? '';
      case 3:
        return answers.q4OperatingExpenses.notes ?? '';
      case 4:
        return answers.q5OperationsManagement.notes ?? '';
      default:
        return answers.q6BudgetCapacity.notes ?? '';
    }
  };

  const setStepNote = (idx: number, note: string) => {
    setAnswers((prev) => {
      switch (idx) {
        case 0:
          return { ...prev, q1BusinessProfile: { ...prev.q1BusinessProfile, notes: note } };
        case 1:
          return { ...prev, q2SalesRevenue: { ...prev.q2SalesRevenue, notes: note } };
        case 2:
          return { ...prev, q3CogsPricing: { ...prev.q3CogsPricing, notes: note } };
        case 3:
          return { ...prev, q4OperatingExpenses: { ...prev.q4OperatingExpenses, notes: note } };
        case 4:
          return {
            ...prev,
            q5OperationsManagement: { ...prev.q5OperationsManagement, notes: note },
          };
        default:
          return { ...prev, q6BudgetCapacity: { ...prev.q6BudgetCapacity, notes: note } };
      }
    });
  };

  const runAiStepAnalysis = async (
    targetStep: number,
    snapshotAnswers: NisabDiagnosticAnswers
  ) => {
    if (aiLoadingStep !== null) return;
    setAiLoadingStep(targetStep);
    setActiveAiDisplayStep(targetStep);
    try {
      const note = (() => {
        switch (targetStep) {
          case 0:
            return snapshotAnswers.q1BusinessProfile.notes;
          case 1:
            return snapshotAnswers.q2SalesRevenue.notes;
          case 2:
            return snapshotAnswers.q3CogsPricing.notes;
          case 3:
            return snapshotAnswers.q4OperatingExpenses.notes;
          case 4:
            return snapshotAnswers.q5OperationsManagement.notes;
          default:
            return snapshotAnswers.q6BudgetCapacity.notes;
        }
      })();
      const res = await analyzeWizardStepOnServer({
        stepIndex: targetStep,
        answers: snapshotAnswers,
        ...(note && note.trim() ? { stepNoteAr: note.trim() } : {}),
        resolvedClarifications,
      });
      setAiResultsByStep((prev) => ({ ...prev, [targetStep]: res.aiAnalysis }));
      if (
        res.aiAnalysis.status === 'quota_exceeded' &&
        res.aiAnalysis.retryAfterSeconds &&
        res.aiAnalysis.retryAfterSeconds > 0
      ) {
        setAiCooldownSeconds(res.aiAnalysis.retryAfterSeconds);
      }
    } catch (err: unknown) {
      const apiErr = err instanceof ApiClientError ? err : null;
      const isQuota = apiErr?.status === 429;
      if (apiErr?.retryAfterSeconds && apiErr.retryAfterSeconds > 0) {
        setAiCooldownSeconds(apiErr.retryAfterSeconds);
      }
      setAiResultsByStep((prev) => ({
        ...prev,
        [targetStep]: {
          status: isQuota ? 'quota_exceeded' : 'error',
          stepIndex: targetStep,
          questionId: NISAB_DIAGNOSTIC_QUESTIONS[targetStep].id,
          analyzedAt: new Date().toISOString(),
          errorCode: apiErr?.errorCode,
          errorMessageAr:
            err instanceof Error
              ? err.message
              : 'تعذر تحليل هذه الخطوة مؤقتاً. تم حفظ إجاباتك بأمان ويمكنك إعادة المحاولة.',
          retryable: apiErr?.retryable ?? true,
          retryAfterSeconds: apiErr?.retryAfterSeconds,
        },
      }));
    } finally {
      setAiLoadingStep((prev) => (prev === targetStep ? null : prev));
    }
  };

  const applyExtractedStepSignals = (signals: ConversationalExtractedSignals) => {
    setAnswers((prev) => ({
      ...prev,
      q1BusinessProfile: {
        ...prev.q1BusinessProfile,
        ...(signals.storeName && !prev.q1BusinessProfile.storeName?.trim()
          ? { storeName: signals.storeName }
          : {}),
        ...(typeof signals.averageOrderValueSar === 'number' &&
        prev.q1BusinessProfile.averageOrderValueSar === null
          ? {
              averageOrderValueSar: signals.averageOrderValueSar,
              averageSellingPriceSar: signals.averageOrderValueSar,
            }
          : {}),
      },
      q2SalesRevenue: {
        ...prev.q2SalesRevenue,
        ...(typeof signals.monthlyRevenueSar === 'number' &&
        prev.q2SalesRevenue.monthlyRevenueSar === null
          ? { monthlyRevenueSar: signals.monthlyRevenueSar }
          : {}),
        ...(typeof signals.monthlyOrdersCount === 'number' &&
        prev.q2SalesRevenue.monthlyOrdersCount === null
          ? { monthlyOrdersCount: signals.monthlyOrdersCount }
          : {}),
      },
      q3CogsPricing: {
        ...prev.q3CogsPricing,
        ...(typeof signals.monthlyCogsSar === 'number' &&
        prev.q3CogsPricing.monthlyCogsSar === null
          ? { monthlyCogsSar: signals.monthlyCogsSar }
          : {}),
        ...(typeof signals.estimatedCogsPercent === 'number' &&
        prev.q3CogsPricing.estimatedCogsPercent === null
          ? { estimatedCogsPercent: signals.estimatedCogsPercent }
          : {}),
      },
      q4OperatingExpenses: {
        ...prev.q4OperatingExpenses,
        ...(typeof signals.monthlyFixedOpexSar === 'number' &&
        prev.q4OperatingExpenses.monthlyFixedOpexSar === null
          ? { monthlyFixedOpexSar: signals.monthlyFixedOpexSar }
          : {}),
        ...(typeof signals.monthlyMarketingSpendSar === 'number' &&
        prev.q4OperatingExpenses.monthlyMarketingSpendSar === null
          ? { monthlyMarketingSpendSar: signals.monthlyMarketingSpendSar }
          : {}),
      },
      q6BudgetCapacity: {
        ...prev.q6BudgetCapacity,
        ...(typeof signals.available90DayBudgetSar === 'number' &&
        prev.q6BudgetCapacity.available90DayBudgetSar === null
          ? { available90DayBudgetSar: signals.available90DayBudgetSar }
          : {}),
        ...(typeof signals.cashRunwayMonths === 'number' &&
        prev.q6BudgetCapacity.cashRunwayMonths === null
          ? { cashRunwayMonths: signals.cashRunwayMonths }
          : {}),
      },
    }));
    setAppliedBanner('تم تطبيق الأرقام المستخرجة في الحقول المناسبة.');
  };

  const handleConfirmClarificationInWizard = (clar: ClarificationRequestItem) => {
    setClarError(null);
    if (!originalSnapshotRef.current) {
      originalSnapshotRef.current = structuredClone(answers);
    }
    const outcome = applyClarificationResolution({
      originalAnswers: originalSnapshotRef.current,
      currentConfirmedAnswers: answers,
      existingResolutions: resolvedClarifications,
      pendingClarifications: liveIntegrity.pendingClarifications,
      resolution: {
        clarificationId: clar.id,
        action: 'confirm_as_is',
      },
    });
    if (!outcome.ok) {
      setClarError(outcome.error ?? 'تعذر تأكيد القيمة.');
      return;
    }
    setResolvedClarifications(outcome.allResolutions);
    setEditingClarId(null);
  };

  const handleCorrectClarificationInWizard = (clar: ClarificationRequestItem) => {
    setClarError(null);
    if (!originalSnapshotRef.current) {
      originalSnapshotRef.current = structuredClone(answers);
    }
    const corrections: Record<string, unknown> = {};
    for (const fKey of clar.fieldKeys) {
      const rawStr = clarCorrectionValues[fKey];
      if (rawStr !== undefined && rawStr.trim() !== '') {
        if (
          fKey === 'q2SalesRevenue.teamSize' ||
          fKey === 'q5OperationsManagement.operationsSystem' ||
          fKey === 'q5OperationsManagement.accountingLevel' ||
          fKey === 'currencyCode'
        ) {
          corrections[fKey] = rawStr.trim();
        } else {
          const parsed = parseStrictNumericInput(rawStr, {
            fieldLabelAr: fKey,
            allowNegative: false,
            allowZero: true,
          });
          if (!parsed.ok || parsed.value === null) {
            setClarError(parsed.errorMessageAr ?? 'يرجى إدخال قيمة رقمية موجبة صالحة للتصحيح.');
            return;
          }
          corrections[fKey] = parsed.value;
        }
      }
    }
    if (Object.keys(corrections).length === 0) {
      setClarError('أدخل قيمة مصححة واحدة على الأقل قبل الاعتماد.');
      return;
    }

    const outcome = applyClarificationResolution({
      originalAnswers: originalSnapshotRef.current,
      currentConfirmedAnswers: answers,
      existingResolutions: resolvedClarifications,
      pendingClarifications: liveIntegrity.pendingClarifications,
      resolution: {
        clarificationId: clar.id,
        action: 'correct',
        corrections,
      },
    });
    if (!outcome.ok) {
      setClarError(outcome.error ?? 'تعذر تطبيق التصحيح.');
      return;
    }
    setAnswers(outcome.updatedAnswers);
    setResolvedClarifications(outcome.allResolutions);
    setEditingClarId(null);
    setClarCorrectionValues({});
  };

  const validateCurrentStep = (): boolean => {
    setValidationError(null);
    const activeFieldErrors = Object.values(fieldErrors).filter((e): e is string => Boolean(e));
    if (activeFieldErrors.length > 0) {
      setValidationError(activeFieldErrors[0]);
      return false;
    }
    if (stepIndex === 0 && selectedSalesChannels.length === 0) {
      setValidationError('يرجى اختيار قناة بيع واحدة على الأقل.');
      return false;
    }
    if (
      stepIndex === 2 &&
      cogsInputMode === 'percent' &&
      answers.q3CogsPricing.estimatedCogsPercent !== null &&
      answers.q3CogsPricing.estimatedCogsPercent > 100
    ) {
      setValidationError('نسبة تكلفة المنتج يجب أن تكون بين 0% و 100%.');
      return false;
    }
    return true;
  };

  function computeMultiToggle<T>(
    current: T[],
    item: T,
    minOneErrorAr: string
  ): T[] | null {
    setValidationError(null);
    const exists = current.includes(item);
    if (exists && current.length === 1) {
      setValidationError(minOneErrorAr);
      return null;
    }
    return exists ? current.filter((c) => c !== item) : [...current, item];
  }

  const toggleSector = (sector: BusinessSector) => {
    const next = computeMultiToggle(
      selectedSectors,
      sector,
      'يجب الإبقاء على مجال نشاط واحد على الأقل.'
    );
    if (!next) return;
    setAnswers((prev) => ({
      ...prev,
      q1BusinessProfile: {
        ...prev.q1BusinessProfile,
        sectors: next,
        sector: next[0],
      },
    }));
  };

  const toggleSalesChannel = (channel: SalesChannel) => {
    const nextChannels = computeMultiToggle(
      selectedSalesChannels,
      channel,
      'يجب الإبقاء على قناة بيع واحدة على الأقل.'
    );
    if (!nextChannels) return;
    const nextPrimary: SalesChannel =
      nextChannels.length > 1 ? 'omnichannel' : nextChannels[0];
    setAnswers((prev) => ({
      ...prev,
      q1BusinessProfile: {
        ...prev.q1BusinessProfile,
        salesChannels: nextChannels,
        primaryChannel: nextPrimary,
      },
    }));
  };

  const toggleTrackingMethod = (method: TrackingMethod) => {
    const next = computeMultiToggle(
      selectedTrackingMethods,
      method,
      'يجب الإبقاء على طريقة تتبع واحدة على الأقل.'
    );
    if (!next) return;
    setAnswers((prev) => ({
      ...prev,
      q2SalesRevenue: {
        ...prev.q2SalesRevenue,
        trackingMethods: next,
        trackingMethod: next[0],
      },
    }));
  };

  const toggleRevenueStability = (
    stability: NisabDiagnosticAnswers['q2SalesRevenue']['revenueStability']
  ) => {
    const next = computeMultiToggle(
      selectedRevenueStabilities,
      stability,
      'يجب الإبقاء على خيار واحد على الأقل لاستقرار المبيعات.'
    );
    if (!next) return;
    setAnswers((prev) => ({
      ...prev,
      q2SalesRevenue: {
        ...prev.q2SalesRevenue,
        revenueStabilities: next,
        revenueStability: next[0],
      },
    }));
  };

  const toggleCostInclusionScope = (scope: CostInclusionScope) => {
    const next = computeMultiToggle(
      selectedCostInclusionScopes,
      scope,
      'يجب الإبقاء على خيار واحد على الأقل لبنود التسعير.'
    );
    if (!next) return;
    const includesAllOrDelivery = next.some(
      (s) => s === 'includes_all_ads_and_waste' || s === 'includes_delivery'
    );
    const hasGoodsPkg = next.includes('goods_and_packaging_only');
    setAnswers((prev) => ({
      ...prev,
      q3CogsPricing: {
        ...prev.q3CogsPricing,
        costInclusionScopes: next,
        costInclusionScope: next[0],
        includesPackagingAndShippingInCost: includesAllOrDelivery
          ? 'yes'
          : hasGoodsPkg
            ? 'partial'
            : 'unknown',
      },
    }));
  };

  const togglePricingMethod = (method: PricingMethod) => {
    const next = computeMultiToggle(
      selectedPricingMethods,
      method,
      'يجب الإبقاء على أسلوب تسعير واحد على الأقل.'
    );
    if (!next) return;
    setAnswers((prev) => ({
      ...prev,
      q3CogsPricing: {
        ...prev.q3CogsPricing,
        pricingMethods: next,
        pricingMethod: next[0],
      },
    }));
  };

  const toggleCashflowClarity = (clarity: CashflowClarity) => {
    const next = computeMultiToggle(
      selectedCashflowClarities,
      clarity,
      'يجب الإبقاء على خيار واحد على الأقل لوضوح السيولة.'
    );
    if (!next) return;
    setAnswers((prev) => ({
      ...prev,
      q4OperatingExpenses: {
        ...prev.q4OperatingExpenses,
        cashflowClarities: next,
        cashflowClarity: next[0],
      },
    }));
  };

  const toggleGrowthBarrier = (barrier: GrowthBarrier) => {
    const next = computeMultiToggle(
      selectedGrowthBarriers,
      barrier,
      'يجب الإبقاء على عائق نمو واحد على الأقل.'
    );
    if (!next) return;
    setAnswers((prev) => ({
      ...prev,
      q5OperationsManagement: {
        ...prev.q5OperationsManagement,
        growthBarrier: next[0],
        secondaryGrowthBarriers: next.slice(1),
      },
    }));
  };

  const toggleOperationsSystem = (sys: OperationsSystem) => {
    const next = computeMultiToggle(
      selectedOperationsSystems,
      sys,
      'يجب الإبقاء على نظام إدارة طلبات واحد على الأقل.'
    );
    if (!next) return;
    setAnswers((prev) => ({
      ...prev,
      q5OperationsManagement: {
        ...prev.q5OperationsManagement,
        operationsSystems: next,
        operationsSystem: next[0],
      },
    }));
  };

  const toggleAccountingLevel = (level: AccountingLevel) => {
    const next = computeMultiToggle(
      selectedAccountingLevels,
      level,
      'يجب الإبقاء على مستوى تتبع محاسبي واحد على الأقل.'
    );
    if (!next) return;
    setAnswers((prev) => ({
      ...prev,
      q5OperationsManagement: {
        ...prev.q5OperationsManagement,
        accountingLevels: next,
        accountingLevel: next[0],
      },
    }));
  };

  const togglePrimaryGoal = (goal: PrimaryGoal) => {
    const next = computeMultiToggle(
      selectedPrimaryGoals,
      goal,
      'يجب الإبقاء على هدف واحد على الأقل للمرحلة القادمة.'
    );
    if (!next) return;
    setAnswers((prev) => ({
      ...prev,
      q6BudgetCapacity: {
        ...prev.q6BudgetCapacity,
        primaryGoals: next,
        primaryGoal: next[0],
      },
    }));
  };

  const updateUnitExample = (
    patch: Partial<NonNullable<NisabDiagnosticAnswers['q3CogsPricing']['unitExample']>>
  ) => {
    const current = answers.q3CogsPricing.unitExample ?? {
      productNameAr: '',
      productCostSar: null,
      packagingCostSar: null,
      deliveryCostSar: null,
      sellingPriceSar: null,
    };
    const nextUnit = { ...current, ...patch };
    // Never overwrite Q1 Average Order Value (AOV) when editing Q3 individual product sellingPriceSar
    setAnswers((prev) => ({
      ...prev,
      q3CogsPricing: {
        ...prev.q3CogsPricing,
        unitExample: nextUnit,
      },
    }));
  };

  const handleNext = async () => {
    if (!validateCurrentStep()) return;

    if (stepIndex < NISAB_DIAGNOSTIC_QUESTIONS.length - 1) {
      const submittedStep = stepIndex;
      const nextStep = stepIndex + 1;
      onSaveDraft?.(submittedStep, answers);
      setStepIndex(nextStep);
      onSaveDraft?.(nextStep, answers);
      return;
    }

    const normalizedAnswers: NisabDiagnosticAnswers = {
      ...answers,
      q3CogsPricing: {
        ...answers.q3CogsPricing,
        monthlyCogsSar:
          cogsInputMode === 'sar' ? answers.q3CogsPricing.monthlyCogsSar : null,
        estimatedCogsPercent:
          cogsInputMode === 'percent' ? answers.q3CogsPricing.estimatedCogsPercent : null,
      },
    };

    setIsAnalyzing(true);
    try {
      await onComplete(normalizedAnswers, {
        originalAnswersSnapshot: originalSnapshotRef.current ?? normalizedAnswers,
        resolvedClarifications,
      });
    } catch (err: unknown) {
      setValidationError(
        err instanceof Error
          ? err.message
          : 'تعذر حفظ وتحليل بيانات التشخيص على الخادم. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handlePrevious = () => {
    setValidationError(null);
    if (stepIndex > 0) {
      const prevStep = stepIndex - 1;
      setStepIndex(prevStep);
      setActiveAiDisplayStep(prevStep);
      onSaveDraft?.(prevStep, answers);
    }
  };

  if (isAnalyzing) {
    return (
      <div
        dir="rtl"
        lang="ar"
        className="flex min-h-screen flex-col items-center justify-center bg-[#F3F6FA] px-4"
      >
        <div className="w-full max-w-md rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-8 text-center">
          <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-[#123B70] text-white">
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-[#123B70]">
            جاري التحليل...
          </h2>
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" lang="ar" className="flex min-h-screen flex-col bg-[#F3F6FA] text-[#1E293B]">
      {/* Header with Clean 6-Question Progress Indicator */}
      <header className="sticky top-0 z-30 border-b border-[#D8E2F0] bg-[#FFFFFF]">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <NisabLogo size="sm" />

            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold tabular-nums text-[#123B70]">
                السؤال {stepIndex + 1} من 6
              </span>
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-[#D8E2F0] px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-[#123B70] hover:bg-[#F3F6FA] transition-colors whitespace-nowrap"
              >
                إلغاء
              </button>
            </div>
          </div>

          {/* Small Progress Bar & Clickable Steps */}
          <div className="mt-2.5 flex items-center gap-2">
            <div
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`التقدم في الأسئلة التشخيصية: السؤال ${stepIndex + 1} من 6`}
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#D8E2F0]"
            >
              <div
                className="h-full rounded-full bg-[#2878D0] transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <nav aria-label="خطوات التشخيص الست" className="flex items-center gap-1">
              {NISAB_DIAGNOSTIC_QUESTIONS.map((q, idx) => {
                const isCurrent = idx === stepIndex;
                const isPast = idx < stepIndex;
                return (
                  <button
                    key={q.id}
                    type="button"
                    aria-current={isCurrent ? 'step' : undefined}
                    aria-label={`السؤال ${q.order}: ${q.titleAr}`}
                    title={q.titleAr}
                    onClick={() => {
                      if (validateCurrentStep()) {
                        setStepIndex(idx);
                        setActiveAiDisplayStep(idx);
                        onSaveDraft?.(idx, answers);
                      }
                    }}
                    className={`flex h-6 w-6 items-center justify-center rounded-md font-mono text-[11px] font-bold transition-colors ${
                      isCurrent
                        ? 'bg-[#123B70] text-white'
                        : isPast
                          ? 'bg-[#E8F2FF] text-[#123B70] hover:bg-[#D8E9FF]'
                          : 'bg-[#F3F6FA] text-[#64748B] hover:text-[#123B70]'
                    }`}
                  >
                    {q.order}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-4 py-5 sm:px-6">
        <section className="flex w-full flex-col rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-4 sm:p-6">
          {appliedBanner && (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-[#16865B]/25 bg-[#EBF7F2] px-3 py-2 text-xs text-[#16865B]">
              <span>{appliedBanner}</span>
              <button
                type="button"
                onClick={() => setAppliedBanner(null)}
                className="font-bold hover:underline"
              >
                إخفاء
              </button>
            </div>
          )}

          {/* Question Heading */}
          <div className="mb-4 border-b border-[#D8E2F0] pb-3.5">
            <p className="mb-1 text-xs font-semibold tabular-nums text-[#2878D0]">
              السؤال {currentQuestion.order} من 6 · {currentQuestion.titleAr}
            </p>
            <h1 className="text-base font-bold leading-snug text-[#123B70] sm:text-lg">
              {currentQuestion.questionAr}
            </h1>
          </div>

          {/* Step 1: Store Identity, Multi-Select Sectors & Channels & AOV */}
          {stepIndex === 0 && (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="store-name"
                  className="mb-1 block text-xs font-semibold text-[#123B70]"
                >
                  اسم المتجر أو البراند (اختياري)
                </label>
                <input
                  id="store-name"
                  type="text"
                  value={answers.q1BusinessProfile.storeName ?? ''}
                  onChange={(e) =>
                    setAnswers({
                      ...answers,
                      q1BusinessProfile: {
                        ...answers.q1BusinessProfile,
                        storeName: e.target.value,
                      },
                    })
                  }
                  placeholder="اسم المتجر"
                  className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]"
                />
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    مجال النشاط التجاري
                  </span>
                  <span className="text-[11px] font-medium text-[#2878D0]">
                    {selectedSectors.length}{' '}
                    {selectedSectors.length > 1 ? 'مجالات محددة' : 'مجال محدد'}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="مجال النشاط التجاري"
                  className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
                >
                  {SECTORS.map((s) => {
                    const active = selectedSectors.includes(s.value);
                    return (
                      <button
                        key={s.value}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() => toggleSector(s.value)}
                        className={`flex min-h-[46px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70]'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] text-[#475569] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <span>{s.label}</span>
                        <SelectionCheckBadge active={active} mode="checkbox" />
                      </button>
                    );
                  })}
                </div>
                {selectedSectors.includes('other') && (
                  <input
                    type="text"
                    value={answers.q1BusinessProfile.businessModelNoteAr ?? ''}
                    onChange={(e) =>
                      setAnswers({
                        ...answers,
                        q1BusinessProfile: {
                          ...answers.q1BusinessProfile,
                          businessModelNoteAr: e.target.value,
                        },
                      })
                    }
                    placeholder="وضّح مجال متجرك..."
                    className="mt-2 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                  />
                )}
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    قنوات البيع الحالية
                  </span>
                  <span className="text-[11px] font-medium text-[#2878D0]">
                    {selectedSalesChannels.length}{' '}
                    {selectedSalesChannels.length > 1 ? 'قنوات محددة' : 'قناة محددة'}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="قنوات البيع الحالية"
                  className="grid gap-2.5 sm:grid-cols-2"
                >
                  {CHANNELS.map((ch) => {
                    const active = selectedSalesChannels.includes(ch.value);
                    return (
                      <button
                        key={ch.value}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() => toggleSalesChannel(ch.value)}
                        className={`flex min-h-[58px] items-start justify-between gap-2.5 rounded-xl border p-3 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF]'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <div>
                          <p className="text-xs sm:text-sm font-bold text-[#123B70]">{ch.label}</p>
                          <p className="mt-0.5 text-[11px] text-[#475569]">{ch.desc}</p>
                        </div>
                        <SelectionCheckBadge active={active} mode="checkbox" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <OptionalNumberField
                  key="avg-order-value"
                  id="avg-order-value"
                  label="متوسط قيمة الطلب — AOV (اختياري)"
                  helperText="متوسط إجمالي فاتورة الطلب (مستقل عن سعر بيع القطعة الواحدة)."
                  unit={currencySymbol}
                  unknownLabel="غير معروف حالياً"
                  value={
                    answers.q1BusinessProfile.averageOrderValueSar ??
                    answers.q1BusinessProfile.averageSellingPriceSar
                  }
                  onValidationError={handleFieldError}
                  onChange={(val) =>
                    setAnswers({
                      ...answers,
                      q1BusinessProfile: {
                        ...answers.q1BusinessProfile,
                        averageOrderValueSar: val,
                        averageSellingPriceSar: val,
                      },
                    })
                  }
                />

                <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-3">
                  <label
                    htmlFor="store-currency"
                    className="mb-1 block text-xs sm:text-sm font-semibold text-[#123B70]"
                  >
                    العملة المعتمدة
                  </label>
                  <div className="relative mt-2">
                    <select
                      id="store-currency"
                      value={activeCurrencyCode}
                      onChange={(e) => {
                        const code = e.target.value as SupportedCurrencyCode;
                        setAnswers({
                          ...answers,
                          currencyCode: code,
                          q1BusinessProfile: {
                            ...answers.q1BusinessProfile,
                            currencyCode: code,
                          },
                          q3CogsPricing: {
                            ...answers.q3CogsPricing,
                            unitExample: answers.q3CogsPricing.unitExample
                              ? {
                                  ...answers.q3CogsPricing.unitExample,
                                  currencyCode: code,
                                }
                              : undefined,
                          },
                        });
                      }}
                      className="min-h-[40px] w-full appearance-none rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] ps-3.5 pe-9 py-2 text-xs sm:text-sm text-[#1E293B] focus:border-[#2878D0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]"
                    >
                      {Object.values(SUPPORTED_CURRENCIES).map((cur) => (
                        <option key={cur.code} value={cur.code}>
                          {cur.labelAr} ({cur.code} · {cur.symbolAr})
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#475569]"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Team Size (Radio + Checkmark) & Multi-Select Tracking / Revenue */}
          {stepIndex === 1 && (
            <div className="space-y-4">
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-[#123B70]">
                  كم عدد الأشخاص الذين يديرون المشروع حالياً؟
                </span>
                <div role="radiogroup" aria-label="حجم الفريق" className="grid gap-2 sm:grid-cols-3">
                  {TEAM_SIZES.map((tm) => {
                    const active = answers.q2SalesRevenue.teamSize === tm.value;
                    return (
                      <button
                        key={tm.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          setAnswers({
                            ...answers,
                            q2SalesRevenue: {
                              ...answers.q2SalesRevenue,
                              teamSize: tm.value,
                              teamSizes: [tm.value],
                            },
                          })
                        }
                        className={`flex items-start justify-between gap-2 rounded-lg border p-2.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF]'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-bold text-[#123B70]">{tm.label}</p>
                          <p className="mt-0.5 text-[11px] text-[#475569]">{tm.desc}</p>
                        </div>
                        <SelectionCheckBadge active={active} mode="radio" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    كيف تتابع الطلبات والمخزون يومياً؟
                  </span>
                  <span className="text-[11px] font-medium text-[#2878D0]">
                    {selectedTrackingMethods.length}{' '}
                    {selectedTrackingMethods.length > 1 ? 'طرق محددة' : 'طريقة محددة'}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="طرق تتبع الطلبات والمخزون"
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {TRACKING_METHODS.map((tr) => {
                    const active = selectedTrackingMethods.includes(tr.value);
                    return (
                      <button
                        key={tr.value}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() => toggleTrackingMethod(tr.value)}
                        className={`flex items-start justify-between gap-2 rounded-lg border p-2.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF]'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-bold text-[#123B70]">{tr.label}</p>
                          <p className="mt-0.5 text-[11px] text-[#475569]">{tr.desc}</p>
                        </div>
                        <SelectionCheckBadge active={active} mode="checkbox" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 border-t border-[#D8E2F0] pt-3 sm:grid-cols-2">
                <OptionalNumberField
                  key="monthly-revenue"
                  id="monthly-revenue"
                  label="إجمالي المبيعات الشهرية"
                  unit={currencySymbol}
                  value={answers.q2SalesRevenue.monthlyRevenueSar}
                  onValidationError={handleFieldError}
                  onChange={(val) =>
                    setAnswers({
                      ...answers,
                      q2SalesRevenue: { ...answers.q2SalesRevenue, monthlyRevenueSar: val },
                    })
                  }
                />

                <OptionalNumberField
                  key="monthly-orders"
                  id="monthly-orders"
                  label="عدد الطلبات الشهرية المنفذة"
                  unit="طلب"
                  integerOnly
                  value={answers.q2SalesRevenue.monthlyOrdersCount}
                  onValidationError={handleFieldError}
                  onChange={(val) =>
                    setAnswers({
                      ...answers,
                      q2SalesRevenue: {
                        ...answers.q2SalesRevenue,
                        monthlyOrdersCount: val,
                      },
                    })
                  }
                />
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    استقرار المبيعات الشهرية
                  </span>
                  <span className="text-[11px] font-medium text-[#2878D0]">
                    {selectedRevenueStabilities.length}{' '}
                    {selectedRevenueStabilities.length > 1 ? 'خيارات محددة' : 'خيار محدد'}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="استقرار المبيعات الشهرية"
                  className="grid gap-2 sm:grid-cols-4"
                >
                  {[
                    { value: 'steady', label: 'مستقرة نسبياً' },
                    { value: 'seasonal', label: 'موسمية' },
                    { value: 'volatile', label: 'متقلبة' },
                    { value: 'unknown', label: 'غير محدد' },
                  ].map((opt) => {
                    const val = opt.value as NisabDiagnosticAnswers['q2SalesRevenue']['revenueStability'];
                    const active = selectedRevenueStabilities.includes(val);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() => toggleRevenueStability(val)}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70] font-semibold'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] text-[#475569] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <span>{opt.label}</span>
                        <SelectionCheckBadge active={active} mode="checkbox" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Unit Pricing & Cost Breakdown (BEFORE/AFTER Foundation) */}
          {stepIndex === 2 && (
            <div className="space-y-4">
              {/* Unit Pricing Input Box */}
              <div className="rounded-xl border border-[#2878D0]/30 bg-[#E8F2FF] p-3.5">
                <p className="text-xs font-bold text-[#123B70]">
                  بيانات منتج واحد (اختياري)
                </p>

                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="unit-product-name"
                      className="mb-1 block text-xs font-semibold text-[#123B70]"
                    >
                      اسم المنتج (اختياري)
                    </label>
                    <input
                      id="unit-product-name"
                      type="text"
                      value={answers.q3CogsPricing.unitExample?.productNameAr ?? ''}
                      onChange={(e) => updateUnitExample({ productNameAr: e.target.value })}
                      placeholder="اسم المنتج"
                      className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs sm:text-sm text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                    />
                  </div>

                  <OptionalNumberField
                    key="unit-product-cost"
                    id="unit-product-cost"
                    label="التكلفة المباشرة للمنتج"
                    unit={currencySymbol}
                    value={answers.q3CogsPricing.unitExample?.productCostSar ?? null}
                    onValidationError={handleFieldError}
                    onChange={(val) => updateUnitExample({ productCostSar: val })}
                  />

                  <OptionalNumberField
                    key="unit-packaging-cost"
                    id="unit-packaging-cost"
                    label="تكلفة التغليف"
                    unit={currencySymbol}
                    value={answers.q3CogsPricing.unitExample?.packagingCostSar ?? null}
                    onValidationError={handleFieldError}
                    onChange={(val) => updateUnitExample({ packagingCostSar: val })}
                  />

                  <OptionalNumberField
                    key="unit-delivery-cost"
                    id="unit-delivery-cost"
                    label="تكلفة التوصيل"
                    unit={currencySymbol}
                    value={answers.q3CogsPricing.unitExample?.deliveryCostSar ?? null}
                    onValidationError={handleFieldError}
                    onChange={(val) => updateUnitExample({ deliveryCostSar: val })}
                  />

                  <OptionalNumberField
                    key="unit-selling-price"
                    id="unit-selling-price"
                    label="سعر بيع القطعة الواحدة الحالي"
                    helperText="سعر القطعة منفردةً (مستقل عن متوسط قيمة الطلب AOV)."
                    unit={currencySymbol}
                    value={answers.q3CogsPricing.unitExample?.sellingPriceSar ?? null}
                    onValidationError={handleFieldError}
                    onChange={(val) => updateUnitExample({ sellingPriceSar: val })}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    ما هي البنود التي تدخل حالياً في تسعيرك؟
                  </span>
                  <span className="text-[11px] font-medium text-[#2878D0]">
                    {selectedCostInclusionScopes.length}{' '}
                    {selectedCostInclusionScopes.length > 1 ? 'بنود محددة' : 'بند محدد'}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="البنود الداخلة في التسعير"
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {COST_INCLUSION_OPTIONS.map((opt) => {
                    const active = selectedCostInclusionScopes.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() => toggleCostInclusionScope(opt.value)}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-start text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70]'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] text-[#475569] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <span>{opt.label}</span>
                        <SelectionCheckBadge active={active} mode="checkbox" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    كيف تحدد أسعار البيع لمنتجاتك؟
                  </span>
                  <span className="text-[11px] font-medium text-[#2878D0]">
                    {selectedPricingMethods.length}{' '}
                    {selectedPricingMethods.length > 1 ? 'أساليب محددة' : 'أسلوب محدد'}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="طرق تحديد أسعار البيع"
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {PRICING_METHODS.map((pm, idx) => {
                    const active = selectedPricingMethods.includes(pm.value);
                    return (
                      <button
                        key={pm.value}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() => togglePricingMethod(pm.value)}
                        className={`flex items-start justify-between gap-2 rounded-lg border p-2.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          idx === PRICING_METHODS.length - 1 ? 'sm:col-span-2' : ''
                        } ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF]'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-bold text-[#123B70]">{pm.label}</p>
                          <p className="text-[11px] text-[#475569]">{pm.desc}</p>
                        </div>
                        <SelectionCheckBadge active={active} mode="checkbox" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Monthly COGS optional input */}
              <div className="border-t border-[#D8E2F0] pt-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    تكلفة البضاعة الشهرية الإجمالية (اختياري)
                  </span>
                  <div className="inline-flex rounded-lg border border-[#D8E2F0] bg-[#F3F6FA] p-0.5">
                    <button
                      type="button"
                      onClick={() => setCogsInputMode('sar')}
                      className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                        cogsInputMode === 'sar'
                          ? 'bg-[#123B70] text-white'
                          : 'text-[#475569] hover:text-[#123B70]'
                      }`}
                    >
                      قيمة شهرية
                    </button>
                    <button
                      type="button"
                      onClick={() => setCogsInputMode('percent')}
                      className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                        cogsInputMode === 'percent'
                          ? 'bg-[#123B70] text-white'
                          : 'text-[#475569] hover:text-[#123B70]'
                      }`}
                    >
                      نسبة تقديرية %
                    </button>
                  </div>
                </div>

                {cogsInputMode === 'sar' ? (
                  <OptionalNumberField
                    key="monthly-cogs"
                    id="monthly-cogs"
                    label="إجمالي تكلفة المنتجات المباعة شهرياً"
                    unit={currencySymbol}
                    value={answers.q3CogsPricing.monthlyCogsSar}
                    onValidationError={handleFieldError}
                    onChange={(val) =>
                      setAnswers({
                        ...answers,
                        q3CogsPricing: { ...answers.q3CogsPricing, monthlyCogsSar: val },
                      })
                    }
                  />
                ) : (
                  <OptionalNumberField
                    key="cogs-percent"
                    id="cogs-percent"
                    label="نسبة التكلفة التقديرية من سعر البيع (0 إلى 100)"
                    unit="%"
                    maxAllowed={100}
                    value={answers.q3CogsPricing.estimatedCogsPercent}
                    onValidationError={handleFieldError}
                    onChange={(val) =>
                      setAnswers({
                        ...answers,
                        q3CogsPricing: { ...answers.q3CogsPricing, estimatedCogsPercent: val },
                      })
                    }
                  />
                )}
              </div>
            </div>
          )}

          {/* Step 4: Profit Visibility & Cashflow Clarity */}
          {stepIndex === 3 && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    ما مدى وضوح صافي الربح والسيولة في نهاية الشهر؟
                  </span>
                  <span className="text-[11px] font-medium text-[#2878D0]">
                    {selectedCashflowClarities.length}{' '}
                    {selectedCashflowClarities.length > 1 ? 'خيارات محددة' : 'خيار محدد'}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="وضوح صافي الربح والسيولة"
                  className="space-y-2"
                >
                  {CASHFLOW_OPTIONS.map((opt) => {
                    const active = selectedCashflowClarities.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() => toggleCashflowClarity(opt.value)}
                        className={`flex w-full items-start justify-between gap-2.5 rounded-lg border p-3 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF]'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <div>
                          <p className="text-xs sm:text-sm font-bold text-[#123B70]">{opt.label}</p>
                          <p className="mt-0.5 text-[11px] text-[#475569]">{opt.desc}</p>
                        </div>
                        <SelectionCheckBadge active={active} mode="checkbox" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 border-t border-[#D8E2F0] pt-3 sm:grid-cols-2">
                <OptionalNumberField
                  key="fixed-opex"
                  id="fixed-opex"
                  label="المصاريف الثابتة الشهرية"
                  unit={currencySymbol}
                  value={answers.q4OperatingExpenses.monthlyFixedOpexSar}
                  onValidationError={handleFieldError}
                  onChange={(val) =>
                    setAnswers({
                      ...answers,
                      q4OperatingExpenses: {
                        ...answers.q4OperatingExpenses,
                        monthlyFixedOpexSar: val,
                      },
                    })
                  }
                />

                <OptionalNumberField
                  key="ad-spend"
                  id="ad-spend"
                  label="ميزانية التسويق والإعلانات شهرياً"
                  unit={currencySymbol}
                  value={answers.q4OperatingExpenses.monthlyMarketingSpendSar}
                  onValidationError={handleFieldError}
                  onChange={(val) =>
                    setAnswers({
                      ...answers,
                      q4OperatingExpenses: {
                        ...answers.q4OperatingExpenses,
                        monthlyMarketingSpendSar: val,
                      },
                    })
                  }
                />
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-semibold text-[#123B70]">
                  هل تقيس عائد الإنفاق الإعلاني (ROAS) وتعرف ربحية كل حملة؟
                </span>
                <div
                  role="radiogroup"
                  aria-label="قياس عائد الإنفاق الإعلاني"
                  className="grid gap-2 sm:grid-cols-3"
                >
                  {[
                    { value: 'yes', label: 'نعم، أتابعه بدقة' },
                    { value: 'partial', label: 'جزئياً (المبيعات دون الصافي)' },
                    { value: 'no', label: 'لا أقيسه حالياً' },
                  ].map((opt) => {
                    const roiVal =
                      opt.value as NisabDiagnosticAnswers['q4OperatingExpenses']['tracksMarketingRoi'];
                    const active = answers.q4OperatingExpenses.tracksMarketingRoi === roiVal;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          setAnswers({
                            ...answers,
                            q4OperatingExpenses: {
                              ...answers.q4OperatingExpenses,
                              tracksMarketingRoi: roiVal,
                              tracksMarketingRoiOptions: [roiVal],
                            },
                          })
                        }
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-start text-xs sm:text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70] font-semibold'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] text-[#475569] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <span>{opt.label}</span>
                        <SelectionCheckBadge active={active} mode="radio" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Step 5: Growth Barriers & Operational Bottlenecks */}
          {stepIndex === 4 && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    ما العوائق التي تبطئ نمو متجرك اليوم؟
                  </span>
                  <span className="text-[11px] font-medium text-[#2878D0]">
                    {selectedGrowthBarriers.length}{' '}
                    {selectedGrowthBarriers.length > 1 ? 'عوائق محددة' : 'عائق محدد'}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="عوائق النمو والتشغيل"
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {GROWTH_BARRIERS.map((gb) => {
                    const active = selectedGrowthBarriers.includes(gb.value);
                    return (
                      <button
                        key={gb.value}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() => toggleGrowthBarrier(gb.value)}
                        className={`flex items-start justify-between gap-2.5 rounded-lg border p-2.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF]'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-bold text-[#123B70]">{gb.label}</p>
                          <p className="mt-0.5 text-[11px] text-[#475569]">{gb.desc}</p>
                        </div>
                        <SelectionCheckBadge active={active} mode="checkbox" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 border-t border-[#D8E2F0] pt-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#123B70]">
                      نظام إدارة الطلبات الحالي
                    </span>
                    <span className="text-[11px] font-medium text-[#2878D0]">
                      {selectedOperationsSystems.length}
                    </span>
                  </div>
                  <div role="group" aria-label="نظام إدارة الطلبات" className="space-y-1.5">
                    {OPS_SYSTEMS.map((sys) => {
                      const active = selectedOperationsSystems.includes(sys.value);
                      return (
                        <button
                          key={sys.value}
                          type="button"
                          role="checkbox"
                          aria-checked={active}
                          onClick={() => toggleOperationsSystem(sys.value)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                            active
                              ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70] font-semibold'
                              : 'border-[#D8E2F0] bg-[#FFFFFF] text-[#475569] hover:border-[#2878D0]/50'
                          }`}
                        >
                          <span>{sys.label}</span>
                          <SelectionCheckBadge active={active} mode="checkbox" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#123B70]">
                      مستوى التتبع المحاسبي
                    </span>
                    <span className="text-[11px] font-medium text-[#2878D0]">
                      {selectedAccountingLevels.length}
                    </span>
                  </div>
                  <div role="group" aria-label="مستوى التتبع المحاسبي" className="space-y-1.5">
                    {ACCOUNTING_LEVELS.map((acc) => {
                      const active = selectedAccountingLevels.includes(acc.value);
                      return (
                        <button
                          key={acc.value}
                          type="button"
                          role="checkbox"
                          aria-checked={active}
                          onClick={() => toggleAccountingLevel(acc.value)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                            active
                              ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70] font-semibold'
                              : 'border-[#D8E2F0] bg-[#FFFFFF] text-[#475569] hover:border-[#2878D0]/50'
                          }`}
                        >
                          <span>{acc.label}</span>
                          <SelectionCheckBadge active={active} mode="checkbox" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div>
                <span className="mb-1 block text-xs font-semibold text-[#123B70]">
                  مستوى أتمتة الدفع الإلكتروني والشحن
                </span>
                <div
                  role="radiogroup"
                  aria-label="مستوى أتمتة الدفع والشحن"
                  className="grid gap-2 sm:grid-cols-3"
                >
                  {AUTOMATION_LEVELS.map((auto) => {
                    const active =
                      answers.q5OperationsManagement.paymentAndShippingAutomation === auto.value;
                    return (
                      <button
                        key={auto.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          setAnswers({
                            ...answers,
                            q5OperationsManagement: {
                              ...answers.q5OperationsManagement,
                              paymentAndShippingAutomation: auto.value,
                              paymentAndShippingAutomations: [auto.value],
                            },
                          })
                        }
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70] font-semibold'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] text-[#475569] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <span>{auto.label}</span>
                        <SelectionCheckBadge active={active} mode="radio" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Step 6: Digital Budget Capacity (Radio) & Multi-Select Goals */}
          {stepIndex === 5 && (
            <div className="space-y-4">
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-[#123B70]">
                  ما هي الميزانية الشهرية الممكن تخصيصها للأدوات الرقمية والتطوير؟
                </span>
                <div
                  role="radiogroup"
                  aria-label="شريحة ميزانية الأدوات الرقمية"
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {DIGITAL_BUDGET_TIERS.map((tier) => {
                    const active = answers.q6BudgetCapacity.monthlyToolsBudgetTier === tier.value;
                    return (
                      <button
                        key={tier.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          setAnswers({
                            ...answers,
                            q6BudgetCapacity: {
                              ...answers.q6BudgetCapacity,
                              monthlyToolsBudgetTier: tier.value,
                              monthlyToolsBudgetTiers: [tier.value],
                              monthlyToolsBudgetUsd: tier.suggestedUsd,
                            },
                          })
                        }
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-start text-xs sm:text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70] font-semibold'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] text-[#475569] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <span>{tier.label}</span>
                        <SelectionCheckBadge active={active} mode="radio" />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <OptionalNumberField
                  key="tools-budget-usd"
                  id="tools-budget-usd"
                  label="سقف الأدوات الشهري الدقيق (دولار)"
                  unit="USD"
                  value={answers.q6BudgetCapacity.monthlyToolsBudgetUsd ?? null}
                  onValidationError={handleFieldError}
                  onChange={(val) =>
                    setAnswers({
                      ...answers,
                      q6BudgetCapacity: {
                        ...answers.q6BudgetCapacity,
                        monthlyToolsBudgetUsd: val,
                      },
                    })
                  }
                />

                <OptionalNumberField
                  key="budget-90d"
                  id="budget-90d"
                  label="ميزانية التحسين لـ 90 يوماً (اختياري)"
                  unit={currencySymbol}
                  value={answers.q6BudgetCapacity.available90DayBudgetSar}
                  onValidationError={handleFieldError}
                  onChange={(val) =>
                    setAnswers({
                      ...answers,
                      q6BudgetCapacity: {
                        ...answers.q6BudgetCapacity,
                        available90DayBudgetSar: val,
                      },
                    })
                  }
                />

                <OptionalNumberField
                  key="cash-runway"
                  id="cash-runway"
                  label="أشهر تغطية السيولة الحالية"
                  unit="شهر"
                  value={answers.q6BudgetCapacity.cashRunwayMonths}
                  onValidationError={handleFieldError}
                  onChange={(val) =>
                    setAnswers({
                      ...answers,
                      q6BudgetCapacity: { ...answers.q6BudgetCapacity, cashRunwayMonths: val },
                    })
                  }
                />
              </div>

              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#123B70]">
                    ما هي أهدافك للمرحلة القادمة؟
                  </span>
                  <span className="text-[11px] font-medium text-[#2878D0]">
                    {selectedPrimaryGoals.length}{' '}
                    {selectedPrimaryGoals.length > 1 ? 'أهداف محددة' : 'هدف محدد'}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="أهداف المرحلة القادمة"
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {GOALS.map((g) => {
                    const active = selectedPrimaryGoals.includes(g.value);
                    return (
                      <button
                        key={g.value}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() => togglePrimaryGoal(g.value)}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-start text-xs sm:text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0] ${
                          active
                            ? 'border-[#2878D0] bg-[#E8F2FF] text-[#123B70] font-semibold'
                            : 'border-[#D8E2F0] bg-[#FFFFFF] text-[#475569] hover:border-[#2878D0]/50'
                        }`}
                      >
                        <span>{g.label}</span>
                        <SelectionCheckBadge active={active} mode="checkbox" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Optional Natural-Language Arabic Clarification / Note for Current Step */}
          <div className="mt-5 rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-3.5">
            <label
              htmlFor={`step-note-${stepIndex}`}
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#123B70]"
            >
              <MessageSquareText className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
              <span>تفاصيل أو أرقام إضافية (اختياري)</span>
            </label>
            <textarea
              id={`step-note-${stepIndex}`}
              rows={2}
              maxLength={1000}
              value={getStepNote(stepIndex)}
              onChange={(e) => setStepNote(stepIndex, e.target.value)}
              placeholder="اكتب أي تفاصيل أو أرقام إضافية..."
              className="w-full resize-none rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs sm:text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]"
            />
          </div>

          {/* Real AI Diagnostic Step Analysis Panel */}
          {(() => {
            const displayedAi =
              aiResultsByStep[activeAiDisplayStep] ?? aiResultsByStep[stepIndex];
            const isLoadingCurrent = aiLoadingStep !== null;
            if (!isLoadingCurrent && !displayedAi) return null;

            return (
              <div
                aria-live="polite"
                className="mt-4 rounded-xl border border-[#2878D0]/30 bg-[#E8F2FF] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bot className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
                    <h2 className="text-xs sm:text-sm font-bold text-[#123B70]">
                      {isLoadingCurrent
                        ? `جاري تحليل السؤال ${aiLoadingStep! + 1} من 6...`
                        : `قراءة المستشار الذكي (السؤال ${(displayedAi?.stepIndex ?? stepIndex) + 1} من 6)`}
                    </h2>
                  </div>
                  {displayedAi?.status === 'ready' && (
                    <button
                      type="button"
                      disabled={isLoadingCurrent || aiCooldownSeconds > 0}
                      onClick={() => void runAiStepAnalysis(stepIndex, answers)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[#2878D0]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#123B70] hover:bg-[#D8E9FF] disabled:opacity-50"
                    >
                      <RefreshCw className="h-3 w-3 text-[#2878D0]" aria-hidden="true" />
                      <span>تحديث التحليل</span>
                    </button>
                  )}
                </div>

                {isLoadingCurrent && (
                  <div className="mt-2.5 flex items-center gap-2 text-xs text-[#475569]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#2878D0]" aria-hidden="true" />
                    <span>جاري التحليل...</span>
                  </div>
                )}

                {!isLoadingCurrent && displayedAi?.status === 'ready' && (
                  <div className="mt-2.5 space-y-2.5 text-xs">
                    <p className="leading-relaxed text-[#1E293B]">
                      {displayedAi.observationAr}
                    </p>

                    {displayedAi.clarificationNeededAr && (
                      <div className="rounded-lg border border-[#2878D0]/30 bg-white p-2.5 text-[#123B70]">
                        <p className="flex items-center gap-1.5 font-bold text-[#2878D0]">
                          <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>توضيح مطلوب قبل الاعتماد:</span>
                        </p>
                        <p className="mt-1 leading-relaxed text-[#1E293B]">
                          {displayedAi.clarificationNeededAr}
                        </p>
                      </div>
                    )}

                    {displayedAi.nextRelevantQuestionAr && (
                      <p className="rounded-lg bg-white/80 px-3 py-2 font-medium text-[#123B70]">
                        <span className="font-bold text-[#2878D0]">السؤال التالي: </span>
                        {displayedAi.nextRelevantQuestionAr}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {displayedAi.extractedSignals &&
                        Object.keys(displayedAi.extractedSignals).length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              applyExtractedStepSignals(displayedAi.extractedSignals!)
                            }
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2878D0] bg-white px-3 py-1.5 text-xs font-semibold text-[#123B70] hover:bg-[#D8E9FF]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#16865B]" aria-hidden="true" />
                            <span>تطبيق الأرقام المستخرجة</span>
                          </button>
                        )}
                      {displayedAi.stepIndex === stepIndex &&
                        stepIndex < NISAB_DIAGNOSTIC_QUESTIONS.length - 1 && (
                          <button
                            type="button"
                            onClick={() => void handleNext()}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#123B70] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0E2E59]"
                          >
                            <span>الانتقال إلى السؤال {stepIndex + 2}</span>
                            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                    </div>
                  </div>
                )}

                {!isLoadingCurrent &&
                  displayedAi &&
                  (displayedAi.status === 'error' || displayedAi.status === 'quota_exceeded') && (
                    <div className="mt-2.5 space-y-2.5">
                      <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D64545]/30 bg-[#FDF1F1] p-3 text-xs text-[#D64545]"
                      >
                        <span>{displayedAi.errorMessageAr}</span>
                        {displayedAi.retryable !== false && (
                          <button
                            type="button"
                            disabled={aiCooldownSeconds > 0}
                            onClick={() =>
                              void runAiStepAnalysis(displayedAi.stepIndex, answers)
                            }
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D64545]/35 bg-white px-3 py-1 font-semibold text-[#D64545] hover:bg-[#FDF1F1] disabled:opacity-50"
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {aiCooldownSeconds > 0
                                ? `إعادة المحاولة (${aiCooldownSeconds}ث)`
                                : 'إعادة المحاولة'}
                            </span>
                          </button>
                        )}
                      </div>

                      {(() => {
                        const wizardFallback = buildDeterministicWizardFallback({
                          stepIndex: displayedAi.stepIndex,
                          answers,
                          integrity: liveIntegrity,
                        });
                        return (
                          <div
                            data-testid="wizard-rule-fallback"
                            className="space-y-1.5 rounded-lg border border-[#123B70]/20 bg-white p-3 text-xs text-[#1E293B]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="rounded bg-[#E8F2FF] px-2 py-0.5 text-[11px] font-bold text-[#123B70]">
                                {wizardFallback.badgeAr}
                              </span>
                              <span className="font-bold text-[#123B70]">
                                {wizardFallback.observation.titleAr}
                              </span>
                            </div>
                            <p className="leading-relaxed text-[#1E293B]">
                              {wizardFallback.observation.observationAr}
                            </p>
                            {wizardFallback.observation.followUpHintAr && (
                              <p className="font-medium text-[#2878D0]">
                                {wizardFallback.observation.followUpHintAr}
                              </p>
                            )}
                            {wizardFallback.integrityHintAr && (
                              <p className="rounded bg-[#FDF1F1] px-2.5 py-1.5 font-medium text-[#D64545]">
                                {wizardFallback.integrityHintAr}
                              </p>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
              </div>
            );
          })()}

          {/* Live Strict Data Integrity Notice with Interactive Confirmation / Correction */}
          {liveIntegrity.pendingClarifications.length > 0 && (
            <div
              role="status"
              className="mt-3 rounded-xl border border-[#D64545]/35 bg-[#FDF1F1] p-3.5 text-xs text-[#123B70]"
            >
              <p className="font-bold text-[#D64545]">
                تنبيه نزاهة المدخلات ({liveIntegrity.pendingClarifications.length}):
              </p>

              <div className="mt-2.5 space-y-2.5">
                {liveIntegrity.pendingClarifications.slice(0, 3).map((clar) => {
                  const isEditingThis = editingClarId === clar.id;
                  return (
                    <div
                      key={clar.id}
                      className="rounded-lg border border-[#D64545]/25 bg-white p-3"
                    >
                      <p className="font-semibold text-[#123B70]">{clar.issueExplanationAr}</p>
                      <p className="mt-0.5 text-[11px] text-[#475569]">
                        {clar.clarificationQuestionAr}
                      </p>

                      {isEditingThis ? (
                        <div className="mt-2.5 space-y-2 border-t border-[#D8E2F0] pt-2.5">
                          <div className="grid gap-2 sm:grid-cols-2">
                            {clar.fieldKeys
                              .filter(
                                (fk) =>
                                  !fk.startsWith('q2SalesRevenue.teamSize') &&
                                  !fk.startsWith('q5OperationsManagement')
                              )
                              .map((fk) => (
                                <div key={fk}>
                                  <label className="mb-1 block text-[11px] font-semibold text-[#123B70]">
                                    القيمة المصححة ({fk.split('.').pop()})
                                  </label>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={clarCorrectionValues[fk] ?? ''}
                                    onChange={(e) =>
                                      setClarCorrectionValues((prev) => ({
                                        ...prev,
                                        [fk]: e.target.value,
                                      }))
                                    }
                                    placeholder="أدخل الرقم الصحيح..."
                                    className="min-h-[38px] w-full rounded-lg border border-[#CBD5E1] px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#2878D0] focus:outline-none"
                                  />
                                </div>
                              ))}
                          </div>
                          {clarError && (
                            <p role="alert" className="text-[11px] font-semibold text-[#D64545]">
                              {clarError}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleCorrectClarificationInWizard(clar)}
                              className="min-h-[36px] rounded-lg bg-[#123B70] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0E2E59]"
                            >
                              حفظ القيمة المصححة
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingClarId(null);
                                setClarError(null);
                              }}
                              className="min-h-[36px] rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F3F6FA]"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {clar.canConfirmAsIs && (
                            <button
                              type="button"
                              onClick={() => handleConfirmClarificationInWizard(clar)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#2878D0] bg-[#E8F2FF] px-3 py-1 text-[11px] font-semibold text-[#123B70] hover:bg-[#D8E9FF]"
                            >
                              <Check className="h-3 w-3" aria-hidden="true" />
                              <span>تأكيد القيمة كما هي</span>
                            </button>
                          )}
                          {clar.fieldKeys.some(
                            (fk) =>
                              !fk.startsWith('q2SalesRevenue.teamSize') &&
                              !fk.startsWith('q5OperationsManagement')
                          ) && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingClarId(clar.id);
                                setClarError(null);
                              }}
                              className="min-h-[36px] rounded-lg border border-[#CBD5E1] bg-white px-3 py-1 text-[11px] font-semibold text-[#475569] hover:border-[#2878D0] hover:text-[#123B70]"
                            >
                              تصحيح الرقم الآن
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {resolvedClarifications.length > 0 && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#16865B]/25 bg-[#EBF7F2] px-3 py-2 text-[11px] font-medium text-[#16865B]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                تم توثيق {resolvedClarifications.length} تأكيد/تصحيح في السجل.
              </span>
            </div>
          )}

          {validationError && (
            <div
              role="alert"
              className="mt-3 flex items-center gap-2 rounded-lg border border-[#D64545]/30 bg-[#FDF1F1] p-2.5 text-xs text-[#D64545]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Footer Controls */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#D8E2F0] pt-4">
            <button
              type="button"
              disabled={stepIndex === 0}
              onClick={handlePrevious}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-4 py-2 text-xs sm:text-sm font-medium text-[#475569] hover:text-[#123B70] hover:bg-[#F3F6FA] disabled:cursor-not-allowed disabled:opacity-40 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
              <span>السابق</span>
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={aiLoadingStep !== null || aiCooldownSeconds > 0}
                onClick={() => {
                  if (!validateCurrentStep()) return;
                  onSaveDraft?.(stepIndex, answers);
                  void runAiStepAnalysis(stepIndex, answers);
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#2878D0] bg-[#E8F2FF] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#123B70] hover:bg-[#D8E9FF] disabled:opacity-60 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]"
              >
                {aiLoadingStep === stepIndex ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#2878D0]" aria-hidden="true" />
                ) : (
                  <Bot className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
                )}
                <span>تحليل الإجابة بالذكاء الاصطناعي</span>
              </button>

              <button
                type="button"
                onClick={handleNext}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#123B70] px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#0E2E59] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2878D0]"
              >
                <span>
                  {stepIndex === NISAB_DIAGNOSTIC_QUESTIONS.length - 1
                    ? 'إظهار التقرير التشخيصي'
                    : 'حفظ والانتقال للتالي'}
                </span>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
