/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { NISAB_DIAGNOSTIC_QUESTIONS } from './questions';
import {
  AiDiagnosticFinding,
  AiDiagnosticProblemCategory,
  ConversationalDiagnosticStage,
  ConversationalDiagnosticState,
  ConversationalExtractedSignals,
  NisabDiagnosticAnswers,
  QuestionId,
} from './types';

export const AI_DIAGNOSTIC_CATEGORY_LABELS_AR: Record<AiDiagnosticProblemCategory, string> = {
  declining_sales: 'تراجع المبيعات',
  low_profitability: 'ضعف الربحية',
  high_operating_expenses: 'ارتفاع المصاريف التشغيلية',
  poor_inventory_management: 'سوء إدارة المخزون',
  weak_customer_retention: 'ضعف الاحتفاظ بالعملاء',
  ineffective_marketing: 'ضعف فعالية التسويق',
  pricing_problems: 'مشاكل التسعير',
  operational_inefficiencies: 'عدم كفاءة التشغيل',
};

export function createInitialConversationalState(
  sessionId: string
): ConversationalDiagnosticState {
  return {
    sessionId,
    stage: 'greeting',
    coveredTopics: [],
    askedFollowUpQuestions: [],
    collectedSignals: {},
    findings: [],
    preliminaryObservationsAr: [],
    missingInformationAr: NISAB_DIAGNOSTIC_QUESTIONS.map((q) => q.titleAr),
    isDiagnosticComplete: false,
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeArabicUserMessage(raw: string): string {
  return raw
    .trim()
    .replace(/[\u064b-\u065f\u0640]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

export function isRepeatedUserMessage(
  state: ConversationalDiagnosticState,
  newMessage: string
): boolean {
  if (!state.lastUserMessageNormalized) return false;
  return state.lastUserMessageNormalized === normalizeArabicUserMessage(newMessage);
}

/**
 * Merges conversational diagnostic signals into NisabDiagnosticAnswers safely:
 * Verified wizard answers take precedence over empty defaults, while newly discovered
 * conversational facts fill previously missing fields.
 */
export function mergeConversationalSignalsIntoAnswers(
  base: NisabDiagnosticAnswers | null,
  signals: ConversationalExtractedSignals
): NisabDiagnosticAnswers | null {
  const hasMeaningfulSignal =
    signals.sector !== undefined ||
    signals.primaryChannel !== undefined ||
    signals.monthlyRevenueSar !== undefined ||
    signals.monthlyCogsSar !== undefined ||
    signals.estimatedCogsPercent !== undefined ||
    signals.monthlyFixedOpexSar !== undefined ||
    signals.monthlyMarketingSpendSar !== undefined;

  if (!base && !hasMeaningfulSignal) return null;

  const seed: NisabDiagnosticAnswers = base ?? {
    q1BusinessProfile: {
      storeName: undefined,
      sector: signals.sector ?? 'other',
      primaryChannel: signals.primaryChannel ?? 'standalone_store',
      averageSellingPriceSar: null,
    },
    q2SalesRevenue: {
      monthlyRevenueSar: null,
      monthlyOrdersCount: null,
      revenueStability: 'unknown',
    },
    q3CogsPricing: {
      monthlyCogsSar: null,
      estimatedCogsPercent: null,
      includesPackagingAndShippingInCost: 'unknown',
      pricingMethod: 'unknown',
    },
    q4OperatingExpenses: {
      monthlyFixedOpexSar: null,
      monthlyMarketingSpendSar: null,
      tracksMarketingRoi: 'no',
    },
    q5OperationsManagement: {
      operationsSystem: 'manual_chat',
      accountingLevel: 'none',
      paymentAndShippingAutomation: 'manual',
    },
    q6BudgetCapacity: {
      available90DayBudgetSar: null,
      cashRunwayMonths: null,
      primaryGoal: 'increase_net_profit',
    },
  };

  return {
    q1BusinessProfile: {
      storeName: seed.q1BusinessProfile.storeName ?? signals.storeName,
      sector: base ? seed.q1BusinessProfile.sector : signals.sector ?? seed.q1BusinessProfile.sector,
      primaryChannel: base
        ? seed.q1BusinessProfile.primaryChannel
        : signals.primaryChannel ?? seed.q1BusinessProfile.primaryChannel,
      averageSellingPriceSar:
        seed.q1BusinessProfile.averageSellingPriceSar ?? signals.averageSellingPriceSar ?? null,
      notes: seed.q1BusinessProfile.notes,
    },
    q2SalesRevenue: {
      monthlyRevenueSar: seed.q2SalesRevenue.monthlyRevenueSar ?? signals.monthlyRevenueSar ?? null,
      monthlyOrdersCount: seed.q2SalesRevenue.monthlyOrdersCount ?? signals.monthlyOrdersCount ?? null,
      revenueStability:
        seed.q2SalesRevenue.revenueStability !== 'unknown'
          ? seed.q2SalesRevenue.revenueStability
          : signals.revenueStability ?? 'unknown',
      notes: seed.q2SalesRevenue.notes,
    },
    q3CogsPricing: {
      monthlyCogsSar: seed.q3CogsPricing.monthlyCogsSar ?? signals.monthlyCogsSar ?? null,
      estimatedCogsPercent:
        seed.q3CogsPricing.monthlyCogsSar !== null
          ? null
          : seed.q3CogsPricing.estimatedCogsPercent ?? signals.estimatedCogsPercent ?? null,
      includesPackagingAndShippingInCost:
        seed.q3CogsPricing.includesPackagingAndShippingInCost !== 'unknown'
          ? seed.q3CogsPricing.includesPackagingAndShippingInCost
          : signals.includesPackagingAndShippingInCost ?? 'unknown',
      pricingMethod:
        seed.q3CogsPricing.pricingMethod !== 'unknown'
          ? seed.q3CogsPricing.pricingMethod
          : signals.pricingMethod ?? 'unknown',
      notes: seed.q3CogsPricing.notes,
    },
    q4OperatingExpenses: {
      monthlyFixedOpexSar:
        seed.q4OperatingExpenses.monthlyFixedOpexSar ?? signals.monthlyFixedOpexSar ?? null,
      monthlyMarketingSpendSar:
        seed.q4OperatingExpenses.monthlyMarketingSpendSar ??
        signals.monthlyMarketingSpendSar ??
        null,
      tracksMarketingRoi: base
        ? seed.q4OperatingExpenses.tracksMarketingRoi
        : signals.tracksMarketingRoi ?? seed.q4OperatingExpenses.tracksMarketingRoi,
      notes: seed.q4OperatingExpenses.notes,
    },
    q5OperationsManagement: {
      operationsSystem: base
        ? seed.q5OperationsManagement.operationsSystem
        : signals.operationsSystem ?? seed.q5OperationsManagement.operationsSystem,
      accountingLevel: base
        ? seed.q5OperationsManagement.accountingLevel
        : signals.accountingLevel ?? seed.q5OperationsManagement.accountingLevel,
      paymentAndShippingAutomation: base
        ? seed.q5OperationsManagement.paymentAndShippingAutomation
        : signals.paymentAndShippingAutomation ??
          seed.q5OperationsManagement.paymentAndShippingAutomation,
      notes: seed.q5OperationsManagement.notes,
    },
    q6BudgetCapacity: {
      available90DayBudgetSar:
        seed.q6BudgetCapacity.available90DayBudgetSar ?? signals.available90DayBudgetSar ?? null,
      cashRunwayMonths:
        seed.q6BudgetCapacity.cashRunwayMonths ?? signals.cashRunwayMonths ?? null,
      primaryGoal: base
        ? seed.q6BudgetCapacity.primaryGoal
        : signals.primaryGoal ?? seed.q6BudgetCapacity.primaryGoal,
      notes: seed.q6BudgetCapacity.notes,
    },
  };
}

export function determineCoveredDiagnosticTopics(
  answers: NisabDiagnosticAnswers | null,
  signals: ConversationalExtractedSignals
): QuestionId[] {
  const covered = new Set<QuestionId>();
  if (answers) {
    covered.add('business_profile');
    if (answers.q2SalesRevenue.monthlyRevenueSar !== null) covered.add('sales_revenue');
    if (
      answers.q3CogsPricing.monthlyCogsSar !== null ||
      answers.q3CogsPricing.estimatedCogsPercent !== null ||
      answers.q3CogsPricing.pricingMethod !== 'unknown'
    ) {
      covered.add('cogs_pricing');
    }
    if (
      answers.q4OperatingExpenses.monthlyFixedOpexSar !== null ||
      answers.q4OperatingExpenses.monthlyMarketingSpendSar !== null
    ) {
      covered.add('operating_expenses');
    }
    covered.add('operations_management');
    if (
      answers.q6BudgetCapacity.available90DayBudgetSar !== null ||
      answers.q6BudgetCapacity.cashRunwayMonths !== null
    ) {
      covered.add('budget_capacity');
    }
  } else {
    if (signals.sector || signals.primaryChannel || signals.storeName) {
      covered.add('business_profile');
    }
    if (signals.monthlyRevenueSar !== undefined || signals.salesTrendSignalAr) {
      covered.add('sales_revenue');
    }
    if (
      signals.monthlyCogsSar !== undefined ||
      signals.estimatedCogsPercent !== undefined ||
      signals.pricingMethod
    ) {
      covered.add('cogs_pricing');
    }
    if (
      signals.monthlyFixedOpexSar !== undefined ||
      signals.monthlyMarketingSpendSar !== undefined
    ) {
      covered.add('operating_expenses');
    }
    if (signals.operationsSystem || signals.inventorySignalAr || signals.customerRetentionSignalAr) {
      covered.add('operations_management');
    }
    if (signals.available90DayBudgetSar !== undefined || signals.cashRunwayMonths !== undefined) {
      covered.add('budget_capacity');
    }
  }
  return Array.from(covered);
}

export function inferNextDiagnosticStage(
  covered: QuestionId[],
  isComplete: boolean
): ConversationalDiagnosticStage {
  if (isComplete || covered.length >= 6) return 'completed';
  if (!covered.includes('business_profile')) return 'business_profile';
  if (!covered.includes('sales_revenue')) return 'sales_revenue';
  if (!covered.includes('cogs_pricing')) return 'cogs_pricing';
  if (!covered.includes('operating_expenses')) return 'operating_expenses';
  if (!covered.includes('operations_management')) return 'operations_management';
  if (!covered.includes('budget_capacity')) return 'budget_capacity';
  return 'deep_dive';
}

/**
 * Deduplicates AI findings by category, merging new supporting evidence and prioritizing higher confidence.
 */
export function mergeAiDiagnosticFindings(
  existing: AiDiagnosticFinding[],
  incoming: AiDiagnosticFinding[]
): AiDiagnosticFinding[] {
  const byCat = new Map<AiDiagnosticProblemCategory, AiDiagnosticFinding>();

  for (const item of existing) {
    byCat.set(item.category, item);
  }

  for (const next of incoming) {
    const prev = byCat.get(next.category);
    if (!prev) {
      byCat.set(next.category, next);
      continue;
    }

    const rank = { high: 3, medium: 2, low: 1 };
    const bestConfidence =
      rank[next.confidenceLevel] >= rank[prev.confidenceLevel]
        ? next.confidenceLevel
        : prev.confidenceLevel;

    const evidence = Array.from(new Set([...prev.evidence, ...next.evidence])).slice(0, 6);
    const missingInformation = Array.from(
      new Set([...prev.missingInformation, ...next.missingInformation])
    ).slice(0, 5);
    const followUpQuestions = Array.from(
      new Set([...next.followUpQuestions, ...prev.followUpQuestions])
    ).slice(0, 3);

    byCat.set(next.category, {
      ...prev,
      titleAr: next.titleAr || prev.titleAr,
      evidence,
      explanation: next.explanation || prev.explanation,
      confidenceLevel: bestConfidence,
      isFactVerified: prev.isFactVerified || next.isFactVerified,
      missingInformation,
      followUpQuestions,
      detectedAt: next.detectedAt,
    });
  }

  return Array.from(byCat.values());
}

/**
 * Filters candidate follow-up questions so the consultant never repeats a question already asked.
 */
export function filterNonRepetitiveFollowUps(
  candidates: string[],
  alreadyAsked: string[],
  maxCount = 1
): string[] {
  const askedSet = new Set(alreadyAsked.map(normalizeArabicUserMessage));
  const out: string[] = [];
  const localSeen = new Set<string>();

  for (const q of candidates) {
    const trimmed = q.trim();
    const norm = normalizeArabicUserMessage(trimmed);
    if (trimmed.length >= 6 && !askedSet.has(norm) && !localSeen.has(norm)) {
      localSeen.add(norm);
      out.push(trimmed);
      if (out.length >= maxCount) break;
    }
  }
  return out;
}

export interface DiagnosticProgressInfo {
  coveredCount: number;
  totalQuestions: number;
  activeQuestionNumber: number;
  activeQuestion: (typeof NISAB_DIAGNOSTIC_QUESTIONS)[number] | null;
  nextStage: ConversationalDiagnosticStage;
  isComplete: boolean;
}

/**
 * Resolves the exact current diagnostic question (1 of 6) and progress state
 * based on topics covered so far.
 */
export function getDiagnosticProgressInfo(
  coveredTopics: QuestionId[],
  isCompleteFlag = false
): DiagnosticProgressInfo {
  const totalQuestions = NISAB_DIAGNOSTIC_QUESTIONS.length;
  const coveredSet = new Set<QuestionId>(coveredTopics);
  const nextUncovered =
    NISAB_DIAGNOSTIC_QUESTIONS.find((q) => !coveredSet.has(q.id)) ?? null;
  const isComplete = isCompleteFlag || (coveredSet.size >= totalQuestions && !nextUncovered);

  return {
    coveredCount: Math.min(coveredSet.size, totalQuestions),
    totalQuestions,
    activeQuestionNumber: nextUncovered ? nextUncovered.order : totalQuestions,
    activeQuestion: isComplete ? null : nextUncovered,
    nextStage: inferNextDiagnosticStage(Array.from(coveredSet), isComplete),
    isComplete,
  };
}

function parseArabicNumericToken(raw: string): number | null {
  const normalized = raw
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/,/g, '')
    .trim();
  const num = Number(normalized);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Deterministically extracts explicit Arabic business signals from natural user chat text
 * without inventing or extrapolating unstated numbers. Supports corrections and partial replies.
 */
export function extractDeterministicArabicSignals(
  userMessage: string
): ConversationalExtractedSignals {
  const text = userMessage.trim();
  const norm = normalizeArabicUserMessage(text);
  const signals: ConversationalExtractedSignals = {};

  // Sector detection
  if (/(عبايات|ازياء|ملابس|فساتين|موضه|تيشيرت)/.test(norm)) {
    signals.sector = 'fashion_apparel';
  } else if (/(عطور|تجميل|عنايه|مكياج|بشره|عود)/.test(norm)) {
    signals.sector = 'beauty_care';
  } else if (/(الكترونيات|جوال|لابتوب|اكسسوارات|تقنيه|سماعات)/.test(norm)) {
    signals.sector = 'electronics';
  } else if (/(اكل|طعام|ماكولات|قهوه|حلويات|مخبوزات|مشروبات|مطعم)/.test(norm)) {
    signals.sector = 'food_beverage';
  } else if (/(منتجات رقميه|دورات|ملفات|قوالب|تصميم رقمي|اشتراك)/.test(norm)) {
    signals.sector = 'digital_products';
  } else if (/(منزل|اثاث|ديكور|هدايا|تحف)/.test(norm)) {
    signals.sector = 'home_lifestyle';
  } else if (/(خدمات|استشارات|تدريب|صيانه)/.test(norm)) {
    signals.sector = 'services';
  }

  // Primary channel detection
  const hasSocial = /(انستغرام|انستقرام|واتساب|سناب|تيك توك|تيليجرام|الخاص|دايركت)/.test(norm);
  const hasStore = /(سله|زد|شوبيفاي|متجر الكتروني|متجر مستقل|موقع الكتروني|منصه سله|منصه زد)/.test(
    norm
  );
  const hasMarketplace = /(امازون|نون|مرسول|جاهز|هنقرستيشن|سوق وسيط)/.test(norm);
  if (hasSocial && hasStore) {
    signals.primaryChannel = 'omnichannel';
  } else if (hasStore) {
    signals.primaryChannel = 'standalone_store';
  } else if (hasMarketplace) {
    signals.primaryChannel = 'marketplace';
  } else if (hasSocial) {
    signals.primaryChannel = 'social_dm';
  }

  // Operations & accounting system
  if (/(نظام محاسبي|دفتره|قيود|اودو|erp|برنامج محاسبه)/.test(norm)) {
    signals.operationsSystem = 'integrated_erp';
    signals.accountingLevel = 'accounting_software';
  } else if (/(اكسل|جداول|شيت|excel|google sheet)/.test(norm)) {
    signals.operationsSystem = 'spreadsheets';
    signals.accountingLevel = 'structured_sheets';
  } else if (/(دفتر|ورقي|ملاحظات|يدوي|باليد|واتساب)/.test(norm)) {
    signals.operationsSystem = 'manual_chat';
    signals.accountingLevel = 'basic_notes';
  }

  // Pricing inclusion signals
  if (/(فقط البضاعه|البضاعه والتغليف|بدون اعلان|ما احسب الاعلانات|لا اشمل التوصيل)/.test(norm)) {
    signals.includesPackagingAndShippingInCost = 'partial';
    signals.pricingMethod = 'cost_plus_margin';
  } else if (/(حسب المنافسين|اقلد المنافس|مثل السوق)/.test(norm)) {
    signals.pricingMethod = 'competitor_matching';
  } else if (/(بالتقريب|تخمين|عشوائي|تقريبي)/.test(norm)) {
    signals.pricingMethod = 'intuitive_guess';
  }

  // Explicit financial numbers (only positive values tied to explicit labels, ignore negative numbers)
  const revMatch =
    /(?:مبيعاتي|المبيعات|ايرادات|الإيرادات|مبيعات الشهر|الدخل الشهري)[^\d-]{0,20}([\d٠-٩,]+(?:\.[\d٠-٩]+)?)\s*(الف|ألف|k)?/i.exec(
      text
    );
  if (revMatch) {
    let val = parseArabicNumericToken(revMatch[1]);
    if (val !== null) {
      if (revMatch[2]) val *= 1000;
      signals.monthlyRevenueSar = val;
    }
  }

  const ordersMatch = /([\d٠-٩,]+)\s*(?:طلب|طلبات|اوردر)/i.exec(text);
  if (ordersMatch) {
    const val = parseArabicNumericToken(ordersMatch[1]);
    if (val !== null && val > 0) signals.monthlyOrdersCount = Math.round(val);
  }

  const priceMatch =
    /(?:سعر البيع|متوسط السعر|متوسط سعر الطلب|سعر الطلب|ابيعه بـ?|أبيعه بـ?)[^\d-]{0,16}([\d٠-٩,]+(?:\.[\d٠-٩]+)?)/.exec(
      text
    );
  if (priceMatch) {
    const val = parseArabicNumericToken(priceMatch[1]);
    if (val !== null && val > 0) signals.averageSellingPriceSar = val;
  }

  const opexMatch =
    /(?:المصاريف الثابته|مصاريف ثابته|ايجار ورواتب|التكاليف الثابته)[^\d-]{0,16}([\d٠-٩,]+(?:\.[\d٠-٩]+)?)\s*(الف|ألف)?/.exec(
      norm
    );
  if (opexMatch) {
    let val = parseArabicNumericToken(opexMatch[1]);
    if (val !== null) {
      if (opexMatch[2]) val *= 1000;
      signals.monthlyFixedOpexSar = val;
    }
  }

  const adMatch =
    /(?:اعلانات|الإعلانات|تسويق|ميزانيه الاعلان)[^\d-]{0,16}([\d٠-٩,]+(?:\.[\d٠-٩]+)?)\s*(الف|ألف)?/.exec(
      norm
    );
  if (adMatch) {
    let val = parseArabicNumericToken(adMatch[1]);
    if (val !== null) {
      if (adMatch[2]) val *= 1000;
      signals.monthlyMarketingSpendSar = val;
    }
  }

  const budgetMatch =
    /(?:ميزانيه التحول|ميزانيه الادوات|ميزانيتي|الميزانيه المتاحه)[^\d-]{0,20}([\d٠-٩,]+(?:\.[\d٠-٩]+)?)/.exec(
      norm
    );
  if (budgetMatch) {
    const val = parseArabicNumericToken(budgetMatch[1]);
    if (val !== null) signals.available90DayBudgetSar = val;
  } else if (/(مجاني فقط|بدون ميزانيه|صفر ميزانيه)/.test(norm)) {
    signals.available90DayBudgetSar = 0;
  }

  // Qualitative business signals
  if (/(انخفاض|تراجع|قلت المبيعات|ضعف المبيعات|ركود)/.test(norm)) {
    signals.salesTrendSignalAr = 'إشارة لتراجع أو تذبذب في المبيعات من كلام التاجر';
  }
  if (/(مخزون|تكدس|نفاد|بضاعه راكده|تالف)/.test(norm)) {
    signals.inventorySignalAr = 'إشارة لتحدي في ضبط أو دوران المخزون';
  }
  if (/(مرتجعات|رجعوا|شكاوى|عدم تكرار|ولاء العملاء)/.test(norm)) {
    signals.customerRetentionSignalAr = 'إشارة لملاحظات حول المرتجعات أو تكرار الشراء';
  }

  return signals;
}

/**
 * Generates a concise, personalized Arabic observation grounded solely in the signals
 * shared in the merchant's current turn, helping guide one-question-at-a-time chat diagnosis.
 */
export function buildConversationalStepObservation(params: {
  userMessage: string;
  newSignals: ConversationalExtractedSignals;
  mergedSignals: ConversationalExtractedSignals;
  coveredTopics: QuestionId[];
}): string | null {
  const { userMessage, newSignals, mergedSignals, coveredTopics } = params;
  const norm = normalizeArabicUserMessage(userMessage);

  if (typeof newSignals.monthlyRevenueSar === 'number') {
    return `تم حفظ مبيعاتك الشهرية المعلنة (${newSignals.monthlyRevenueSar}) ضمن ملف التشخيص بنجاح.`;
  }
  if (newSignals.primaryChannel === 'social_dm') {
    return 'البيع عبر الرسائل المباشرة يبدأ بسرعة، لكنه يقيّد نمو الطلبات بساعات الرد اليدوي ويجعل تتبع الربحية الصافية لكل منتج أصعب.';
  }
  if (newSignals.primaryChannel === 'standalone_store' || newSignals.primaryChannel === 'omnichannel') {
    return 'وجود متجر إلكتروني مستقل ميزة ممتازة؛ سنركز الآن على التأكد من أن تسعيرك وتكاليف التشغيل تحول هذه الطلبات إلى صافي ربح فعلي.';
  }
  if (newSignals.operationsSystem === 'manual_chat') {
    return 'الاعتماد على التسجيل اليدوي أو الدفاتر يرفع احتمالية سقوط مصاريف خفية مثل التغليف والتوصيل والمرتجعات خارج حساب الربح.';
  }
  if (newSignals.includesPackagingAndShippingInCost === 'partial') {
    return 'إغفال الإعلانات أو الهالك أو الشحن في التسعير هو السبب الأشهر لظهور ربح دفتري أعلى من السيولة الفعلية.';
  }
  if (/(تختفي|ما اعرف صافي|ضائعه|لا اعرف الربح)/.test(norm)) {
    return 'ظاهرة اختفاء السيولة رغم البيع الجيد تعني غالباً وجود مصاريف غير محتسبة في سعر الوحدة أو تجميد نقدي في المخزون.';
  }
  if (typeof newSignals.available90DayBudgetSar === 'number') {
    return newSignals.available90DayBudgetSar === 0
      ? 'تم تسجيل التزامنا بأدوات مجانية 100% في خطة التنفيذ دون أي اشتراكات مدفوعة.'
      : `تم حفظ ميزانية التحول المعلنة (${newSignals.available90DayBudgetSar}) لضبط التوصيات ضمن حدودها تماماً.`;
  }
  if (coveredTopics.length > 0 && newSignals.sector) {
    return `تم ربط مجال نشاطك (${newSignals.sector === 'beauty_care' ? 'العناية والتجميل' : newSignals.sector === 'fashion_apparel' ? 'الأزياء والملابس' : 'التجارة الإلكترونية'}) بمعايير القطاع المرجعية في نِصاب.`;
  }

  return null;
}


export interface WizardStepObservation {
  tone: 'insight' | 'warning' | 'positive';
  titleAr: string;
  observationAr: string;
  followUpHintAr: string | null;
  knownUnitCostSar: number | null;
  apparentUnitProfitSar: number | null;
}

/**
 * Generates an immediate, intelligent Arabic diagnostic observation after the merchant
 * fills or updates each of the 6 official NISAB diagnostic steps—adapting follow-ups
 * dynamically without repeating already answered details.
 */
export function generateWizardStepObservation(
  stepIndex: number,
  answers: NisabDiagnosticAnswers
): WizardStepObservation {
  // Q1: Identity & Channels
  if (stepIndex === 0) {
    const channel = answers.q1BusinessProfile.primaryChannel;
    if (channel === 'social_dm') {
      return {
        tone: 'warning',
        titleAr: 'ملاحظة نِصاب حول قناة البيع',
        observationAr:
          'البيع المباشر عبر إنستغرام وواتساب ممتاز للانطلاق السريع، لكنه يربط كل طلب بمجهود رد يدوي ويُصعّب تتبع المخزون وتحويلات الإعلانات بدقة.',
        followUpHintAr:
          'في الخطوة التالية سنفحص من يدير هذا الضغط معك وكيف تسجّل الطلبات حتى لا يختنق نموك.',
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }
    if (channel === 'standalone_store' || channel === 'omnichannel') {
      return {
        tone: 'positive',
        titleAr: 'ملاحظة نِصاب حول البنية البيعية',
        observationAr:
          'امتلاك متجر إلكتروني مستقل يمنحك قابلية أعلى لأتمتة الدفع والشحن وقياس عائد الإعلان مقارنةً بالمحادثات اليدوية.',
        followUpHintAr:
          'سنتحقق تالياً من توازن فريق التشغيل ودقة تسجيل التكاليف لضمان تحوّل هذه المبيعات إلى صافي ربح فعلي.',
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }
    return {
      tone: 'insight',
      titleAr: 'ملاحظة نِصاب حول قناة البيع',
      observationAr:
        'البيع عبر الأسواق الوسيطة يوفّر طلباً جاهزاً لكنه يقتطع عمولات ورسوماً يجب دمجها في معادلة التسعير بدقة.',
      followUpHintAr: null,
      knownUnitCostSar: null,
      apparentUnitProfitSar: null,
    };
  }

  // Q2: Team & Operations Tracking
  if (stepIndex === 1) {
    const isSolo = answers.q2SalesRevenue.teamSize === 'solo';
    const tracking = answers.q2SalesRevenue.trackingMethod;
    const isManualTracking =
      tracking === 'paper_notebook' ||
      tracking === 'mobile_notes' ||
      answers.q5OperationsManagement.operationsSystem === 'manual_chat';

    if (isSolo && isManualTracking) {
      return {
        tone: 'warning',
        titleAr: 'تنبيه اختناق تشغيلي وعمى ربحي',
        observationAr:
          'إدارة المشروع منفرداً مع تسجيل الطلبات في دفتر ورقي أو ملاحظات الجوال يستهلك وقتك في المهام المتكررة ويُبقي المخزون وصافي الربح غير مرئيين لحظياً.',
        followUpHintAr:
          'في السؤال التالي سنراجع مثال تسعير لمنتجك لكشف هل يغطي السعر كل التكاليف فعلاً.',
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }

    if (isManualTracking) {
      return {
        tone: 'warning',
        titleAr: 'ثغرة في توثيق الطلبات والمخزون',
        observationAr:
          'الاعتماد على الدفاتر أو الملاحظات غير المنظمة يرفع احتمالية نسيان بعض المصاريف أو تكرار أخطاء المخزون عند تعدد الطلبات.',
        followUpHintAr: 'تأكد في الخطوة التالية من إدراج كل بنود التكلفة في تسعير وحدتك.',
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }

    return {
      tone: 'insight',
      titleAr: 'ملاحظة نِصاب حول الانضباط التشغيلي',
      observationAr:
        answers.q2SalesRevenue.monthlyRevenueSar !== null
          ? 'تتوفر لديك أرقام شهرية تساعدنا على ربط حجم التشغيل مباشرةً بالربحية في الخطوات القادمة.'
          : 'استخدام نظام منظم أو جداول يسهل مراجعة الأرقام؛ سنركز الآن على دقة تسعير الوحدة.',
      followUpHintAr: null,
      knownUnitCostSar: null,
      apparentUnitProfitSar: null,
    };
  }

  // Q3: Pricing & Unit Cost Structure
  if (stepIndex === 2) {
    const unit = answers.q3CogsPricing.unitExample;
    const prod = unit?.productCostSar;
    const pkg = unit?.packagingCostSar;
    const del = unit?.deliveryCostSar;
    const sell = unit?.sellingPriceSar;

    const missingUnitParts: string[] = [];
    if (typeof prod !== 'number' || prod < 0) missingUnitParts.push('تكلفة المنتج');
    if (typeof pkg !== 'number' || pkg < 0) missingUnitParts.push('تكلفة التغليف');
    if (typeof del !== 'number' || del < 0) missingUnitParts.push('تكلفة التوصيل');
    if (typeof sell !== 'number' || sell <= 0) missingUnitParts.push('سعر البيع');

    if (
      typeof prod === 'number' &&
      typeof sell === 'number' &&
      prod >= 0 &&
      sell > 0 &&
      missingUnitParts.length === 0
    ) {
      const knownDirect = Math.round((prod + (pkg as number) + (del as number)) * 100) / 100;
      if (prod > sell || knownDirect > sell) {
        return {
          tone: 'warning',
          titleAr: 'تنبيه تحقق: التكلفة أعلى من سعر البيع!',
          observationAr: `التكلفة المباشرة المدخلة (${knownDirect}) تتجاوز سعر البيع الحالي (${sell}). تم إيقاف حساب الربح الظاهري مؤقتاً للتأكد من عدم عكس الخانتين أو وجود خطأ إدخال.`,
          followUpHintAr:
            'تأكد من الأرقام أو صحّحها في الحقول أعلاه قبل المتابعة.',
          knownUnitCostSar: null,
          apparentUnitProfitSar: null,
        };
      }

      const apparentProfit = Math.round((sell - knownDirect) * 100) / 100;
      const scope = answers.q3CogsPricing.costInclusionScope;
      const excludesHidden = scope !== 'includes_all_ads_and_waste';

      return {
        tone: apparentProfit <= 0 || excludesHidden ? 'warning' : 'insight',
        titleAr: 'قراءة فورية لهامش المنتج الظاهري',
        observationAr:
          apparentProfit <= 0
            ? `التكلفة المباشرة المعروفة (${knownDirect}) تساوي أو تتجاوز سعر البيع (${sell})؛ أي أن المنتج يحقق عجزاً ظاهرياً (${apparentProfit}) حتى قبل احتساب الإعلانات أو الهالك.`
            : `التكلفة المباشرة المعروفة = ${knownDirect}، ما يترك ربحاً ظاهرياً قدره ${apparentProfit} قبل المصاريف غير المسجلة. ${
                excludesHidden
                  ? 'انتبه: هذا ليس صافي ربح مؤكداً؛ إذ قد تلتهم الإعلانات والهالك ورسوم الدفع جزءاً كبيراً منه أو كله.'
                  : ''
              }`,
        followUpHintAr:
          excludesHidden
            ? 'في حاسبة "قبل نِصاب مقابل بعد نِصاب" سنختبر أثر الإعلان والهالك والرسوم على هذا الهامش بدقة.'
            : null,
        knownUnitCostSar: knownDirect,
        apparentUnitProfitSar: apparentProfit,
      };
    }

    if (
      (typeof prod === 'number' ||
        typeof pkg === 'number' ||
        typeof del === 'number' ||
        typeof sell === 'number') &&
      missingUnitParts.length > 0 &&
      missingUnitParts.length < 4
    ) {
      return {
        tone: 'warning',
        titleAr: 'بنود تكلفة ناقصة — لم تُفترض بصفر',
        observationAr: `تنقصنا (${missingUnitParts.join('، ')}) لإكمال تكلفة القطعة المباشرة. لا يفترض نِصاب التوصيل أو التغليف بصفر تلقائياً حتى لا يُضخّم هامش الربح.`,
        followUpHintAr: 'أدخل البنود الناقصة (أو 0 صراحةً إذا كانت مجانية فعلاً) لإظهار الربح الظاهري.',
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }

    return {
      tone: 'insight',
      titleAr: 'ملاحظة نِصاب حول هيكلة التكاليف',
      observationAr:
        answers.q3CogsPricing.costInclusionScope === 'goods_and_packaging_only' ||
        answers.q3CogsPricing.includesPackagingAndShippingInCost !== 'yes'
          ? 'تسعير المنتج بناءً على البضاعة والتغليف فقط دون احتساب الإعلانات والتوصيل والهالك يخلق ربحاً دفترياً ظاهرياً أعلى بكثير من صافي الربح الحقيقي.'
          : 'أدخل مثالاً لمنتج واحد (تكلفته، التغليف، التوصيل، وسعر البيع) ليعرض لك نِصاب الفرق بين الربح الظاهري والسعر المقترح فوراً.',
      followUpHintAr: null,
      knownUnitCostSar: null,
      apparentUnitProfitSar: null,
    };
  }

  // Q4: Cashflow Clarity & Profitability
  if (stepIndex === 3) {
    const clarity = answers.q4OperatingExpenses.cashflowClarity;
    if (clarity === 'good_sales_disappearing_cash') {
      return {
        tone: 'warning',
        titleAr: 'مؤشر تسرّب السيولة رغم جودة المبيعات',
        observationAr:
          'ظاهرة "المبيعات الممتازة مع اختفاء السيولة" تعد من أخطر العلامات في التجارة الإلكترونية: سببها المعتاد هو تآكل الهامش بمصاريف خفية (إعلان/مرتجع/توصيل) أو تجميد السيولة في مخزون جديد قبل التحصيل الفعلي.',
        followUpHintAr:
          'سيربط نِصاب هذا العرض بأرقام التسعير وتشغيلك لكشف أين يذهب النقد بالتحديد.',
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }
    if (clarity === 'knows_exact_net_profit') {
      return {
        tone: 'positive',
        titleAr: 'وضوح محاسبي جيد في نهاية الشهر',
        observationAr:
          'معرفة صافي الربح الفعلي شهرياً تحميك من قرارات التوسع الخاسرة وتسمح بضبط سقف الإنفاق التسويقي بثقة.',
        followUpHintAr: null,
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }
    return {
      tone: 'insight',
      titleAr: 'تقدير تقريبي للربحية',
      observationAr:
        'الاعتماد على التقدير التقريبي لصافي الربح يترك فجوة بين الأرقام الظاهرة في الحساب البنكي والربح المستدام القابل للسحب.',
      followUpHintAr: null,
      knownUnitCostSar: null,
      apparentUnitProfitSar: null,
    };
  }

  // Q5: Marketing & Growth Barriers
  if (stepIndex === 4) {
    const barrier = answers.q5OperationsManagement.growthBarrier;
    if (barrier === 'no_time_manual_replies') {
      return {
        tone: 'warning',
        titleAr: 'سقف النمو التشغيلي',
        observationAr:
          'ضيق الوقت بسبب الرد اليدوي وتنسيق الطلبات يعني أن أي زيادة في الإعلانات الآن ستضاعف الضغط والأخطاء قبل أن تضاعف صافي الربح.',
        followUpHintAr:
          'سيركّز نِصاب على تبسيط استقبال الطلبات أولاً ضمن ميزانيتك دون تعقيد تقني.',
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }
    if (barrier === 'insufficient_working_capital') {
      return {
        tone: 'warning',
        titleAr: 'قيد رأس المال العامل',
        observationAr:
          'نقص السيولة لتوفير مخزون جاهز يتطلب تسريع دورة التحصيل وحماية هامش كل طلب قبل ضخ مبالغ في توسع إعلاني جديد.',
        followUpHintAr: null,
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }
    if (barrier === 'lack_of_marketing_knowledge' || barrier === 'high_ad_costs') {
      return {
        tone: 'insight',
        titleAr: 'عائق النمو التسويقي',
        observationAr:
          'قبل زيادة الإنفاق التسويقي أو تعلم الإعلانات المدفوعة، لا بد من التأكد أن سعر المنتج يتحمل تكلفة استحواذ واضحة دون أكل صافي الربح.',
        followUpHintAr: null,
        knownUnitCostSar: null,
        apparentUnitProfitSar: null,
      };
    }
    return {
      tone: 'insight',
      titleAr: 'تحليل جاهزية التشغيل والتسويق',
      observationAr:
        'سيتم دمج مستوى الأتمتة والمحاسبة مع عوائق النمو لتحديد أول 3 خطوات عملية مناسبة لطاقتك.',
      followUpHintAr: null,
      knownUnitCostSar: null,
      apparentUnitProfitSar: null,
    };
  }

  // Q6: Digital Transformation Budget
  const tier = answers.q6BudgetCapacity.monthlyToolsBudgetTier;
  const usd = answers.q6BudgetCapacity.monthlyToolsBudgetUsd;
  if (tier === 'free_only' || (usd !== undefined && usd !== null && usd <= 0)) {
    return {
      tone: 'insight',
      titleAr: 'استراتيجية التحول الصفري التكلفة',
      observationAr:
        'سنقصر جميع توصيات نِصاب وأدواته على حلول مجانية 100% (مثل نماذج التتبع السحابية المنظمة وأتمتة الردود الأساسية المجانية) حتى تستقر السيولة.',
      followUpHintAr: null,
      knownUnitCostSar: null,
      apparentUnitProfitSar: null,
    };
  }
  if (
    tier === 'under_30_usd' ||
    (usd !== undefined && usd !== null && usd > 0 && usd <= 30)
  ) {
    return {
      tone: 'positive',
      titleAr: 'ميزانية مرنة ومنضبطة (ضمن حدود 30 دولاراً/شهر)',
      observationAr:
        `ميزانيتك (${usd !== undefined && usd !== null ? `$${usd}/شهر` : 'أقل من 30 دولاراً/شهر'}) تكفي تماماً لإطلاق متجر بسيط بباقة اقتصادية + دفتر تدفقات مجاني دون أي أنظمة مكلفة.`,
      followUpHintAr: null,
      knownUnitCostSar: null,
      apparentUnitProfitSar: null,
    };
  }
  return {
    tone: 'insight',
    titleAr: 'مواءمة الحلول مع الميزانية المعلنة',
    observationAr:
      'سيتم ضبط قائمة الأدوات الرقمية وخطوات التنفيذ بحيث لا تتجاوز سقف ميزانيتك وطاقتك الفعلية في الإدارة.',
    followUpHintAr: null,
    knownUnitCostSar: null,
    apparentUnitProfitSar: null,
  };
}
