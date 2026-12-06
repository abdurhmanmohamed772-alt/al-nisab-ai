/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import { Content, GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  AI_DIAGNOSTIC_CATEGORY_LABELS_AR,
  buildConversationalStepObservation,
  determineCoveredDiagnosticTopics,
  extractDeterministicArabicSignals,
  filterNonRepetitiveFollowUps,
  getDiagnosticProgressInfo,
  inferNextDiagnosticStage,
  isRepeatedUserMessage,
  mergeAiDiagnosticFindings,
  normalizeArabicUserMessage,
} from '../src/core/nisab/conversationalDiagnostic';
import {
  evaluateDiagnosticIntegrity,
  validateCurrencyCode,
} from '../src/core/nisab/dataIntegrity';
import { NISAB_DIAGNOSTIC_QUESTIONS } from '../src/core/nisab/questions';
import {
  buildLowProfitMarginAlert,
  UnitEconomicsResult,
} from '../src/core/nisab/financialCalculator';
import {
  AiDiagnosticFinding,
  AiDiagnosticProblemCategory,
  AiDiagnosticProblemItem,
  AiStructuredDiagnosticInterpretation,
  BusinessSector,
  ClarificationRequestItem,
  ConversationalDiagnosticState,
  ConversationalExtractedSignals,
  DataIntegrityReport,
  DiagnosticConfidenceLevel,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  QuestionId,
  SalesChannel,
  WizardStepAiAnalysisResult,
} from '../src/core/nisab/types';
import {
  buildSafeUserFacingAiError,
  extractRealErrorDetails,
  getCandidateModels,
  isRetryableNetworkOrServerError,
  markModelCooldown,
} from './aiErrorHandling';
import { markGlobalUpstreamQuotaExhausted } from './aiCacheAndGuard';

export interface StructuredAiDiagnosticOutput {
  replyAr: string;
  extractedSignals: ConversationalExtractedSignals;
  detectedFindings: AiDiagnosticFinding[];
  followUpQuestions: string[];
  preliminaryObservationsAr: string[];
  missingInformationAr: string[];
  isDiagnosticComplete: boolean;
}

const VALID_CATEGORIES = new Set<AiDiagnosticProblemCategory>([
  'declining_sales',
  'low_profitability',
  'high_operating_expenses',
  'poor_inventory_management',
  'weak_customer_retention',
  'ineffective_marketing',
  'pricing_problems',
  'operational_inefficiencies',
]);

const VALID_CONFIDENCE = new Set<DiagnosticConfidenceLevel>(['high', 'medium', 'low']);

const VALID_SECTORS = new Set<BusinessSector>([
  'fashion_apparel',
  'electronics',
  'beauty_care',
  'food_beverage',
  'digital_products',
  'home_lifestyle',
  'services',
  'other',
]);

const VALID_CHANNELS = new Set<SalesChannel>([
  'social_dm',
  'marketplace',
  'standalone_store',
  'omnichannel',
]);

function optNum(val: unknown, max = 1_000_000_000): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > max) {
    return undefined;
  }
  return Math.round(val * 100) / 100;
}

function optStr(val: unknown, maxLen = 200): string | undefined {
  if (typeof val !== 'string') return undefined;
  const cleaned = val.trim();
  return cleaned ? cleaned.slice(0, maxLen) : undefined;
}

