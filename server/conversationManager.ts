/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content } from '@google/genai';
import {
  LowProfitMarginAlert,
  MULTI_ITEM_OR_BUNDLE_HINT,
  UnitEconomicsInput,
  UnitEconomicsResult,
  buildLowProfitMarginAlert,
  calculateUnitEconomics,
  parseUnitEconomicsPatchFromText,
} from '../src/core/nisab';
import { PersistedChatMessage } from './db';

export interface ConversationSummaryState {
  sessionId: string;
  summaryTextAr: string;
  pinnedAnchorFacts?: string[];
  keyFactsAndNumbers: string[];
  decisionsAndActions: string[];
  summarizedMessageCount: number;
  updatedAt: string;
}

const RECENT_VERBATIM_WINDOW = 10; // Keep latest 10 messages (5 turns) verbatim
const MAX_SINGLE_MESSAGE_CHARS = 2200;
const MAX_RECENT_HISTORY_CHARS = 9500;
const MAX_ANCHOR_ITEMS = 8;
const MAX_FACT_ITEMS = 14;
const MAX_DECISION_ITEMS = 10;
const MAX_SUMMARY_CHARS = 1800;

const ANCHOR_IDENTITY_PATTERNS: RegExp[] = [
  /(?:متجر|براند|مشروعي|نشاطي|أبيع\s*عبر|نبيع\s*عبر|منصة)[^.\n!؟]{2,95}/gi,
];

const FACT_EXTRACT_PATTERNS: RegExp[] = [
  /(?:سعر(?:\s+البيع)?|سعره|أبيعه\s*بـ?|تكلفة|تكلفته|شراء|تغليف|شحن|توصيل|عمولة|إعلان|تسويق|مبيعات|إيرادات|طلبات|هامش|صافي\s*الربح|مرتجعات|ميزانية|سيولة)[^.\n!؟]{0,80}\d+[^.\n!؟]{0,30}/gi,
  /(?:هدفي|المستهدف|نريد|أريد|قررت|اتفقنا|سنركز|الأولوية|لا\s*أستطيع|الحد\s*الأقصى|العملة)[^.\n،!؟]{4,90}/gi,
];

const DECISION_PATTERNS: RegExp[] = [
  /(?:\*\*الحل:\*\*|القرار|الخطوة\s*التالية|الإجراء\s*المطلوب|السعر\s*المقترح)[^.\n]{4,140}/gi,
  /(?:صافي\s*الربح|هامش\s*الربح|التكلفة\s*الإجمالية|نقطة\s*التعادل)[^.\n]{3,110}/gi,
];

function safeTruncate(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  // Slice safely without splitting UTF-16 surrogate pairs
  let slice = clean.slice(0, maxChars);
  const lastCode = slice.charCodeAt(slice.length - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    slice = slice.slice(0, -1);
  }
  return `${slice.trimEnd()}…`;
}

