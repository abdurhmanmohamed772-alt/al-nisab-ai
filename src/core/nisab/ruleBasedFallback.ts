/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { generateWizardStepObservation, WizardStepObservation } from './conversationalDiagnostic';
import { SUPPORTED_CURRENCIES } from './dataIntegrity';
import {
  buildLowProfitMarginAlert,
  calculateUnitEconomics,
  UnitEconomicsInput,
  UnitEconomicsResult,
} from './financialCalculator';
import { deriveUnitEconomicsFromAnswers } from './report';
import {
  DataIntegrityReport,
  LowProfitMarginAlert,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  SupportedCurrencyCode,
} from './types';

export const RULE_BASED_FALLBACK_BADGE_AR = 'تحليل برمجي بديل (دون ذكاء اصطناعي)';
export const RULE_BASED_CHAT_BADGE_AR = 'إرشاد برمجي بديل (دون ذكاء اصطناعي)';

export interface DeterministicCostDriverItem {
  key: string;
  labelAr: string;
  amountSar: number;
  shareOfPricePercent: number | null;
  shareOfTotalCostPercent: number | null;
}

export interface DeterministicFallbackProblem {
  problem: string;
  impact: string;
  solution: string;
  tool: string | null;
}

export interface DeterministicDashboardFallback {
  badgeAr: string;
  maturity_score: number | null;
  currencyCode: string;
  currencySymbolAr: string;
  summaryHeadlineAr: string;
  costDrivers: DeterministicCostDriverItem[];
  lowMarginExplanationAr: string | null;
  recommendedSellingPriceSar: number | null;
  problems: DeterministicFallbackProblem[];
  follow_up_question: string | null;
}

export interface DeterministicWizardFallback {
  badgeAr: string;
  observation: WizardStepObservation;
  integrityHintAr: string | null;
}

export interface DeterministicChatFallback {
  badgeAr: string;
  titleAr: string;
  summaryAr: string;
  currencySymbolAr: string;
  unitEconomics: UnitEconomicsResult | null;
  lowMarginAlert: LowProfitMarginAlert | null;
  costDrivers: DeterministicCostDriverItem[];
  recommendationsAr: string[];
  disclaimerAr: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function resolveCurrencySymbol(currencyCode: string | null | undefined): {
  code: string;
  symbolAr: string;
} {
  const code = (currencyCode || 'SAR').toUpperCase();
  const entry = SUPPORTED_CURRENCIES[code as SupportedCurrencyCode];
  return {
    code,
    symbolAr: entry?.symbolAr ?? code,
  };
}

function normalizeArabicDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[٫]/g, '.')
    .replace(/[،]/g, ',');
}

function extractFirstNumberAfterPatterns(text: string, patterns: RegExp[]): number | null {
  for (const pat of patterns) {
    pat.lastIndex = 0;
    const match = pat.exec(text);
    if (match && match[1]) {
      const cleaned = match[1].replace(/,/g, '');
      const num = Number(cleaned);
      if (Number.isFinite(num) && num >= 0) {
        return num;
      }
    }
  }
  return null;
}

export const MULTI_ITEM_OR_BUNDLE_HINT =
  /(?:باقة|مقارنة\s+بين|منتج(?:ين|ان)|منتجين|المنتج\s*(?:الأول|الثاني)|أكثر\s+من\s+منتج|منتجات\s+مختلفة|سعرين)/i;

/**
 * Deterministically extracts explicit Arabic/numeric unit economics fields from a user message.
 * Never invents or defaults missing fields to 0.
 */