function optStrArr(val: unknown, maxItems = 4, maxLen = 220): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  for (const item of val) {
    if (typeof item === 'string') {
      const t = item.trim();
      if (t) out.push(t.slice(0, maxLen));
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

/**
 * Validates and sanitizes structured JSON returned by Gemini diagnostic extractor.
 * Strictly strips invalid numbers/categories so hallucinated fields never corrupt state.
 */
export function validateStructuredDiagnosticPayload(
  raw: unknown,
  fallbackReplyAr: string
): StructuredAiDiagnosticOutput {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const replyAr = optStr(obj.replyAr, 4000) ?? fallbackReplyAr;

  const sigRaw =
    obj.extractedSignals && typeof obj.extractedSignals === 'object'
      ? (obj.extractedSignals as Record<string, unknown>)
      : {};

  const extractedSignals: ConversationalExtractedSignals = {
    ...(optStr(sigRaw.storeName, 80) ? { storeName: optStr(sigRaw.storeName, 80) } : {}),
    ...(typeof sigRaw.sector === 'string' && VALID_SECTORS.has(sigRaw.sector as BusinessSector)
      ? { sector: sigRaw.sector as BusinessSector }
      : {}),
    ...(typeof sigRaw.primaryChannel === 'string' &&
    VALID_CHANNELS.has(sigRaw.primaryChannel as SalesChannel)
      ? { primaryChannel: sigRaw.primaryChannel as SalesChannel }
      : {}),
    ...(optNum(sigRaw.averageSellingPriceSar) !== undefined
      ? { averageSellingPriceSar: optNum(sigRaw.averageSellingPriceSar) }
      : {}),
    ...(optNum(sigRaw.monthlyRevenueSar) !== undefined
      ? { monthlyRevenueSar: optNum(sigRaw.monthlyRevenueSar) }
      : {}),
    ...(optNum(sigRaw.monthlyOrdersCount, 10_000_000) !== undefined
      ? { monthlyOrdersCount: Math.round(optNum(sigRaw.monthlyOrdersCount, 10_000_000)!) }
      : {}),
    ...(optNum(sigRaw.monthlyCogsSar) !== undefined
      ? { monthlyCogsSar: optNum(sigRaw.monthlyCogsSar) }
      : {}),
    ...(optNum(sigRaw.estimatedCogsPercent, 100) !== undefined
      ? { estimatedCogsPercent: optNum(sigRaw.estimatedCogsPercent, 100) }
      : {}),
    ...(optNum(sigRaw.monthlyFixedOpexSar) !== undefined
      ? { monthlyFixedOpexSar: optNum(sigRaw.monthlyFixedOpexSar) }
      : {}),
    ...(optNum(sigRaw.monthlyMarketingSpendSar) !== undefined
      ? { monthlyMarketingSpendSar: optNum(sigRaw.monthlyMarketingSpendSar) }
      : {}),
    ...(optNum(sigRaw.available90DayBudgetSar) !== undefined
      ? { available90DayBudgetSar: optNum(sigRaw.available90DayBudgetSar) }
      : {}),
    ...(optNum(sigRaw.cashRunwayMonths, 120) !== undefined
      ? { cashRunwayMonths: optNum(sigRaw.cashRunwayMonths, 120) }
      : {}),
    ...(optStr(sigRaw.inventorySignalAr, 240)
      ? { inventorySignalAr: optStr(sigRaw.inventorySignalAr, 240) }
      : {}),
    ...(optStr(sigRaw.customerRetentionSignalAr, 240)
      ? { customerRetentionSignalAr: optStr(sigRaw.customerRetentionSignalAr, 240) }
      : {}),
    ...(optStr(sigRaw.salesTrendSignalAr, 240)
      ? { salesTrendSignalAr: optStr(sigRaw.salesTrendSignalAr, 240) }
      : {}),
  };

  const now = new Date().toISOString();
  const findingsRaw = Array.isArray(obj.detectedFindings) ? obj.detectedFindings : [];
  const detectedFindings: AiDiagnosticFinding[] = [];

  for (const item of findingsRaw) {
    if (!item || typeof item !== 'object') continue;
    const f = item as Record<string, unknown>;
    const cat = typeof f.category === 'string' ? (f.category as AiDiagnosticProblemCategory) : null;
    if (!cat || !VALID_CATEGORIES.has(cat)) continue;

    const evidence = optStrArr(f.evidence, 4, 240);
    const explanation = optStr(f.explanation, 500);
    if (evidence.length === 0 || !explanation) continue; // Strict: never accept finding without evidence + explanation

    const confidenceLevel: DiagnosticConfidenceLevel =
      typeof f.confidenceLevel === 'string' &&
      VALID_CONFIDENCE.has(f.confidenceLevel as DiagnosticConfidenceLevel)
        ? (f.confidenceLevel as DiagnosticConfidenceLevel)
        : 'low';

    detectedFindings.push({
      id: `aif_${cat}_${crypto.randomUUID().slice(0, 6)}`,
      category: cat,
      titleAr: optStr(f.titleAr, 120) ?? AI_DIAGNOSTIC_CATEGORY_LABELS_AR[cat],
      evidence,
      explanation,
      confidenceLevel,
      isFactVerified: f.isFactVerified === true,
      missingInformation: optStrArr(f.missingInformation, 4, 200),
      followUpQuestions: optStrArr(f.followUpQuestions, 3, 200),
      detectedAt: now,
    });
  }

  return {
    replyAr,
    extractedSignals,
    detectedFindings,
    followUpQuestions: optStrArr(obj.followUpQuestions, 3, 200),
    preliminaryObservationsAr: optStrArr(obj.preliminaryObservationsAr, 4, 240),
    missingInformationAr: optStrArr(obj.missingInformationAr, 5, 200),
    isDiagnosticComplete: obj.isDiagnosticComplete === true,
  };
}

/**
 * Deterministically inspects raw conversational user text for negative figures,
 * ambiguous/unsupported currencies, non-numeric cost/price answers, or cost > price
 * contradictions—without duplicating clarifications already resolved or asked.
 */
export function detectChatIntegrityAnomalies(params: {
  userMessage: string;
  priorState: ConversationalDiagnosticState;
  savedAnswers: NisabDiagnosticAnswers | null;
}): ClarificationRequestItem[] {
  const { userMessage, priorState, savedAnswers } = params;
  const resolvedIds = new Set((priorState.resolvedClarifications ?? []).map((r) => r.clarificationId));
  const askedIds = new Set(priorState.askedClarificationIds ?? []);
  const results: ClarificationRequestItem[] = [];

  const text = userMessage.trim();

  // 1. Negative numbers tied to financial metrics (e.g., "-50" or "سالب 50")
  const negativeMatch = /(?:^|[\s:،])(-\s*\d+(?:\.\d+)?|سالب\s*\d+(?:\.\d+)?)/.exec(text);
  if (
    negativeMatch &&
    !resolvedIds.has('clarify_chat_negative_input') &&
    !askedIds.has('clarify_chat_negative_input')
  ) {
    results.push({
      id: 'clarify_chat_negative_input',
      category: 'negative_or_invalid_value',
      severity: 'blocking',
      fieldKeys: ['chat.userInput'],
      affectedCalculations: ['unit_economics', 'financial_pnl'],
      originalInputs: { rawValue: negativeMatch[1].trim(), userMessage: text.slice(0, 180) },
      issueExplanationAr: `تم رصد قيمة سالبة (${negativeMatch[1].trim()}) في رسالتك؛ لا يقبل نِصاب قيماً سالبة للتكاليف أو الأسعار أو المبيعات ولا يصححها تلقائياً.`,
      clarificationQuestionAr: 'هل تقصد رقماً موجباً أم أنها إشارة فاصلة؟ يرجى كتابة الرقم الصحيح الموجب.',
      canConfirmAsIs: false,
      askedCount: 1,
      status: 'pending',
    });
  }

  // 2. Ambiguous or unsupported currency mentions (e.g., "XYZ" or bare "دينار")
  const hasAmbiguousDinar =
    /(?:^|\s)دينار(?:$|\s|[،.])/.test(text) &&
    !/(?:دينار كويتي|دينار بحريني|دينار أردني|KWD|BHD|JOD)/i.test(text);
  const invalidCodeMatch = /\b(?:عملة|currency)\s*[:=]?\s*([A-Za-z]{3})\b/i.exec(text);
  const currInvalidCheck = invalidCodeMatch ? validateCurrencyCode(invalidCodeMatch[1]) : null;

  if (
    (hasAmbiguousDinar || (currInvalidCheck && !currInvalidCheck.ok)) &&
    !resolvedIds.has('clarify_currency_invalid') &&
    !askedIds.has('clarify_currency_invalid')
  ) {
    const rawCurr = currInvalidCheck ? invalidCodeMatch![1] : 'دينار';
    const explanation =
      currInvalidCheck?.warningAr ??
      'ذُكرت عملة "دينار" دون تحديد الدولة (كويتي KWD أم بحريني BHD أم غيرها).';
    results.push({
      id: 'clarify_currency_invalid',
      category: 'invalid_or_ambiguous_currency',
      severity: 'blocking',
      fieldKeys: ['currencyCode'],
      affectedCalculations: ['financial_pnl', 'unit_economics'],
      originalInputs: { currencyCode: rawCurr },
      issueExplanationAr: explanation,
      clarificationQuestionAr: 'ما العملة الدقيقة لهذه الأرقام (مثال: SAR، USD، KWD، BHD، AED)؟',
      canConfirmAsIs: false,
      askedCount: 1,
      status: 'pending',
    });
  }

  // 3. Cost > Price pattern in chat text
  const costMatch = /(?:التكلفة|تكلفة المنتج|يكلفني|تكلفته)\s*[:=]?\s*(\d+(?:\.\d+)?)/.exec(text);
  const priceMatch = /(?:سعر البيع|أبيعه بـ?|السعر|ابيعه بـ?)\s*[:=]?\s*(\d+(?:\.\d+)?)/.exec(text);
  if (
    costMatch &&
    priceMatch &&
    Number(costMatch[1]) > Number(priceMatch[1]) &&
    !resolvedIds.has('clarify_unit_cost_exceeds_price') &&
    !askedIds.has('clarify_unit_cost_exceeds_price')
  ) {
    const costVal = Number(costMatch[1]);
    const priceVal = Number(priceMatch[1]);
    results.push({
      id: 'clarify_unit_cost_exceeds_price',
      category: 'cost_exceeds_price',
      severity: 'blocking',
      fieldKeys: ['q3CogsPricing.unitExample.productCostSar', 'q3CogsPricing.unitExample.sellingPriceSar'],
      affectedCalculations: ['unit_economics', 'before_after_pricing'],
      originalInputs: { productCostSar: costVal, sellingPriceSar: priceVal },
      issueExplanationAr: `تجاوزت التكلفة المذكورة (${costVal}) سعر البيع المذكور (${priceVal})، لذا أوقف نِصاب حساب التسعير مؤقتاً حتى التأكيد.`,
      clarificationQuestionAr: `هل فعلاً التكلفة ${costVal} وسعر البيع ${priceVal} أم تم عكس الرقمين؟`,
      canConfirmAsIs: true,
      askedCount: 1,
      status: 'pending',
    });
  }

  // 4. Include any unresolved integrity report clarifications from savedAnswers if not yet asked
  if (savedAnswers) {
    const integrity = evaluateDiagnosticIntegrity(savedAnswers, {
      resolvedClarifications: priorState.resolvedClarifications,
      askedClarificationIds: priorState.askedClarificationIds,
    });
    for (const item of integrity.pendingClarifications) {
      if (!askedIds.has(item.id) && !results.some((r) => r.id === item.id)) {
        results.push({ ...item, askedCount: 1 });
      }
    }
  }

  return results;
}

/**
 * Extracts structured 8-category diagnostic findings, newly shared numbers/signals,
 * and tailored non-repetitive Arabic follow-up questions in a dedicated structured Gemini call.
 * Fails gracefully (never breaks the primary advisor reply if extraction fails).
 */
export async function extractConversationalDiagnosticInsights(params: {
  ai: GoogleGenAI;
  modelName: string;
  userMessage: string;
  advisorReplyText: string;
  priorState: ConversationalDiagnosticState;
  savedAnswers: NisabDiagnosticAnswers | null;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  skipAiExtractor?: boolean;
}): Promise<{
  nextState: ConversationalDiagnosticState;
  followUpQuestions: string[];
  newFindings: AiDiagnosticFinding[];
  missingInformationAr: string[];
  preliminaryObservationsAr: string[];
  isDiagnosticComplete: boolean;
}> {
  const {
    ai,
    modelName,
    userMessage,
    advisorReplyText,
    priorState,
    savedAnswers,
    history,
    skipAiExtractor = false,
  } = params;

  const isDuplicateMsg = isRepeatedUserMessage(priorState, userMessage);
  const deterministicSignals = extractDeterministicArabicSignals(userMessage);
  const baselineSignals: ConversationalExtractedSignals = {
    ...priorState.collectedSignals,
    ...deterministicSignals,
  };
  const coveredBefore = determineCoveredDiagnosticTopics(savedAnswers, baselineSignals);
  const progressBefore = getDiagnosticProgressInfo(coveredBefore, priorState.isDiagnosticComplete);

  const chatAnomalies = detectChatIntegrityAnomalies({
    userMessage,
    priorState,
    savedAnswers,
  });
  const nextAskedClarIds = Array.from(
    new Set([...(priorState.askedClarificationIds ?? []), ...chatAnomalies.map((c) => c.id)])
  );

  const existingPending = priorState.pendingClarifications ?? [];
  const mergedPendingClarifications = [
    ...existingPending.filter((p) => !chatAnomalies.some((n) => n.id === p.id)),
    ...chatAnomalies,
  ];
  const anomalyQuestions = chatAnomalies.map((c) => c.clarificationQuestionAr);

  if (skipAiExtractor) {
    const stepObservation = buildConversationalStepObservation({
      userMessage,
      newSignals: deterministicSignals,
      mergedSignals: baselineSignals,
      coveredTopics: coveredBefore,
    });
    const combinedObservations = Array.from(
      new Set([
        ...(stepObservation ? [stepObservation] : []),
        ...priorState.preliminaryObservationsAr,
      ])
    ).slice(0, 4);
    const nextSuggestedQuestion = progressBefore.activeQuestion
      ? [progressBefore.activeQuestion.questionAr]
      : [];
    const filteredFollowUps = filterNonRepetitiveFollowUps(
      [...anomalyQuestions, ...nextSuggestedQuestion],
      priorState.askedFollowUpQuestions,
      1
    );
    const isComplete =
      progressBefore.isComplete &&
      mergedPendingClarifications.filter((c) => c.severity === 'blocking').length === 0;

    const nextState: ConversationalDiagnosticState = {
      ...priorState,
      stage: inferNextDiagnosticStage(coveredBefore, isComplete),
      coveredTopics: coveredBefore,
      askedFollowUpQuestions: [...priorState.askedFollowUpQuestions, ...filteredFollowUps].slice(
        -20
      ),
      collectedSignals: baselineSignals,
      preliminaryObservationsAr: combinedObservations,
      pendingClarifications: mergedPendingClarifications,
      askedClarificationIds: nextAskedClarIds,
      isDiagnosticComplete: isComplete,
      lastUserMessageNormalized: normalizeArabicUserMessage(userMessage),
      updatedAt: new Date().toISOString(),
    };
    return {
      nextState,
      followUpQuestions: filteredFollowUps,
      newFindings: [],
      missingInformationAr: priorState.missingInformationAr,
      preliminaryObservationsAr: stepObservation ? [stepObservation] : [],
      isDiagnosticComplete: isComplete,
    };
  }

  try {
    const recentHistory: Content[] = history.slice(-6).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const extractorPrompt = `أنت محلل تشخيصي مالي وتشغيلي لنظام نِصاب (Al-Nisab AI).
مهمتك استخراج البنية التشخيصية بدقة من آخر رسالة للمستخدم ورد المستشار، مع الالتزام الصارم بعدم اختراع أي رقم مالي أو فرضية بلا دليل.

الحالة الحالية للتشخيص:
- السؤال النشط حالياً: ${progressBefore.activeQuestion ? `السؤال ${progressBefore.activeQuestionNumber} من 6 (${progressBefore.activeQuestion.titleAr})` : 'تمت تغطية المحاور الستة'}
- المحاور المغطاة: ${coveredBefore.join(', ') || 'لا يوجد بعد'}
- الأسئلة المطروحة سابقاً (ممنوع تكرارها): ${priorState.askedFollowUpQuestions.slice(-10).join(' | ') || 'لا يوجد'}
- هل رسالة المستخدم مكررة؟ ${isDuplicateMsg ? 'نعم — اقترح توضيحاً أو انتقالاً للمحور التالي بلطف' : 'لا'}

آخر رسالة من المستخدم:
"""${userMessage}"""

رد المستشار المالي:
"""${advisorReplyText}"""

قواعد الاستخراج والتوجيه:
1. استخرج في extractedSignals الأرقام الصريحة التي ذكرها المستخدم فقط دون تخمين أو تحويل السالب لموجب.
2. صنّف المشكلات الظاهرة ضمن الفئات الثمانية فقط:
   declining_sales, low_profitability, high_operating_expenses, poor_inventory_management, weak_customer_retention, ineffective_marketing, pricing_problems, operational_inefficiencies.
3. لكل مشكلة في detectedFindings: اذكر الدليل من كلام التاجر، تفسيراً مقتضباً (جملة واحدة)، الثقة (high/medium/low)، isFactVerified، وما ينقص لتأكيده.
4. ضع في preliminaryObservationsAr ملاحظة تشخيصية واحدة قصيرة ومباشرة (جملة إلى جملتين دون إعادة سرد كلام التاجر).
5. اقترح في followUpQuestions سؤالاً واحداً فقط عند الضرورة للانتقال للمحور التالي أو استيضاح فجوة مهمة، وإلا اتركها فارغة [].`;

    const extController = new AbortController();
    const extTimer = setTimeout(
      () => extController.abort(new Error('GEMINI_EXTRACTOR_TIMEOUT')),
      10_000
    );
    let response;
    try {
      response = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: [
            ...recentHistory,
            {
              role: 'user',
              parts: [{ text: extractorPrompt }],
            },
          ],
          config: {
            abortSignal: extController.signal,
            ...(modelName.startsWith('gemini-4')
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                extractedSignals: {
                  type: Type.OBJECT,
                  properties: {
                    storeName: { type: Type.STRING },
                    sector: { type: Type.STRING },
                    primaryChannel: { type: Type.STRING },
                    averageSellingPriceSar: { type: Type.NUMBER },
                    monthlyRevenueSar: { type: Type.NUMBER },
                    monthlyOrdersCount: { type: Type.NUMBER },
                    monthlyCogsSar: { type: Type.NUMBER },
                    estimatedCogsPercent: { type: Type.NUMBER },
                    monthlyFixedOpexSar: { type: Type.NUMBER },
                    monthlyMarketingSpendSar: { type: Type.NUMBER },
                    available90DayBudgetSar: { type: Type.NUMBER },
                    cashRunwayMonths: { type: Type.NUMBER },
                    inventorySignalAr: { type: Type.STRING },
                    customerRetentionSignalAr: { type: Type.STRING },
                    salesTrendSignalAr: { type: Type.STRING },
                  },
                },
                detectedFindings: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      category: { type: Type.STRING },
                      titleAr: { type: Type.STRING },
                      evidence: { type: Type.ARRAY, items: { type: Type.STRING } },
                      explanation: { type: Type.STRING },
                      confidenceLevel: { type: Type.STRING },
                      isFactVerified: { type: Type.BOOLEAN },
                      missingInformation: { type: Type.ARRAY, items: { type: Type.STRING } },
                      followUpQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['category', 'titleAr', 'evidence', 'explanation', 'confidenceLevel'],
                  },
                },
                followUpQuestions: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                preliminaryObservationsAr: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                missingInformationAr: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                isDiagnosticComplete: { type: Type.BOOLEAN },
              },
              required: ['followUpQuestions', 'detectedFindings', 'isDiagnosticComplete'],
            },
          },
        }),
        new Promise<never>((_, reject) => {
          extController.signal.addEventListener(
            'abort',
            () => reject(new Error('GEMINI_EXTRACTOR_TIMEOUT')),
            { once: true }
          );
        }),
      ]);
    } finally {
      clearTimeout(extTimer);
    }

    const rawText = (response.text ?? '{}')
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    const parsed = JSON.parse(rawText || '{}');
    const validated = validateStructuredDiagnosticPayload(parsed, advisorReplyText);

    const mergedSignals: ConversationalExtractedSignals = {
      ...baselineSignals,
      ...validated.extractedSignals,
    };
    const coveredTopics = determineCoveredDiagnosticTopics(savedAnswers, mergedSignals);
    const mergedFindings = mergeAiDiagnosticFindings(
      priorState.findings,
      validated.detectedFindings
    );
    const filteredFollowUps = filterNonRepetitiveFollowUps(
      [...anomalyQuestions, ...validated.followUpQuestions],
      priorState.askedFollowUpQuestions,
      1
    );

    const deterministicObs = buildConversationalStepObservation({
      userMessage,
      newSignals: { ...deterministicSignals, ...validated.extractedSignals },
      mergedSignals,
      coveredTopics,
    });
    const turnObservations =
      validated.preliminaryObservationsAr.length > 0
        ? validated.preliminaryObservationsAr.slice(0, 2)
        : deterministicObs
          ? [deterministicObs]
          : [];
    const combinedObservations = Array.from(
      new Set([...turnObservations, ...priorState.preliminaryObservationsAr])
    ).slice(0, 4);

    const isComplete =
      (validated.isDiagnosticComplete || (coveredTopics.length >= 6 && savedAnswers !== null)) &&
      mergedPendingClarifications.filter((c) => c.severity === 'blocking').length === 0;

    const nextState: ConversationalDiagnosticState = {
      sessionId: priorState.sessionId,
      stage: inferNextDiagnosticStage(coveredTopics, isComplete),
      coveredTopics,
      askedFollowUpQuestions: [...priorState.askedFollowUpQuestions, ...filteredFollowUps].slice(
        -20
      ),
      collectedSignals: mergedSignals,
      findings: mergedFindings,
      preliminaryObservationsAr:
        combinedObservations.length > 0
          ? combinedObservations
          : priorState.preliminaryObservationsAr,
      missingInformationAr: validated.missingInformationAr,
      pendingClarifications: mergedPendingClarifications,
      resolvedClarifications: priorState.resolvedClarifications ?? [],
      askedClarificationIds: nextAskedClarIds,
      isDiagnosticComplete: isComplete,
      lastUserMessageNormalized: normalizeArabicUserMessage(userMessage),
      updatedAt: new Date().toISOString(),
    };

    return {
      nextState,
      followUpQuestions: filteredFollowUps,
      newFindings: validated.detectedFindings,
      missingInformationAr: validated.missingInformationAr,
      preliminaryObservationsAr: turnObservations,
      isDiagnosticComplete: isComplete,
    };
  } catch (err) {
    const details = extractRealErrorDetails(err);
    if (
      modelName.startsWith('gemini-4') &&
      (details.isQuotaExceeded || details.status === 503 || details.isTimeoutOrNetwork)
    ) {
      markModelCooldown(modelName, details.isQuotaExceeded ? details.retryAfterSeconds : 120);
    }
    console.info('[Al-Nisab AI Diagnostic Extractor Fallback]:', {
      model: modelName,
      status: details.status,
      code: details.code,
    });
    const stepObservation = buildConversationalStepObservation({
      userMessage,
      newSignals: deterministicSignals,
      mergedSignals: baselineSignals,
      coveredTopics: coveredBefore,
    });
    const combinedObservations = Array.from(
      new Set([
        ...(stepObservation ? [stepObservation] : []),
        ...priorState.preliminaryObservationsAr,
      ])
    ).slice(0, 4);
    const nextSuggestedQuestion = progressBefore.activeQuestion
      ? [progressBefore.activeQuestion.questionAr]
      : [];
    const filteredFollowUps = filterNonRepetitiveFollowUps(
      [...anomalyQuestions, ...nextSuggestedQuestion],
      priorState.askedFollowUpQuestions,
      1
    );
    const nextState: ConversationalDiagnosticState = {
      ...priorState,
      stage: inferNextDiagnosticStage(coveredBefore, priorState.isDiagnosticComplete),
      coveredTopics: coveredBefore,
      askedFollowUpQuestions: [...priorState.askedFollowUpQuestions, ...filteredFollowUps].slice(
        -20
      ),
      collectedSignals: baselineSignals,
      preliminaryObservationsAr:
        combinedObservations.length > 0
          ? combinedObservations
          : priorState.preliminaryObservationsAr,
      pendingClarifications: mergedPendingClarifications,
      askedClarificationIds: nextAskedClarIds,
      lastUserMessageNormalized: normalizeArabicUserMessage(userMessage),
      updatedAt: new Date().toISOString(),
    };
    return {
      nextState,
      followUpQuestions: filteredFollowUps,
      newFindings: [],
      missingInformationAr: priorState.missingInformationAr,
      preliminaryObservationsAr: stepObservation ? [stepObservation] : [],
      isDiagnosticComplete: priorState.isDiagnosticComplete,
    };
  }
}