function extractCompactLine(text: string, maxLen = 140): string {
  const firstMeaningful = text
    .split(/\n+/)
    .map((line) => line.replace(/[*#`>-]+/g, ' ').replace(/\s+/g, ' ').trim())
    .find((line) => line.length >= 4);
  if (!firstMeaningful) return '';
  return safeTruncate(firstMeaningful, maxLen);
}

function dedupeCapped(items: string[], maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  // Iterate from newest backward so recent updates overwrite stale overflow, then restore chronological order
  for (let i = items.length - 1; i >= 0; i--) {
    const normalized = items[i].replace(/\s+/g, ' ').trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(normalized);
      if (out.length >= maxItems) break;
    }
  }
  return out.reverse();
}

function dedupePreserveEarliest(items: string[], maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const normalized = item.replace(/\s+/g, ' ').trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(normalized);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function extractHighlightsFromMessage(msg: PersistedChatMessage): {
  anchors: string[];
  facts: string[];
  decisions: string[];
} {
  const text = msg.content.trim();
  const anchors: string[] = [];
  const facts: string[] = [];
  const decisions: string[] = [];

  if (msg.role === 'user') {
    for (const pat of ANCHOR_IDENTITY_PATTERNS) {
      pat.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pat.exec(text)) !== null) {
        const candidate = m[0].replace(/\s+/g, ' ').trim();
        if (candidate.length >= 5) {
          anchors.push(safeTruncate(candidate, 140));
        }
        if (anchors.length >= 3) break;
      }
    }

    for (const pat of FACT_EXTRACT_PATTERNS) {
      pat.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pat.exec(text)) !== null) {
        const candidate = m[0].replace(/\s+/g, ' ').trim();
        if (candidate.length >= 6) {
          facts.push(safeTruncate(candidate, 140));
        }
        if (facts.length >= 4) break;
      }
    }
  } else {
    for (const pat of DECISION_PATTERNS) {
      pat.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pat.exec(text)) !== null) {
        const candidate = m[0].replace(/[*`]+/g, '').replace(/\s+/g, ' ').trim();
        if (candidate.length >= 6) {
          decisions.push(safeTruncate(candidate, 140));
        }
        if (decisions.length >= 3) break;
      }
    }
  }

  return { anchors, facts, decisions };
}

/**
 * Deterministically folds older conversation messages beyond the recent verbatim window
 * into a persistent rolling summary + preserved business facts & decisions (< 2ms, zero LLM cost).
 */
export function updateRollingConversationSummary(params: {
  sessionId: string;
  allMessages: PersistedChatMessage[];
  priorSummary: ConversationSummaryState | null;
  recentWindowSize?: number;
}): {
  summaryState: ConversationSummaryState;
  recentMessages: PersistedChatMessage[];
} {
  const { sessionId, allMessages, priorSummary, recentWindowSize = RECENT_VERBATIM_WINDOW } = params;

  const validMessages = allMessages.filter(
    (m) => typeof m.content === 'string' && m.content.trim().length > 0
  );

  if (validMessages.length <= recentWindowSize) {
    return {
      summaryState:
        priorSummary ?? {
          sessionId,
          summaryTextAr: '',
          pinnedAnchorFacts: [],
          keyFactsAndNumbers: [],
          decisionsAndActions: [],
          summarizedMessageCount: 0,
          updatedAt: new Date().toISOString(),
        },
      recentMessages: validMessages,
    };
  }

  const cutoffIndex = validMessages.length - recentWindowSize;
  const olderMessages = validMessages.slice(0, cutoffIndex);
  const recentMessages = validMessages.slice(cutoffIndex);

  const collectedAnchors = [...(priorSummary?.pinnedAnchorFacts ?? [])];
  const collectedFacts = [...(priorSummary?.keyFactsAndNumbers ?? [])];
  const collectedDecisions = [...(priorSummary?.decisionsAndActions ?? [])];
  const summaryLines = priorSummary?.summaryTextAr
    ? priorSummary.summaryTextAr.split('\n').filter((l) => l.trim().length > 0)
    : [];

  // Note: because db.ts caps chatMessages at 100, start from any newly overflowed tail segment safely
  const alreadyCounted = Math.min(priorSummary?.summarizedMessageCount ?? 0, olderMessages.length);
  const newlyOverflowed = olderMessages.slice(alreadyCounted);

  for (const msg of newlyOverflowed) {
    const { anchors, facts, decisions } = extractHighlightsFromMessage(msg);
    collectedAnchors.push(...anchors);
    collectedFacts.push(...facts);
    collectedDecisions.push(...decisions);

    const compact = extractCompactLine(msg.content, 115);
    if (compact) {
      const speaker = msg.role === 'user' ? 'التاجر' : 'نِصاب';
      summaryLines.push(`- ${speaker}: ${compact}`);
    }
  }

  // Keep summary compact while preserving the latest context
  let summaryText = summaryLines.slice(-12).join('\n');
  if (summaryText.length > MAX_SUMMARY_CHARS) {
    summaryText = summaryText.slice(summaryText.length - MAX_SUMMARY_CHARS);
    const firstNewline = summaryText.indexOf('\n');
    if (firstNewline > 0 && firstNewline < 160) {
      summaryText = summaryText.slice(firstNewline + 1);
    }
  }

  const nextSummary: ConversationSummaryState = {
    sessionId,
    summaryTextAr: summaryText.trim(),
    pinnedAnchorFacts: dedupePreserveEarliest(collectedAnchors, MAX_ANCHOR_ITEMS),
    keyFactsAndNumbers: dedupeCapped(collectedFacts, MAX_FACT_ITEMS),
    decisionsAndActions: dedupeCapped(collectedDecisions, MAX_DECISION_ITEMS),
    summarizedMessageCount: olderMessages.length,
    updatedAt: new Date().toISOString(),
  };

  return {
    summaryState: nextSummary,
    recentMessages,
  };
}

/**
 * Ensures Gemini `Content[]` strictly alternates user/model, respects character/token bounds,
 * and ends with the current user turn.
 */
export function buildBoundedGeminiContents(params: {
  recentMessages: PersistedChatMessage[];
  currentUserText: string;
}): Content[] {
  const { recentMessages, currentUserText } = params;

  // Enforce char budget from newest backward
  const selectedReversed: Array<{ role: 'user' | 'model'; text: string }> = [];
  let charBudget = currentUserText.length;

  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const msg = recentMessages[i];
    const trimmed = safeTruncate(msg.content, MAX_SINGLE_MESSAGE_CHARS);
    if (!trimmed) continue;
    if (charBudget + trimmed.length > MAX_RECENT_HISTORY_CHARS && selectedReversed.length >= 2) {
      break;
    }
    selectedReversed.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      text: trimmed,
    });
    charBudget += trimmed.length;
  }

  const chronological = selectedReversed.reverse();
  const normalized: Content[] = [];

  for (const item of chronological) {
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === item.role) {
      // Merge consecutive same-role messages to guarantee valid Gemini turn alternation
      const prevText = prev.parts?.[0]?.text ?? '';
      prev.parts = [{ text: `${prevText}\n${item.text}`.trim() }];
    } else {
      normalized.push({
        role: item.role,
        parts: [{ text: item.text }],
      });
    }
  }

  // Gemini conversations should start with 'user' if non-empty
  if (normalized.length > 0 && normalized[0].role === 'model') {
    normalized.shift();
  }

  // Append current user turn (merge only if trailing role was somehow 'user')
  const last = normalized[normalized.length - 1];
  if (last && last.role === 'user') {
    const prevText = last.parts?.[0]?.text ?? '';
    last.parts = [{ text: `${prevText}\n${currentUserText}`.trim() }];
  } else {
    normalized.push({
      role: 'user',
      parts: [{ text: currentUserText }],
    });
  }

  return normalized;
}

/**
 * Emergency compaction used when Gemini returns a context-length / invalid-history 400 error.
 * Keeps at most the latest 2 prior turns + current user message.
 */
export function compactContentsForRetry(contents: Content[]): Content[] {
  if (contents.length <= 3) return contents;
  const tail = contents.slice(-3);
  if (tail[0]?.role === 'model') {
    return tail.slice(1);
  }
  return tail;
}

export function formatConversationMemoryBlock(
  summary: ConversationSummaryState | null
): Record<string, unknown> | undefined {
  if (
    !summary ||
    (summary.summarizedMessageCount === 0 &&
      (summary.pinnedAnchorFacts?.length ?? 0) === 0 &&
      summary.keyFactsAndNumbers.length === 0 &&
      summary.decisionsAndActions.length === 0)
  ) {
    return undefined;
  }

  return {
    olderTurnsCount: summary.summarizedMessageCount,
    ...(summary.pinnedAnchorFacts && summary.pinnedAnchorFacts.length > 0
      ? { pinnedMerchantFacts: summary.pinnedAnchorFacts }
      : {}),
    ...(summary.keyFactsAndNumbers.length > 0
      ? { preservedFactsAndNumbers: summary.keyFactsAndNumbers }
      : {}),
    ...(summary.decisionsAndActions.length > 0
      ? { preservedDecisionsAndCalculations: summary.decisionsAndActions }
      : {}),
    ...(summary.summaryTextAr ? { earlierConversationDigest: summary.summaryTextAr } : {}),
  };
}

export interface TurnPrecalculatedUnitEconomics {
  input: UnitEconomicsInput;
  result: UnitEconomicsResult;
  lowProfitMarginAlert: LowProfitMarginAlert | null;
  isTurnSpecificCalculation: boolean;
}

/**
 * Deterministically precomputes verified unit economics on turns with explicit product/cost numbers
 * or direct follow-up scenario adjustments, avoiding an extra LLM function-calling round-trip.
 */
export function extractTurnUnitEconomicsResult(params: {
  userText: string;
  allMessages: PersistedChatMessage[];
}): TurnPrecalculatedUnitEconomics | null {
  const { userText, allMessages } = params;
  if (MULTI_ITEM_OR_BUNDLE_HINT.test(userText)) {
    return null;
  }

  const currentPatch = parseUnitEconomicsPatchFromText(userText);
  const patchKeys = Object.keys(currentPatch);
  if (patchKeys.length === 0) {
    return null;
  }

  const createEmptyInput = (): UnitEconomicsInput => ({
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
    monthlyFixedOpexSar: null,
    targetContributionMarginPercent: 25,
  });

  let merged = createEmptyInput();
  const isFreshStandaloneProduct =
    currentPatch.sellingPriceSar !== undefined && currentPatch.productCostSar !== undefined;

  if (!isFreshStandaloneProduct) {
    for (const msg of allMessages) {
      if (msg.role !== 'user') continue;
      const msgPatch = parseUnitEconomicsPatchFromText(msg.content);
      if (msgPatch.sellingPriceSar !== undefined && msgPatch.productCostSar !== undefined) {
        merged = createEmptyInput();
      }
      Object.assign(merged, msgPatch);
    }
  }

  Object.assign(merged, currentPatch);

  if (
    typeof merged.sellingPriceSar !== 'number' ||
    merged.sellingPriceSar <= 0 ||
    typeof merged.productCostSar !== 'number' ||
    merged.productCostSar < 0
  ) {
    return null;
  }

  const result = calculateUnitEconomics(merged);
  if (result.status === 'insufficient_data' || result.status === 'invalid_input') {
    return null;
  }

  return {
    input: merged,
    result,
    lowProfitMarginAlert: buildLowProfitMarginAlert(result),
    isTurnSpecificCalculation: true,
  };
}