export function parseUnitEconomicsPatchFromText(rawText: string): Partial<UnitEconomicsInput> {
  const text = normalizeArabicDigits(rawText);
  const patch: Partial<UnitEconomicsInput> = {};

  const sellingPrice = extractFirstNumberAfterPatterns(text, [
    /(?:سعر(?:\s+البيع)?(?:\s+الحالي)?|سعره|أبيعه\s*بـ?|نبيعه\s*بـ?|ابيعه\s*بـ?|رفع(?:ت|نا)?\s*السعر\s*(?:إلى|الى|لـ?)?|خفض(?:ت|نا)?\s*السعر\s*(?:إلى|الى|لـ?)?)\s*(?:هو\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)/i,
  ]);
  if (sellingPrice !== null && sellingPrice > 0) {
    patch.sellingPriceSar = sellingPrice;
  }

  const productCost = extractFirstNumberAfterPatterns(text, [
    /(?:تكلفة\s*(?:الشراء|المنتج|البضاعة|التصنيع|القطعة)|تكلفته(?:\s*الأساسية)?|شراء\s*المنتج|شراؤه|يكلفني\s*(?:شراء)?|شراؤها)\s*(?:هو\s*|هي\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)/i,
  ]);
  if (productCost !== null) {
    patch.productCostSar = productCost;
  }

  const packaging = extractFirstNumberAfterPatterns(text, [
    /(?:التغليف|تكلفة\s*التغليف|تغليف(?:\s+الطلب)?)\s*(?:هو\s*|هي\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)/i,
  ]);
  if (packaging !== null) {
    patch.packagingCostSar = packaging;
  }

  const shipping = extractFirstNumberAfterPatterns(text, [
    /(?:الشحن|تكلفة\s*الشحن|توصيل|التوصيل|شحن(?:\s+الطلب)?)\s*(?:إلى\s*|الى\s*|لـ?\s*|هو\s*|هي\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)/i,
  ]);
  if (shipping !== null) {
    patch.shippingCostSar = shipping;
  }

  const paymentPct = extractFirstNumberAfterPatterns(text, [
    /(?:عمولة\s*(?:بوابة\s*)?(?:الدفع|تابي|تمارا|مدى|فيزا)|رسوم\s*(?:بوابة\s*)?الدفع|بوابة\s*الدفع)\s*(?:هي\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)\s*%/i,
  ]);
  if (paymentPct !== null && paymentPct <= 25) {
    patch.paymentFeePercent = paymentPct;
    const fixedAfterPlus = extractFirstNumberAfterPatterns(text, [
      /(?:بوابة\s*الدفع|عمولة|رسوم)[^\n]{0,45}%\s*\+\s*(\d+(?:\.\d+)?)/i,
    ]);
    if (fixedAfterPlus !== null) {
      patch.paymentFixedFeeSar = fixedAfterPlus;
    }
  }

  const adCost = extractFirstNumberAfterPatterns(text, [
    /(?:تكلفة\s*(?:الإعلان|الاعلان|الاستحواذ)|CPA|إعلان(?:\s+الطلب)?|تسويق\s*لكل\s*طلب)\s*(?:هو\s*|هي\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)/i,
  ]);
  if (adCost !== null) {
    patch.adCostPerSaleSar = adCost;
  }

  const returnRate = extractFirstNumberAfterPatterns(text, [
    /(?:نسبة\s*المرتجعات|المرتجعات)\s*(?:هي\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)\s*%/i,
  ]);
  if (returnRate !== null && returnRate < 100) {
    patch.returnRatePercent = returnRate;
  }

  const returnHandling = extractFirstNumberAfterPatterns(text, [
    /(?:تكلفة\s*المرتجع|خسارة\s*المرتجع|معالجة\s*المرتجع)\s*(?:الواحد\s*)?(?:هي\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)/i,
  ]);
  if (returnHandling !== null) {
    patch.returnHandlingCostPerReturnSar = returnHandling;
  }

  const fixedOpex = extractFirstNumberAfterPatterns(text, [
    /(?:المصاريف\s*(?:التشغيلية\s*)?الثابتة(?:\s*الشهرية)?|مصاريف\s*ثابتة(?:\s*شهرية)?|التكاليف\s*الثابتة)\s*(?:هي\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)/i,
  ]);
  if (fixedOpex !== null) {
    patch.monthlyFixedOpexSar = fixedOpex;
  }

  const targetMargin = extractFirstNumberAfterPatterns(text, [
    /(?:هدفي|الهدف|هامش(?:\s+الربح)?\s*المستهدف|الهامش\s*المستهدف)\s*(?:هو\s*|بـ?\s*|[:=]|\s)*(\d+(?:\.\d+)?)\s*%/i,
  ]);
  if (targetMargin !== null && targetMargin > 0 && targetMargin < 95) {
    patch.targetContributionMarginPercent = targetMargin;
  }

  return patch;
}