function buildWizardAnswersContextSummary(
  stepIndex: number,
  answers: NisabDiagnosticAnswers,
  stepNoteAr?: string
): string {
  const q1 = answers.q1BusinessProfile;
  const q2 = answers.q2SalesRevenue;
  const q3 = answers.q3CogsPricing;
  const q4 = answers.q4OperatingExpenses;
  const q5 = answers.q5OperationsManagement;
  const q6 = answers.q6BudgetCapacity;
  const currency = answers.currencyCode ?? q1.currencyCode ?? 'SAR';
  const sectors =
    q1.sectors && q1.sectors.length > 0 ? q1.sectors.join(', ') : q1.sector;
  const channels =
    q1.salesChannels && q1.salesChannels.length > 0 ? q1.salesChannels.join(', ') : q1.primaryChannel;
  const aov = q1.averageOrderValueSar ?? q1.averageSellingPriceSar;

  const lines: string[] = [
    `الخطوة الحالية: السؤال ${stepIndex + 1} من 6 (${NISAB_DIAGNOSTIC_QUESTIONS[stepIndex]?.titleAr ?? ''})`,
    `العملة المعتمدة: ${currency}`,
    `[س1 الهوية والقنوات]: الاسم=${q1.storeName?.trim() || 'غير محدد'} | القطاعات=[${sectors}] | القنوات=[${channels}] | متوسط قيمة الطلب (AOV)=${aov !== null ? aov : 'غير معروف حالياً'}`,
  ];

  if (stepIndex >= 1) {
    const teamList = q2.teamSizes?.length ? q2.teamSizes.join(', ') : (q2.teamSize ?? 'غير محدد');
    const trackList = q2.trackingMethods?.length
      ? q2.trackingMethods.join(', ')
      : (q2.trackingMethod ?? 'غير محدد');
    const stabList = q2.revenueStabilities?.length
      ? q2.revenueStabilities.join(', ')
      : q2.revenueStability;
    lines.push(
      `[س2 الفريق والتسجيل]: حجم الفريق=[${teamList}] | طرق التتبع=[${trackList}] | المبيعات الشهرية=${q2.monthlyRevenueSar ?? 'غير متوفر'} | الطلبات الشهرية=${q2.monthlyOrdersCount ?? 'غير متوفر'} | الاستقرار=[${stabList}]`
    );
  }
  if (stepIndex >= 2) {
    const u = q3.unitExample;
    const unitDesc = u
      ? `المنتج=${u.productNameAr || 'مثال'}، تكلفة المنتج=${u.productCostSar ?? 'ناقص'}، التغليف=${u.packagingCostSar ?? 'ناقص'}، التوصيل=${u.deliveryCostSar ?? 'ناقص'}، سعر بيع القطعة=${u.sellingPriceSar ?? 'ناقص'}`
      : 'لم يُدخل مثال منتج';
    const scopes = q3.costInclusionScopes?.length
      ? q3.costInclusionScopes.join(', ')
      : (q3.costInclusionScope ?? q3.includesPackagingAndShippingInCost);
    const pricingList = q3.pricingMethods?.length
      ? q3.pricingMethods.join(', ')
      : q3.pricingMethod;
    lines.push(
      `[س3 التسعير والتكاليف]: مثال الوحدة=(${unitDesc}) | شمول التكاليف=[${scopes}] | منهجية التسعير=[${pricingList}] | تكلفة البضاعة الشهرية=${q3.monthlyCogsSar ?? (q3.estimatedCogsPercent !== null ? `${q3.estimatedCogsPercent}% تقديرية` : 'غير متوفر')}`
    );
  }
  if (stepIndex >= 3) {
    const clarityList = q4.cashflowClarities?.length
      ? q4.cashflowClarities.join(', ')
      : (q4.cashflowClarity ?? 'غير محدد');
    const roiList = q4.tracksMarketingRoiOptions?.length
      ? q4.tracksMarketingRoiOptions.join(', ')
      : q4.tracksMarketingRoi;
    lines.push(
      `[س4 التدفق النقدي والمصاريف]: وضوح الربحية=[${clarityList}] | المصاريف الثابتة=${q4.monthlyFixedOpexSar ?? 'غير متوفر'} | الإعلانات الشهرية=${q4.monthlyMarketingSpendSar ?? 'غير متوفر'} | قياس العائد ROAS=[${roiList}]`
    );
  }
  if (stepIndex >= 4) {
    const opsList = q5.operationsSystems?.length ? q5.operationsSystems.join(', ') : q5.operationsSystem;
    const accList = q5.accountingLevels?.length ? q5.accountingLevels.join(', ') : q5.accountingLevel;
    const autoList = q5.paymentAndShippingAutomations?.length
      ? q5.paymentAndShippingAutomations.join(', ')
      : q5.paymentAndShippingAutomation;
    lines.push(
      `[س5 التشغيل وعوائق النمو]: العقبة الرئيسية=${q5.growthBarrier ?? 'غير محدد'} | عقبات ثانوية=[${(q5.secondaryGrowthBarriers ?? []).join(', ')}] | أنظمة الطلبات=[${opsList}] | المحاسبة=[${accList}] | الأتمتة=[${autoList}]`
    );
  }
  if (stepIndex >= 5) {
    const tierList = q6.monthlyToolsBudgetTiers?.length
      ? q6.monthlyToolsBudgetTiers.join(', ')
      : (q6.monthlyToolsBudgetTier ?? 'غير محدد');
    const goalsList = q6.primaryGoals?.length ? q6.primaryGoals.join(', ') : q6.primaryGoal;
    lines.push(
      `[س6 الميزانية والأولوية]: شرائح الأدوات=[${tierList}] | السقف بالدولار=${q6.monthlyToolsBudgetUsd ?? 'غير محدد'} | ميزانية 90 يوماً=${q6.available90DayBudgetSar ?? 'غير متوفر'} | أشهر السيولة=${q6.cashRunwayMonths ?? 'غير متوفر'} | الأهداف=[${goalsList}]`
    );
  }

  const combinedNotes = [stepNoteAr, q1.notes, q2.notes, q3.notes, q4.notes, q5.notes, q6.notes]
    .filter((x): x is string => Boolean(x && x.trim()))
    .slice(0, 3);
  if (combinedNotes.length > 0) {
    lines.push(`[ملاحظات التاجر الحرة]: ${combinedNotes.join(' || ')}`);
  }

  return lines.join('\n');
}

