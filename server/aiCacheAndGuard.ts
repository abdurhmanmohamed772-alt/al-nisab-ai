/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
  createdAtMs: number;
}

const MAX_CACHE_ENTRIES = 300;
const aiResponseCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function canonicalizeForHash(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeForHash);
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  const out: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    const val = obj[key];
    if (val !== undefined) {
      out[key] = canonicalizeForHash(val);
    }
  }
  return out;
}

export function buildAiCacheKey(namespace: string, payload: unknown): string {
  const canonicalJson = JSON.stringify(canonicalizeForHash(payload));
  const digest = crypto.createHash('sha256').update(canonicalJson).digest('hex');
  return `${namespace}:${digest}`;
}

export function getCachedAiResponse<T>(key: string, now = Date.now()): T | null {
  const entry = aiResponseCache.get(key);
  if (!entry) return null;
  if (now >= entry.expiresAtMs) {
    aiResponseCache.delete(key);
    return null;
  }
  // Refresh LRU recency
  aiResponseCache.delete(key);
  aiResponseCache.set(key, entry);
  return entry.value as T;
}

export function setCachedAiResponse<T>(
  key: string,
  value: T,
  ttlMs: number,
  now = Date.now()
): void {
  if (ttlMs <= 0) return;
  if (aiResponseCache.has(key)) {
    aiResponseCache.delete(key);
  } else if (aiResponseCache.size >= MAX_CACHE_ENTRIES) {
    // Evict expired first, otherwise oldest inserted/used entry
    for (const [k, v] of aiResponseCache.entries()) {
      if (now >= v.expiresAtMs) {
        aiResponseCache.delete(k);
      }
    }
    while (aiResponseCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = aiResponseCache.keys().next().value;
      if (!oldestKey) break;
      aiResponseCache.delete(oldestKey);
    }
  }
  aiResponseCache.set(key, {
    value,
    createdAtMs: now,
    expiresAtMs: now + ttlMs,
  });
}

// Global shared-key RPM ceiling & upstream 429 circuit breaker
const parsedGlobalRpm = Number(process.env.GEMINI_GLOBAL_RPM_LIMIT);
const GLOBAL_RPM_LIMIT =
  Number.isFinite(parsedGlobalRpm) && parsedGlobalRpm >= 2 && parsedGlobalRpm <= 1000
    ? Math.floor(parsedGlobalRpm)
    : 120;
const GLOBAL_10S_BURST_LIMIT = Math.max(30, Math.ceil(GLOBAL_RPM_LIMIT / 3));

const globalUpstreamTimestamps: number[] = [];
let globalQuotaCooldownUntilMs = 0;

export function isGlobalQuotaCircuitOpen(now = Date.now()): {
  open: boolean;
  retryAfterSeconds?: number;
} {
  if (now < globalQuotaCooldownUntilMs) {
    return {
      open: true,
      retryAfterSeconds: Math.max(1, Math.ceil((globalQuotaCooldownUntilMs - now) / 1000)),
    };
  }
  return { open: false };
}

export function markGlobalUpstreamQuotaExhausted(retryAfterSeconds = 15): void {
  const clampedSecs = Math.min(Math.max(Math.ceil(retryAfterSeconds), 5), 25);
  globalQuotaCooldownUntilMs = Math.max(
    globalQuotaCooldownUntilMs,
    Date.now() + clampedSecs * 1000
  );
}

/**
 * Tracks upstream Gemini calls against runaway loop guards without artificially throttling legitimate requests.
 * Cache hits and deduplicated joins do NOT consume global budget.
 */