/**
 * Computes sorted variable cost drivers from a verified UnitEconomicsResult.
 * Ignores null/absent optional costs rather than assuming 0.
 */
export function buildCostDriversFromUnitEconomics(
  unitEconomics: UnitEconomicsResult | null | undefined
): DeterministicCostDriverItem[] {
  if (!unitEconomics) return [];
  const sellingPrice = unitEconomics.profitability.sellingPriceSar;
  const totalCost = unitEconomics.costBreakdown.totalVariableCostPerUnitSar;

  const candidates: Array<{ key: string; labelAr: string; val: number | null }> = [
    { key: 'productCostSar', labelAr: 'تكلفة شراء/تصنيع المنتج', val: unitEconomics.costBreakdown.productCostSar },
    { key: 'shippingCostSar', labelAr: 'تكلفة الشحن والتوصيل', val: unitEconomics.costBreakdown.shippingCostSar },
    { key: 'adCostPerSaleSar', labelAr: 'تكلفة الإعلان للطلب', val: unitEconomics.costBreakdown.adCostPerSaleSar },
    { key: 'packagingCostSar', labelAr: 'تكلفة التغليف والتجهيز', val: unitEconomics.costBreakdown.packagingCostSar },
    { key: 'paymentFeeAmountSar', labelAr: 'عمولة بوابة الدفع', val: unitEconomics.costBreakdown.paymentFeeAmountSar },
    { key: 'expectedReturnCostPerSaleSar', labelAr: 'مخصص المرتجعات المتوقع', val: unitEconomics.costBreakdown.expectedReturnCostPerSaleSar },
    { key: 'otherCostsSar', labelAr: 'تكاليف تشغيلية أخرى للطلب', val: unitEconomics.costBreakdown.otherCostsSar },
  ];

  const items: DeterministicCostDriverItem[] = [];
  for (const c of candidates) {
    if (typeof c.val === 'number' && Number.isFinite(c.val) && c.val > 0) {
      items.push({
        key: c.key,
        labelAr: c.labelAr,
        amountSar: round2(c.val),
        shareOfPricePercent:
          typeof sellingPrice === 'number' && sellingPrice > 0
            ? round2((c.val / sellingPrice) * 100)
            : null,
        shareOfTotalCostPercent:
          typeof totalCost === 'number' && totalCost > 0
            ? round2((c.val / totalCost) * 100)
            : null,
      });
    }
  }

  return items.sort((a, b) => b.amountSar - a.amountSar);
}

/**
 * Generates deterministic rule-based Arabic recommendations and cost-driver explanations
 * when Gemini quota is exhausted or unavailable — NEVER fabricates AI text.
 */