/**
 * Performs real Gemini diagnostic analysis of a submitted wizard step:
 * - Reads the merchant's ACTUAL inputs + optional Arabic natural-language clarification note
 * - Never fabricates numbers or outputs hardcoded canned conclusions on AI failure
 * - Returns sanitized retryable errors when Gemini quota/network fails
 */
export async function analyzeWizardStepWithAi(params: {
  ai: GoogleGenAI;
  primaryModel: string;
  fallbackModel: string;
  stepIndex: number;
  answers: NisabDiagnosticAnswers;
  stepNoteAr?: string;
  integrity: DataIntegrityReport;
}): Promise<WizardStepAiAnalysisResult> {
  const {
    ai,
    primaryModel,
    fallbackModel,
    stepIndex,
    answers,
    stepNoteAr,
    integrity,
  } = params;

  const currentQuestion = NISAB_DIAGNOSTIC_QUESTIONS[stepIndex] ?? NISAB_DIAGNOSTIC_QUESTIONS[0];
  const nextQuestion = NISAB_DIAGNOSTIC_QUESTIONS[stepIndex + 1] ?? null;
  const questionId: QuestionId = currentQuestion.id;

  const deterministicSignals = stepNoteAr
    ? extractDeterministicArabicSignals(stepNoteAr)
    : {};

  const integrityIssuesText =
    integrity.pendingClarifications.length > 0
      ? integrity.pendingClarifications
          .slice(0, 3)
          .map((c) => `- ${c.issueExplanationAr} (${c.clarificationQuestionAr})`)
          .join('\n')
      : 'لا توجد تناقضات أو أرقام شاذة معلقة.';

  const prompt = `أنت "نِصاب" (Al-Nisab AI)، مستشار مالي وتشغيلي عربي متخصص في التجارة الإلكترونية.
حلّل إجابة التاجر الفعلية في "${currentQuestion.titleAr}" (السؤال ${stepIndex + 1} من 6) بناءً على المعطيات الحقيقية أدناه فقط.

بيانات التاجر المُدخلة فعلياً حتى الآن:
${buildWizardAnswersContextSummary(stepIndex, answers, stepNoteAr)}

${stepNoteAr ? `نص إضافي كتبه التاجر بلغته الخاصة في هذه الخطوة:\n"""${stepNoteAr}"""\n` : ''}
تنبيهات التحقق من نزاهة البيانات الحالية:
${integrityIssuesText}

${
  nextQuestion
    ? `السؤال الرسمي التالي هو السؤال ${nextQuestion.order} من 6 (${nextQuestion.titleAr}): "${nextQuestion.questionAr}"`
    : 'هذه هي الخطوة السادسة والأخيرة قبل إصدار التقرير التشخيصي النهائي.'
}

قواعد صارمة:
1. ادخل في التحليل مباشرةً دون مقدمات أو مجاملات أو إعادة سرد إجابات التاجر.
2. اعتمد حصراً على الأرقام والاختيارات المذكورة أعلاه، ولا تفترض أن الحقل غير المعروف يساوي صفراً.
3. فرّق بوضوح بين "متوسط قيمة الطلب (AOV)" في السؤال 1 و"سعر بيع القطعة الواحدة" في السؤال 3.
4. اكتب observationAr بإيجاز شديد (جملتان قصيرتان كحد أقصى): المشكلة أو نقطة الانتباه، تأثيرها المالي، والحل العملي المباشر.
5. اكتب في nextRelevantQuestionAr سؤالاً واحداً قصيراً فقط إذا كان ضرورياً للخطوة التالية أو بقيت فجوة حرجة، وإلا اتركه فارغاً ("").
6. إذا وُجد تناقض أو رقم شاذ في تنبيهات النزاهة، اكتب في clarificationNeededAr سؤال توضيح محدد؛ وإلا اتركه فارغاً ("").
7. استخرج أي أرقام جديدة صريحة من ملاحظة التاجر في extractedSignals فقط دون تخمين.`;

  const modelsToTry = getCandidateModels(primaryModel, fallbackModel);

  let lastErr: unknown;
  let allModelsFailedQuota = true;

  for (const model of modelsToTry) {
    const isPrimary = model === primaryModel;
    const maxAttempts =
      model.startsWith('gemini-4') || (isPrimary && modelsToTry.length > 1) ? 1 : 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(new Error('GEMINI_REQUEST_TIMEOUT')), 16_000);
        try {
          const response = await Promise.race([
            ai.models.generateContent({
              model,
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              config: {
                abortSignal: controller.signal,
                ...(model.startsWith('gemini-4')
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    observationAr: { type: Type.STRING },
                    nextRelevantQuestionAr: { type: Type.STRING },
                    clarificationNeededAr: { type: Type.STRING },
                    extractedSignals: {
                      type: Type.OBJECT,
                      properties: {
                        storeName: { type: Type.STRING },
                        averageOrderValueSar: { type: Type.NUMBER },
                        monthlyRevenueSar: { type: Type.NUMBER },
                        monthlyOrdersCount: { type: Type.NUMBER },
                        monthlyCogsSar: { type: Type.NUMBER },
                        estimatedCogsPercent: { type: Type.NUMBER },
                        monthlyFixedOpexSar: { type: Type.NUMBER },
                        monthlyMarketingSpendSar: { type: Type.NUMBER },
                        available90DayBudgetSar: { type: Type.NUMBER },
                        cashRunwayMonths: { type: Type.NUMBER },
                      },
                    },
                  },
                  required: ['observationAr', 'nextRelevantQuestionAr'],
                },
              },
            }),
            new Promise<never>((_, reject) => {
              controller.signal.addEventListener(
                'abort',
                () => reject(new Error('GEMINI_REQUEST_TIMEOUT')),
                { once: true }
              );
            }),
          ]);

          const rawText = (response.text ?? '{}')
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/, '')
            .trim();
          const parsed = JSON.parse(rawText || '{}') as Record<string, unknown>;
          const observationAr = optStr(parsed.observationAr, 900);
          if (!observationAr) {
            throw new Error('EMPTY_AI_STEP_OBSERVATION');
          }

          const sigRaw =
            parsed.extractedSignals && typeof parsed.extractedSignals === 'object'
              ? (parsed.extractedSignals as Record<string, unknown>)
              : {};

          const aiSignals: ConversationalExtractedSignals = {
            ...(optStr(sigRaw.storeName, 80) ? { storeName: optStr(sigRaw.storeName, 80) } : {}),
            ...(optNum(sigRaw.averageOrderValueSar) !== undefined
              ? { averageOrderValueSar: optNum(sigRaw.averageOrderValueSar) }
              : {}),
            ...(optNum(sigRaw.monthlyRevenueSar) !== undefined
              ? { monthlyRevenueSar: optNum(sigRaw.monthlyRevenueSar) }
              : {}),
            ...(optNum(sigRaw.monthlyOrdersCount, 10_000_000) !== undefined
              ? { monthlyOrdersCount: Math.round(optNum(sigRaw.monthlyOrdersCount, 10_000_000)!) }
              : {}),
            ...(optNum(sigRaw.monthlyCogsSar) !== undefined
              ? { monthlyCogsSar: optNum(sigRaw.monthlyCogsSar) }
              : {}),
            ...(optNum(sigRaw.estimatedCogsPercent, 100) !== undefined
              ? { estimatedCogsPercent: optNum(sigRaw.estimatedCogsPercent, 100) }
              : {}),
            ...(optNum(sigRaw.monthlyFixedOpexSar) !== undefined
              ? { monthlyFixedOpexSar: optNum(sigRaw.monthlyFixedOpexSar) }
              : {}),
            ...(optNum(sigRaw.monthlyMarketingSpendSar) !== undefined
              ? { monthlyMarketingSpendSar: optNum(sigRaw.monthlyMarketingSpendSar) }
              : {}),
            ...(optNum(sigRaw.available90DayBudgetSar) !== undefined
              ? { available90DayBudgetSar: optNum(sigRaw.available90DayBudgetSar) }
              : {}),
            ...(optNum(sigRaw.cashRunwayMonths, 120) !== undefined
              ? { cashRunwayMonths: optNum(sigRaw.cashRunwayMonths, 120) }
              : {}),
          };

          const mergedExtracted: ConversationalExtractedSignals = {
            ...deterministicSignals,
            ...aiSignals,
          };

          const nextRelevantQuestionAr =
            optStr(parsed.nextRelevantQuestionAr, 500) ??
            nextQuestion?.questionAr ??
            null;
          const clarificationNeededAr = optStr(parsed.clarificationNeededAr, 500) ?? null;

          return {
            status: 'ready',
            stepIndex,
            questionId,
            observationAr,
            nextRelevantQuestionAr,
            clarificationNeededAr,
            ...(Object.keys(mergedExtracted).length > 0
              ? { extractedSignals: mergedExtracted }
              : {}),
            modelUsed: model,
            analyzedAt: new Date().toISOString(),
          };
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        lastErr = err;
        const details = extractRealErrorDetails(err);
        if (!details.isQuotaExceeded) {
          allModelsFailedQuota = false;
        }
        if (
          model.startsWith('gemini-4') &&
          (details.isQuotaExceeded || details.status === 503 || details.isTimeoutOrNetwork)
        ) {
          markModelCooldown(model, details.isQuotaExceeded ? details.retryAfterSeconds : 120);
        } else if (
          !model.startsWith('gemini-4') &&
          (details.isQuotaExceeded || details.status === 503 || details.isTimeoutOrNetwork)
        ) {
          markModelCooldown(
            model,
            details.isQuotaExceeded
              ? details.retryAfterSeconds
              : details.isTimeoutOrNetwork
                ? 30
                : 15
          );
        }
        console.info('[Al-Nisab AI Step Analysis Fallback]:', {
          model,
          attempt,
          status: details.status,
          code: details.code,
        });
        const retryCheck = isRetryableNetworkOrServerError(err);
        if (attempt < maxAttempts && retryCheck.retryable) {
          await new Promise((r) =>
            setTimeout(r, Math.min(retryCheck.delayOverrideMs ?? 800, 2000))
          );
          continue;
        }
        break;
      }
    }
  }

  if (allModelsFailedQuota && lastErr) {
    const details = extractRealErrorDetails(lastErr);
    markGlobalUpstreamQuotaExhausted(details.retryAfterSeconds ?? 20);
  }

  const safeErr = buildSafeUserFacingAiError(lastErr);
  return {
    status: safeErr.errorCode === 'AI_QUOTA_EXCEEDED' ? 'quota_exceeded' : 'error',
    stepIndex,
    questionId,
    ...(Object.keys(deterministicSignals).length > 0
      ? { extractedSignals: deterministicSignals }
      : {}),
    analyzedAt: new Date().toISOString(),
    errorMessageAr: safeErr.userMessageAr,
    errorCode: safeErr.errorCode,
    retryable: safeErr.retryable,
    retryAfterSeconds: safeErr.retryAfterSeconds,
  };
}