export function assertAndConsumeGlobalAiBudget(now = Date.now()): void {
  const circuit = isGlobalQuotaCircuitOpen(now);
  if (circuit.open) {
    throw Object.assign(
      new Error(
        'وصلت الخدمة مؤقتاً للحد الأقصى للطلبات المتاحة حالياً على جميع النماذج. تم الحفاظ على بياناتك، يرجى المحاولة بعد لحظات.'
      ),
      {
        status: 429,
        code: 'RESOURCE_EXHAUSTED',
        retryAfterSeconds: circuit.retryAfterSeconds ?? 15,
        isGlobalCircuitOpen: true,
      }
    );
  }

  const minuteCutoff = now - 60_000;
  while (globalUpstreamTimestamps.length > 0 && globalUpstreamTimestamps[0] <= minuteCutoff) {
    globalUpstreamTimestamps.shift();
  }

  const burstCutoff = now - 10_000;
  let burstCount = 0;
  for (let i = globalUpstreamTimestamps.length - 1; i >= 0; i--) {
    if (globalUpstreamTimestamps[i] > burstCutoff) {
      burstCount++;
    } else {
      break;
    }
  }

  if (burstCount >= GLOBAL_10S_BURST_LIMIT || globalUpstreamTimestamps.length >= GLOBAL_RPM_LIMIT) {
    const oldestRelevant = globalUpstreamTimestamps[0] ?? now;
    const retryAfter = Math.min(
      Math.max(Math.ceil((oldestRelevant + 60_000 - now) / 1000), 5),
      30
    );
    throw Object.assign(
      new Error(
        'تم الوصول مؤقتاً للحد الأقصى لعدد الطلبات المتزامنة. يرجى الانتظار لحظات ثم إعادة المحاولة.'
      ),
      {
        status: 429,
        code: 'RESOURCE_EXHAUSTED',
        retryAfterSeconds: retryAfter,
        isGlobalRpmGuard: true,
      }
    );
  }

  globalUpstreamTimestamps.push(now);
}

export interface CachedDedupAiOutcome<T> {
  value: T;
  cached: boolean;
  deduplicated: boolean;
}

/**
 * Serves identical cached AI responses instantaneously (<1ms, 0 Gemini calls),
 * coalesces identical concurrent in-flight requests into 1 upstream call,
 * and checks global quota budget only when an actual upstream execution is needed.
 */
export async function withDeduplicatedCachedAiCall<T>(params: {
  cacheKey: string;
  ttlMs: number;
  shouldCache?: (value: T) => boolean;
  executor: () => Promise<T>;
}): Promise<CachedDedupAiOutcome<T>> {
  const { cacheKey, ttlMs, shouldCache = () => true, executor } = params;

  const hit = getCachedAiResponse<T>(cacheKey);
  if (hit !== null) {
    return {
      value: hit,
      cached: true,
      deduplicated: false,
    };
  }

  const existingPromise = inFlightRequests.get(cacheKey);
  if (existingPromise) {
    const joined = (await existingPromise) as T;
    return {
      value: joined,
      cached: false,
      deduplicated: true,
    };
  }

  // Only consume shared-key global quota when actually launching a new upstream call
  assertAndConsumeGlobalAiBudget();

  const taskPromise = (async () => {
    const res = await executor();
    if (shouldCache(res)) {
      setCachedAiResponse(cacheKey, res, ttlMs);
    }
    return res;
  })().finally(() => {
    inFlightRequests.delete(cacheKey);
  });

  inFlightRequests.set(cacheKey, taskPromise);
  const value = await taskPromise;
  return {
    value,
    cached: false,
    deduplicated: false,
  };
}

export function resetAiCacheAndGuardForTests(): void {
  aiResponseCache.clear();
  inFlightRequests.clear();
  globalUpstreamTimestamps.length = 0;
  globalQuotaCooldownUntilMs = 0;
}

export function getAiCacheAndGuardMetrics(): {
  cacheEntries: number;
  inFlightCount: number;
  globalRpmCount: number;
  globalRpmLimit: number;
  globalCircuitOpen: boolean;
} {
  const now = Date.now();
  const cutoff = now - 60_000;
  const activeTimestamps = globalUpstreamTimestamps.filter((t) => t > cutoff);
  return {
    cacheEntries: aiResponseCache.size,
    inFlightCount: inFlightRequests.size,
    globalRpmCount: activeTimestamps.length,
    globalRpmLimit: GLOBAL_RPM_LIMIT,
    globalCircuitOpen: isGlobalQuotaCircuitOpen(now).open,
  };
}