export function buildDeterministicDashboardFallback(params: {
  answers: NisabDiagnosticAnswers;
  analysis: NisabAnalysisResult;
  unitEconomics?: UnitEconomicsResult | null;
}): DeterministicDashboardFallback {
  const { answers, analysis } = params;
  const resolvedUnit =
    params.unitEconomics ?? calculateUnitEconomics(deriveUnitEconomicsFromAnswers(answers));
  const { code, symbolAr } = resolveCurrencySymbol(
    resolvedUnit?.currencyCode ??
      analysis.integrityReport?.currencyCode ??
      answers.currencyCode ??
      answers.q1BusinessProfile.currencyCode
  );

  const evalResult = analysis.evaluationResult;
  const isScoreBlocked =
    Boolean(analysis.integrityReport?.hasBlockingIssues) ||
    !analysis.financialSnapshot.hasSufficientFinancialData ||
    (evalResult ? evalResult.evaluationStatus === 'insufficient_data' || evalResult.finalScore === null : false);

  const maturityScore = isScoreBlocked
    ? null
    : (evalResult?.finalScore ?? analysis.maturityScore.totalScore);

  const costDrivers = buildCostDriversFromUnitEconomics(resolvedUnit);
  const lowMarginAlert = buildLowProfitMarginAlert(resolvedUnit);

  const problems: DeterministicFallbackProblem[] = [];

  if (
    resolvedUnit.status === 'complete' ||
    resolvedUnit.status === 'partial_without_returns'
  ) {
    const netProfit = resolvedUnit.profitability.contributionMarginPerUnitSar ?? 0;
    const marginPct = resolvedUnit.profitability.contributionMarginPercent ?? 0;
    const topDriver = costDrivers[0];
    const targetPrice = resolvedUnit.targetPricing.recommendedSellingPriceSar;
    const targetPct = resolvedUnit.targetPricing.targetMarginPercent ?? 25;

    if (lowMarginAlert) {
      problems.push({
        problem: lowMarginAlert.titleAr,
        impact: lowMarginAlert.explanationAr,
        solution:
          targetPrice !== null && !lowMarginAlert.recommendedActionAr.includes(String(targetPrice))
            ? `${lowMarginAlert.recommendedActionAr} السعر المقترح لتحقيق هامش ${targetPct}% هو ${targetPrice} ${symbolAr}.`.trim()
            : lowMarginAlert.recommendedActionAr,
        tool: analysis.recommendedTools[0]?.nameAr ?? null,
      });
    } else if (topDriver) {
      problems.push({
        problem: `أكبر محرك للتكلفة في الطلب الواحد: ${topDriver.labelAr}`,
        impact: `يمثل ${topDriver.amountSar} ${symbolAr}${
          topDriver.shareOfPricePercent !== null ? ` (${topDriver.shareOfPricePercent}% من سعر البيع)` : ''
        }، فيما يبلغ صافي الربح الحالي للطلب ${netProfit} ${symbolAr} (${marginPct}%).`,
        solution:
          'حافظ على مراجعة عقود الموردين وشركات الشحن ومراقبة بنود التكلفة المفقودة قبل رفع ميزانية الإعلانات.',
        tool: analysis.recommendedTools[0]?.nameAr ?? null,
      });
    }
  }

  for (const p of analysis.topTwoProblems) {
    if (problems.length >= 2) break;
    if (problems.some((existing) => existing.problem === p.titleAr)) continue;
    problems.push({
      problem: p.titleAr,
      impact: p.businessImpactAr,
      solution: p.solutionSummaryAr || p.solutionStepsAr[0] || p.expectedFixOutcomeAr,
      tool: analysis.recommendedTools[problems.length]?.nameAr ?? analysis.recommendedTools[0]?.nameAr ?? null,
    });
  }

  let summaryHeadlineAr = 'تحليل مالي برمجي مبني على قواعد نِصاب الحسابية وأرقامك الموثقة.';
  if (resolvedUnit.status === 'invalid_input' || resolvedUnit.status === 'paused_pending_confirmation') {
    summaryHeadlineAr =
      resolvedUnit.pausedReasonAr ?? 'توجد مدخلات تتطلب مراجعتك وتصحيحها في الحاسبة.';
  } else if (lowMarginAlert) {
    summaryHeadlineAr = `هامش الربح الحالي للطلب (${resolvedUnit.profitability.contributionMarginPercent}%) أقل من المستهدف (${resolvedUnit.targetPricing.targetMarginPercent}%).`;
  } else if (
    (resolvedUnit.status === 'complete' || resolvedUnit.status === 'partial_without_returns') &&
    resolvedUnit.profitability.contributionMarginPerUnitSar !== null
  ) {
    summaryHeadlineAr = `صافي الربح المحسوب للطلب هو ${resolvedUnit.profitability.contributionMarginPerUnitSar} ${symbolAr} بهامش ${resolvedUnit.profitability.contributionMarginPercent}%.`;
  }

  const firstMissing =
    resolvedUnit.missingRequiredFields[0] ??
    analysis.financialSnapshot.missingData[0]?.labelAr ??
    resolvedUnit.missingOptionalFields[0] ??
    null;

  const followUp = firstMissing
    ? `ما القيمة الفعلية لبند «${firstMissing}» لإدخالها في المعادلة المالية دون افتراض؟`
    : null;

  return {
    badgeAr: RULE_BASED_FALLBACK_BADGE_AR,
    maturity_score: maturityScore,
    currencyCode: code,
    currencySymbolAr: symbolAr,
    summaryHeadlineAr,
    costDrivers,
    lowMarginExplanationAr: lowMarginAlert?.explanationAr ?? null,
    recommendedSellingPriceSar: resolvedUnit.targetPricing.recommendedSellingPriceSar,
    problems,
    follow_up_question: followUp,
  };
}