function normalizeNullableString(val: unknown, maxLen = 400): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'none' || trimmed === 'لا يوجد' || trimmed === 'غير متوفر') {
    return null;
  }
  return trimmed.slice(0, maxLen);
}

/**
 * Validates and enforces the exact structured JSON output shape for AI diagnostic interpretation:
 * {
 *   "maturity_score": number | null,
 *   "problems": [{ "problem": "", "impact": "", "solution": "", "tool": null }],
 *   "follow_up_question": null
 * }
 * Note: `maturity_score` is ALWAYS overridden with the server-verified JS engine score (or null)
 * so the AI can never calculate, alter, or invent financial scores.
 */
export function validateAiStructuredInterpretationPayload(
  raw: unknown,
  verifiedMaturityScore: number | null
): AiStructuredDiagnosticInterpretation {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('INVALID_AI_STRUCTURED_JSON');
  }

  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.problems)) {
    throw new Error('MISSING_AI_PROBLEMS_ARRAY');
  }

  const normalizedProblems: AiDiagnosticProblemItem[] = [];
  for (const entry of obj.problems) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const problem = optStr(item.problem, 220);
    const impact = optStr(item.impact, 360);
    const solution = optStr(item.solution, 420);
    if (!problem || !impact || !solution) continue;

    normalizedProblems.push({
      problem,
      impact,
      solution,
      tool: normalizeNullableString(item.tool, 120),
    });

    if (normalizedProblems.length >= 2) break;
  }

  return {
    maturity_score: verifiedMaturityScore,
    problems: normalizedProblems,
    follow_up_question: normalizeNullableString(obj.follow_up_question, 260),
  };
}

function buildVerifiedDiagnosticJsonContext(params: {
  answers: NisabDiagnosticAnswers;
  analysis: NisabAnalysisResult;
  unitEconomics: UnitEconomicsResult | null;
  verifiedMaturityScore: number | null;
}): string {
  const { answers, analysis, unitEconomics, verifiedMaturityScore } = params;
  const currency =
    unitEconomics?.currencyCode ??
    analysis.integrityReport?.currencyCode ??
    answers.currencyCode ??
    answers.q1BusinessProfile.currencyCode ??
    'SAR';

  const lowMarginAlert = buildLowProfitMarginAlert(unitEconomics);

  const verifiedPayload = {
    currency,
    verified_maturity_score: verifiedMaturityScore,
    integrity_status: analysis.integrityReport?.overallStatus ?? null,
    six_diagnostic_answers: {
      store_name: answers.q1BusinessProfile.storeName ?? null,
      sectors: answers.q1BusinessProfile.sectors ?? [answers.q1BusinessProfile.sector],
      sales_channels: answers.q1BusinessProfile.salesChannels ?? [
        answers.q1BusinessProfile.primaryChannel,
      ],
      average_order_value: answers.q1BusinessProfile.averageOrderValueSar ?? null,
      average_selling_price: answers.q1BusinessProfile.averageSellingPriceSar ?? null,
      monthly_revenue: answers.q2SalesRevenue.monthlyRevenueSar,
      monthly_orders_count: answers.q2SalesRevenue.monthlyOrdersCount,
      revenue_stabilities: answers.q2SalesRevenue.revenueStabilities ?? [
        answers.q2SalesRevenue.revenueStability,
      ],
      team_sizes:
        answers.q2SalesRevenue.teamSizes ??
        (answers.q2SalesRevenue.teamSize ? [answers.q2SalesRevenue.teamSize] : null),
      tracking_methods:
        answers.q2SalesRevenue.trackingMethods ??
        (answers.q2SalesRevenue.trackingMethod ? [answers.q2SalesRevenue.trackingMethod] : null),
      monthly_cogs: answers.q3CogsPricing.monthlyCogsSar,
      estimated_cogs_percent: answers.q3CogsPricing.estimatedCogsPercent,
      includes_packaging_and_shipping_in_cost:
        answers.q3CogsPricing.includesPackagingAndShippingInCost,
      pricing_methods: answers.q3CogsPricing.pricingMethods ?? [
        answers.q3CogsPricing.pricingMethod,
      ],
      cost_inclusion_scopes:
        answers.q3CogsPricing.costInclusionScopes ??
        (answers.q3CogsPricing.costInclusionScope
          ? [answers.q3CogsPricing.costInclusionScope]
          : null),
      unit_example_from_wizard: answers.q3CogsPricing.unitExample ?? null,
      monthly_fixed_opex: answers.q4OperatingExpenses.monthlyFixedOpexSar,
      monthly_marketing_spend: answers.q4OperatingExpenses.monthlyMarketingSpendSar,
      tracks_marketing_roi: answers.q4OperatingExpenses.tracksMarketingRoi,
      cashflow_clarities:
        answers.q4OperatingExpenses.cashflowClarities ??
        (answers.q4OperatingExpenses.cashflowClarity
          ? [answers.q4OperatingExpenses.cashflowClarity]
          : null),
      operations_systems: answers.q5OperationsManagement.operationsSystems ?? [
        answers.q5OperationsManagement.operationsSystem,
      ],
      accounting_levels: answers.q5OperationsManagement.accountingLevels ?? [
        answers.q5OperationsManagement.accountingLevel,
      ],
      automation_levels: answers.q5OperationsManagement.paymentAndShippingAutomations ?? [
        answers.q5OperationsManagement.paymentAndShippingAutomation,
      ],
      growth_barrier: answers.q5OperationsManagement.growthBarrier ?? null,
      secondary_growth_barriers: answers.q5OperationsManagement.secondaryGrowthBarriers ?? null,
      available_90_day_budget: answers.q6BudgetCapacity.available90DayBudgetSar,
      cash_runway_months: answers.q6BudgetCapacity.cashRunwayMonths,
      primary_goals: answers.q6BudgetCapacity.primaryGoals ?? [answers.q6BudgetCapacity.primaryGoal],
      monthly_tools_budget_tier: answers.q6BudgetCapacity.monthlyToolsBudgetTier ?? null,
      monthly_tools_budget_usd: answers.q6BudgetCapacity.monthlyToolsBudgetUsd ?? null,
      ...(answers.q1BusinessProfile.notes ||
      answers.q2SalesRevenue.notes ||
      answers.q3CogsPricing.notes ||
      answers.q4OperatingExpenses.notes ||
      answers.q5OperationsManagement.notes ||
      answers.q6BudgetCapacity.notes
        ? {
            merchant_notes: {
              ...(answers.q1BusinessProfile.notes ? { q1: answers.q1BusinessProfile.notes } : {}),
              ...(answers.q2SalesRevenue.notes ? { q2: answers.q2SalesRevenue.notes } : {}),
              ...(answers.q3CogsPricing.notes ? { q3: answers.q3CogsPricing.notes } : {}),
              ...(answers.q4OperatingExpenses.notes
                ? { q4: answers.q4OperatingExpenses.notes }
                : {}),
              ...(answers.q5OperationsManagement.notes
                ? { q5: answers.q5OperationsManagement.notes }
                : {}),
              ...(answers.q6BudgetCapacity.notes ? { q6: answers.q6BudgetCapacity.notes } : {}),
            },
          }
        : {}),
    },
    verified_js_financial_snapshot: {
      data_completeness_percent: analysis.financialSnapshot.dataCompletenessPercent,
      has_sufficient_financial_data: analysis.financialSnapshot.hasSufficientFinancialData,
      calculated_facts: analysis.financialSnapshot.calculatedFacts.map((f) => ({
        label_ar: f.labelAr,
        value: f.value,
        unit: f.unit,
      })),
      estimates: analysis.financialSnapshot.estimates.map((e) => ({
        label_ar: e.labelAr,
        estimated_value: e.estimatedValue,
        unit: e.unit,
      })),
      missing_fields: analysis.financialSnapshot.missingData.map((m) => m.labelAr),
    },
    verified_js_unit_economics: unitEconomics
      ? {
          status: unitEconomics.status,
          paused_reason_ar: unitEconomics.pausedReasonAr ?? null,
          currency_code: unitEconomics.currencyCode,
          missing_required_fields: unitEconomics.missingRequiredFields,
          missing_optional_fields: unitEconomics.missingOptionalFields,
          selling_price: unitEconomics.profitability.sellingPriceSar,
          cost_breakdown: {
            product_cost: unitEconomics.costBreakdown.productCostSar,
            packaging_cost: unitEconomics.costBreakdown.packagingCostSar,
            shipping_cost: unitEconomics.costBreakdown.shippingCostSar,
            payment_commission_fee: unitEconomics.costBreakdown.paymentFeeAmountSar,
            ad_cost_per_order: unitEconomics.costBreakdown.adCostPerSaleSar,
            other_applicable_costs: unitEconomics.costBreakdown.otherCostsSar,
            expected_return_cost_per_order: unitEconomics.costBreakdown.expectedReturnCostPerSaleSar,
            total_cost_per_order: unitEconomics.costBreakdown.totalVariableCostPerUnitSar,
          },
          net_profit_per_order: unitEconomics.profitability.contributionMarginPerUnitSar,
          profit_margin_percent: unitEconomics.profitability.contributionMarginPercent,
          is_selling_at_loss: unitEconomics.profitability.isSellingAtLoss,
          target_margin_percent: unitEconomics.targetPricing.targetMarginPercent,
          suggested_selling_price: unitEconomics.targetPricing.recommendedSellingPriceSar,
          price_delta_to_target: unitEconomics.targetPricing.priceDeltaSar,
          low_profit_margin_alert: lowMarginAlert
            ? {
                triggered: true,
                actual_margin_percent: lowMarginAlert.actualMarginPercent,
                target_margin_percent: lowMarginAlert.targetMarginPercent,
                margin_gap_percent: lowMarginAlert.marginGapPercent,
              }
            : { triggered: false },
        }
      : null,
    available_recommended_tools: (analysis.recommendedTools ?? []).map((t) => ({
      name_ar: t.nameAr,
      category_ar: t.categoryAr,
    })),
  };

  return JSON.stringify(verifiedPayload);
}