/**
 * Deterministic wizard step guidance used alongside manual retry when Gemini is unavailable.
 */
export function buildDeterministicWizardFallback(params: {
  stepIndex: number;
  answers: NisabDiagnosticAnswers;
  integrity?: DataIntegrityReport | null;
}): DeterministicWizardFallback {
  const observation = generateWizardStepObservation(params.stepIndex, params.answers);
  const firstPending = params.integrity?.pendingClarifications?.[0];
  return {
    badgeAr: RULE_BASED_FALLBACK_BADGE_AR,
    observation,
    integrityHintAr: firstPending ? firstPending.issueExplanationAr : null,
  };
}

/**
 * Deterministic Arabic guidance for ChatWorkspace when AI quota/service fails.
 * Calculates unit economics locally if numeric fields exist in the failed prompt,
 * or surfaces verified store cost drivers and rule-based action items.
 */
export function buildDeterministicChatFallback(params: {
  userMessage?: string | null;
  historyMessages?: Array<{ role: 'user' | 'assistant'; content: string }>;
  answers: NisabDiagnosticAnswers | null;
  analysis: NisabAnalysisResult | null;
}): DeterministicChatFallback {
  const { userMessage, historyMessages = [], answers, analysis } = params;
  const rawPrompt = (userMessage ?? '').trim();

  const emptyBase = (): UnitEconomicsInput => ({
    currencyCode:
      answers?.currencyCode ?? answers?.q1BusinessProfile.currencyCode ?? 'SAR',
    sellingPriceSar: null,
    productCostSar: null,
    packagingCostSar: null,
    shippingCostSar: null,
    paymentFeePercent: null,
    paymentFixedFeeSar: null,
    adCostPerSaleSar: null,
    otherCostsSar: null,
    returnRatePercent: null,
    returnHandlingCostPerReturnSar: null,
    monthlyFixedOpexSar: answers?.q4OperatingExpenses.monthlyFixedOpexSar ?? null,
    targetContributionMarginPercent: 25,
  });

  let unitResult: UnitEconomicsResult | null = null;
  const canParsePrompt = rawPrompt.length > 0 && !MULTI_ITEM_OR_BUNDLE_HINT.test(rawPrompt);

  if (canParsePrompt) {
    const currentPatch = parseUnitEconomicsPatchFromText(rawPrompt);
    if (Object.keys(currentPatch).length > 0) {
      let merged = emptyBase();
      const isFresh =
        currentPatch.sellingPriceSar !== undefined && currentPatch.productCostSar !== undefined;
      if (!isFresh) {
        if (answers) {
          const fromAnswers = deriveUnitEconomicsFromAnswers(answers);
          merged = { ...merged, ...fromAnswers };
        }
        for (const m of historyMessages) {
          if (m.role !== 'user') continue;
          const p = parseUnitEconomicsPatchFromText(m.content);
          if (p.sellingPriceSar !== undefined && p.productCostSar !== undefined) {
            merged = emptyBase();
          }
          Object.assign(merged, p);
        }
      }
      Object.assign(merged, currentPatch);
      if (
        typeof merged.sellingPriceSar === 'number' &&
        merged.sellingPriceSar > 0 &&
        typeof merged.productCostSar === 'number' &&
        merged.productCostSar >= 0
      ) {
        unitResult = calculateUnitEconomics(merged);
      }
    }
  }

  if (!unitResult && answers) {
    const derived = deriveUnitEconomicsFromAnswers(answers);
    if (
      typeof derived.sellingPriceSar === 'number' &&
      derived.sellingPriceSar > 0 &&
      typeof derived.productCostSar === 'number' &&
      derived.productCostSar >= 0
    ) {
      unitResult = calculateUnitEconomics(derived);
    }
  }

  const { symbolAr } = resolveCurrencySymbol(
    unitResult?.currencyCode ??
      analysis?.integrityReport?.currencyCode ??
      answers?.currencyCode ??
      answers?.q1BusinessProfile.currencyCode
  );

  const costDrivers = buildCostDriversFromUnitEconomics(unitResult);
  const lowMarginAlert = buildLowProfitMarginAlert(unitResult);
  const recommendationsAr: string[] = [];

  if (lowMarginAlert) {
    recommendationsAr.push(lowMarginAlert.recommendedActionAr);
    if (costDrivers[0]) {
      recommendationsAr.push(
        `أكبر بند تكلفة في الطلب هو «${costDrivers[0].labelAr}» بقيمة ${costDrivers[0].amountSar} ${symbolAr}${
          costDrivers[0].shareOfPricePercent !== null
            ? ` (${costDrivers[0].shareOfPricePercent}% من سعر البيع)`
            : ''
        }.`
      );
    }
  } else if (analysis?.topTwoProblems?.length) {
    for (const p of analysis.topTwoProblems.slice(0, 2)) {
      recommendationsAr.push(`${p.titleAr}: ${p.solutionSummaryAr}`);
    }
  } else {
    recommendationsAr.push(
      'احسب التكلفة الكاملة للطلب (الشراء + التغليف + الشحن + عمولة الدفع + الإعلان والمرتجعات) قبل اعتماد سعر البيع.'
    );
    recommendationsAr.push(
      'استخدم «حاسبة اقتصاديات الوحدة» في لوحة النتائج للحصول على صافي الربح والسعر المقترح فوراً دون ذكاء اصطناعي.'
    );
  }

  let titleAr = 'ملخص مالي برمجي سريع لحين عودة الذكاء الاصطناعي';
  let summaryAr =
    'تعذّر الحصول على صياغة الذكاء الاصطناعي مؤقتاً، لكن محرك الحسابات البرمجي في نِصاب يعمل بالكامل.';

  if (
    unitResult &&
    (unitResult.status === 'complete' || unitResult.status === 'partial_without_returns')
  ) {
    const netProfit = unitResult.profitability.contributionMarginPerUnitSar;
    const margin = unitResult.profitability.contributionMarginPercent;
    const recPrice = unitResult.targetPricing.recommendedSellingPriceSar;
    const targetPct = unitResult.targetPricing.targetMarginPercent ?? 25;
    titleAr = lowMarginAlert
      ? 'تنبيه هامش منخفض محسوب محلياً'
      : 'حساب فوري لاقتصاديات الطلب (دون ذكاء اصطناعي)';
    summaryAr = `سعر البيع: ${unitResult.profitability.sellingPriceSar} ${symbolAr} | إجمالي التكلفة المعروفة للطلب: ${unitResult.costBreakdown.totalVariableCostPerUnitSar} ${symbolAr} | صافي الربح للطلب: ${netProfit} ${symbolAr} (${margin}%).${
      recPrice !== null
        ? ` السعر المقترح لبلوغ هامش ${targetPct}% هو ${recPrice} ${symbolAr}.`
        : ''
    }`;
  } else if (unitResult?.pausedReasonAr) {
    summaryAr = unitResult.pausedReasonAr;
  } else if (analysis?.topTwoProblems?.[0]) {
    summaryAr = `بناءً على بيانات متجرك المحفوظة: أكبر أولوية حالياً هي «${analysis.topTwoProblems[0].titleAr}» — ${analysis.topTwoProblems[0].businessImpactAr}`;
  }

  return {
    badgeAr: RULE_BASED_CHAT_BADGE_AR,
    titleAr,
    summaryAr,
    currencySymbolAr: symbolAr,
    unitEconomics: unitResult,
    lowMarginAlert,
    costDrivers,
    recommendationsAr,
    disclaimerAr:
      'هذا إرشاد برمجي محسوب محلياً وفق قواعد نِصاب المالية الثابتة، وليس رداً مولّداً بالذكاء الاصطناعي.',
  };
}