/**
 * Generates a strict, verified-data-only structured JSON interpretation from Gemini:
 * - Reads ONLY validated diagnostic answers + verified JS calculation engine outputs
 * - Never calculates, alters, or invents financial figures
 * - Treats missing (null) fields as unknown, never as 0
 * - Identifies up to 2 grounded problems + practical recommendations
 * - Propagates errors on AI service failure (never fabricates fake AI output)
 */
export async function interpretDiagnosticWithAi(params: {
  ai: GoogleGenAI;
  primaryModel: string;
  fallbackModel: string;
  answers: NisabDiagnosticAnswers;
  analysis: NisabAnalysisResult;
  unitEconomics: UnitEconomicsResult | null;
}): Promise<{
  interpretation: AiStructuredDiagnosticInterpretation;
  modelUsed: string;
}> {
  const { ai, primaryModel, fallbackModel, answers, analysis, unitEconomics } = params;

  const evalResult = analysis.evaluationResult;
  const isScoreBlocked =
    Boolean(analysis.integrityReport?.hasBlockingIssues) ||
    !analysis.financialSnapshot.hasSufficientFinancialData ||
    (evalResult
      ? evalResult.evaluationStatus === 'insufficient_data' || evalResult.finalScore === null
      : false);
  const verifiedMaturityScore = isScoreBlocked
    ? null
    : (evalResult?.finalScore ?? analysis.maturityScore.totalScore);

  const verifiedContextJson = buildVerifiedDiagnosticJsonContext({
    answers,
    analysis,
    unitEconomics,
    verifiedMaturityScore,
  });

  const systemInstruction = `أنت محلل مالي وتشغيلي عربي في منصة "نِصاب" (Al-Nisab AI).
مهمتك تفسير البيانات المحاسبية والتشخيصية الموثقة فقط وإرجاع كائن JSON صالح حصراً.

قواعد صارمة لا تقبل الاستثناء:
1. المحرك البرمجي (JavaScript) هو المصدر الوحيد للأرقام والحسابات المالية؛ يُمنع عليك منعاً باتاً حساب أو تعديل أو اختراع أي رقم أو نسبة غير واردة صراحةً في البيانات الموثقة.
2. أي حقل قيمته null أو مفقود يعني "غير معروف"؛ لا تفترض أبداً أنه يساوي صفراً، ولا تقدم توصية عن بند تكلفته null أو غير موجود.
3. أعد الحقل maturity_score مطابقاً تماماً لقيمة verified_maturity_score (أو null إذا كانت null).
4. حدّد مشكلة واحدة إلى مشكلتين كحد أقصى (بحد أقصى عنصرين في مصفوفة problems) مدعومة بالأدلة المتاحة فعلاً، مع التركيز على تكاليف المنتج، التغليف، الشحن، العمولات، الربحية، التسعير، والوضوح التشغيلي.
5. في كل مشكلة:
   - problem: وصف واضح ومباشر للمشكلة المدعومة بالبيانات المتاحة فقط.
   - impact: أثرها المالي أو التشغيلي الفعلي بالاعتماد على الأرقام الموثقة إن وجدت.
   - solution: إجراء عملي محدد ومرتبط مباشرةً بالمعطيات المتوفرة (مثل مراجعة تكلفة الشحن أو التغليف أو العمولة إذا كانت مقدمة، أو تعديل السعر نحو السعر المقترح المحسوب إذا كان متاحاً).
   - tool: اسم أداة مناسبة من available_recommended_tools إذا كانت تخدم الحل مباشرةً، أو null إذا لم تكن هناك حاجة لأداة.
6. في follow_up_question: اكتب سؤالاً واحداً قصيراً بالعربية لطلب أهم معلومة ناقصة (null) ذات أثر مالي أو تسعيري، أو null إذا كانت البيانات الأساسية مكتملة وواضحة.
7. اكتب بالعربية الفصحى السلسة والمختصرة، وتجنب الافتراضات غير المدعومة.`;

  const prompt = `حلّل البيانات الموثقة التالية وأعد النتيجة بصيغة JSON فقط وفق البنية المطلوبة:

${verifiedContextJson}`;

  const modelsToTry = getCandidateModels(primaryModel, fallbackModel);

  let lastErr: unknown;
  let allModelsFailedQuota = true;

  for (const model of modelsToTry) {
    const isPrimary = model === primaryModel;
    const maxAttempts =
      model.startsWith('gemini-4') || (isPrimary && modelsToTry.length > 1) ? 1 : 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(new Error('GEMINI_REQUEST_TIMEOUT')), 16_000);
        try {
          const response = await Promise.race([
            ai.models.generateContent({
              model,
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              config: {
                systemInstruction,
                abortSignal: controller.signal,
                ...(model.startsWith('gemini-4')
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    maturity_score: { type: Type.NUMBER, nullable: true },
                    problems: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          problem: { type: Type.STRING },
                          impact: { type: Type.STRING },
                          solution: { type: Type.STRING },
                          tool: { type: Type.STRING, nullable: true },
                        },
                        required: ['problem', 'impact', 'solution', 'tool'],
                      },
                    },
                    follow_up_question: { type: Type.STRING, nullable: true },
                  },
                  required: ['maturity_score', 'problems', 'follow_up_question'],
                },
              },
            }),
            new Promise<never>((_, reject) => {
              controller.signal.addEventListener(
                'abort',
                () => reject(new Error('GEMINI_REQUEST_TIMEOUT')),
                { once: true }
              );
            }),
          ]);

          const rawText = (response.text ?? '')
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/, '')
            .trim();

          if (!rawText) {
            throw new Error('EMPTY_AI_INTERPRETATION_RESPONSE');
          }

          const parsed = JSON.parse(rawText) as unknown;
          const interpretation = validateAiStructuredInterpretationPayload(
            parsed,
            verifiedMaturityScore
          );

          return {
            interpretation,
            modelUsed: model,
          };
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        lastErr = err;
        const details = extractRealErrorDetails(err);
        if (!details.isQuotaExceeded) {
          allModelsFailedQuota = false;
        }
        if (
          model.startsWith('gemini-4') &&
          (details.isQuotaExceeded || details.status === 503 || details.isTimeoutOrNetwork)
        ) {
          markModelCooldown(model, details.isQuotaExceeded ? details.retryAfterSeconds : 120);
        } else if (
          !model.startsWith('gemini-4') &&
          (details.isQuotaExceeded || details.status === 503 || details.isTimeoutOrNetwork)
        ) {
          markModelCooldown(
            model,
            details.isQuotaExceeded
              ? details.retryAfterSeconds
              : details.isTimeoutOrNetwork
                ? 30
                : 15
          );
        }
        console.info('[Al-Nisab AI Structured Interpretation Fallback]:', {
          model,
          attempt,
          status: details.status,
          code: details.code,
        });
        const retryCheck = isRetryableNetworkOrServerError(err);
        const isParseErr =
          err instanceof SyntaxError ||
          (err instanceof Error &&
            (err.message === 'INVALID_AI_STRUCTURED_JSON' ||
              err.message === 'MISSING_AI_PROBLEMS_ARRAY' ||
              err.message === 'EMPTY_AI_INTERPRETATION_RESPONSE'));

        if (attempt < maxAttempts && (retryCheck.retryable || isParseErr)) {
          await new Promise((r) =>
            setTimeout(r, Math.min(retryCheck.delayOverrideMs ?? 800, 2000))
          );
          continue;
        }
        break;
      }
    }
  }

  if (allModelsFailedQuota && lastErr) {
    const details = extractRealErrorDetails(lastErr);
    markGlobalUpstreamQuotaExhausted(details.retryAfterSeconds ?? 20);
  }

  throw lastErr instanceof Error ? lastErr : new Error('AI_INTERPRETATION_FAILED');
}


