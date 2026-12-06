/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ExtractedApiErrorDetails {
  status: number;
  rawMessage: string;
  code?: string;
  retryAfterSeconds?: number;
  isQuotaExceeded: boolean;
  isAuthOrKeyError: boolean;
  isTimeoutOrNetwork: boolean;
  isContextOrHistoryError: boolean;
}

export interface SafeUserFacingAiError {
  httpStatus: number;
  errorCode:
    | 'AI_QUOTA_EXCEEDED'
    | 'AI_CONFIG_ERROR'
    | 'AI_TIMEOUT'
    | 'AI_TEMPORARY_UNAVAILABLE'
    | 'AI_HISTORY_ERROR';
  userMessageAr: string;
  retryable: boolean;
  retryAfterSeconds?: number;
}

export function parseRetryAfterSeconds(
  errObj: Record<string, unknown>,
  rawMessage: string
): number | undefined {
  const headers = errObj.headers as Record<string, unknown> | Headers | undefined;
  let headerVal: string | null = null;

  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    headerVal = headers.get('retry-after');
  } else if (headers && typeof headers === 'object') {
    const headerRecord = headers as Record<string, unknown>;
    const rawHeader = headerRecord['retry-after'] ?? headerRecord['Retry-After'];
    if (typeof rawHeader === 'string' || typeof rawHeader === 'number') {
      headerVal = String(rawHeader);
    }
  }

  if (headerVal) {
    const parsedNum = Number(headerVal);
    if (Number.isFinite(parsedNum) && parsedNum > 0) {
      return Math.min(Math.ceil(parsedNum), 120);
    }
    const parsedDate = Date.parse(headerVal);
    if (!Number.isNaN(parsedDate)) {
      const diffSec = Math.ceil((parsedDate - Date.now()) / 1000);
      if (diffSec > 0) return Math.min(diffSec, 120);
    }
  }

  const matchDelay =
    /retry(?:\s+in|\s*after|Delay["'\s:]+)\s*(\d+(?:\.\d+)?)\s*s?/i.exec(rawMessage);
  if (matchDelay) {
    const secs = Number(matchDelay[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(Math.ceil(secs), 120);
    }
  }

  return undefined;
}

export function extractRealErrorDetails(err: unknown): ExtractedApiErrorDetails {
  if (!err || typeof err !== 'object') {
    const rawMessage = String(err ?? 'Unknown error');
    const upper = rawMessage.toUpperCase();
    return {
      status: 500,
      rawMessage,
      isQuotaExceeded: upper.includes('RESOURCE_EXHAUSTED'),
      isAuthOrKeyError: false,
      isTimeoutOrNetwork: upper.includes('TIMEOUT') || upper.includes('ABORT'),
      isContextOrHistoryError: false,
    };
  }

  const e = err as Record<string, unknown>;
  const nestedError =
    e.error && typeof e.error === 'object' ? (e.error as Record<string, unknown>) : null;
  const rawStatus = Number(e.status ?? e.statusCode ?? nestedError?.code ?? 500);
  const status = Number.isFinite(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
  const rawMessage = String(nestedError?.message ?? e.message ?? JSON.stringify(err));
  const code =
    typeof (nestedError?.status ?? e.code) === 'string'
      ? String(nestedError?.status ?? e.code)
      : undefined;

  const upper = `${rawMessage} ${code ?? ''}`.toUpperCase();
  const isQuotaExceeded =
    status === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('QUOTA') ||
    upper.includes('RATE_LIMIT');
  const isAuthOrKeyError =
    status === 401 ||
    status === 403 ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID') ||
    upper.includes('UNAUTHENTICATED');
  const isTimeoutOrNetwork =
    status === 408 ||
    status === 504 ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('EAI_AGAIN') ||
    upper.includes('ENOTFOUND') ||
    upper.includes('FETCH FAILED') ||
    upper.includes('NETWORK') ||
    upper.includes('TIMEOUT') ||
    upper.includes('ABORT');
  const isContextOrHistoryError =
    !isAuthOrKeyError &&
    status === 400 &&
    (upper.includes('TOKEN') ||
      upper.includes('CONTEXT') ||
      upper.includes('TOO LONG') ||
      upper.includes('EXCEEDS') ||
      upper.includes('INVALID_ARGUMENT') ||
      upper.includes('ROLE') ||
      upper.includes('TURN') ||
      upper.includes('CONTENTS'));

  return {
    status,
    rawMessage,
    code,
    retryAfterSeconds: parseRetryAfterSeconds(e, rawMessage),
    isQuotaExceeded,
    isAuthOrKeyError,
    isTimeoutOrNetwork,
    isContextOrHistoryError,
  };
}

export function isRetryableNetworkOrServerError(err: unknown): {
  retryable: boolean;
  delayOverrideMs?: number;
} {
  const details = extractRealErrorDetails(err);
  if (details.isAuthOrKeyError || details.isContextOrHistoryError) {
    return { retryable: false };
  }
  if (details.isQuotaExceeded) {
    return { retryable: false };
  }
  if ([408, 500, 502, 503, 504].includes(details.status) || details.isTimeoutOrNetwork) {
    return {
      retryable: true,
      delayOverrideMs: details.retryAfterSeconds ? details.retryAfterSeconds * 1000 : undefined,
    };
  }
  return { retryable: false };
}

export function buildSafeUserFacingAiError(err: unknown): SafeUserFacingAiError {
  const details = extractRealErrorDetails(err);

  if (details.isQuotaExceeded) {
    const retryAfter = details.retryAfterSeconds ?? 15;
    return {
      httpStatus: 429,
      errorCode: 'AI_QUOTA_EXCEEDED',
      userMessageAr:
        'وصلت خدمة المستشار الذكي مؤقتاً إلى الحد الأقصى للطلبات المتاحة حالياً. تم الحفاظ على رسالتك وسياق المحادثة بأمان — يرجى الانتظار قليلاً ثم الضغط على «إعادة المحاولة».',
      retryable: true,
      retryAfterSeconds: retryAfter,
    };
  }

  if (details.isAuthOrKeyError || (err as { isMissingApiKey?: boolean })?.isMissingApiKey) {
    return {
      httpStatus: 503,
      errorCode: 'AI_CONFIG_ERROR',
      userMessageAr:
        'خدمة المستشار الذكي غير مهيأة حالياً لاستقبال الطلبات. تم الحفاظ على رسالتك وسجل التشخيص — يرجى المحاولة لاحقاً أو مراجعة إعدادات الخدمة.',
      retryable: false,
    };
  }

  if (details.isContextOrHistoryError) {
    return {
      httpStatus: 400,
      errorCode: 'AI_HISTORY_ERROR',
      userMessageAr:
        'تعذر تمرير سياق الرسالة الحالي بسبب حجمه أو صيغته. تم الحفاظ على بيانات متجرك، يرجى إعادة صياغة السؤال باختصار والمحاولة مجدداً.',
      retryable: true,
      retryAfterSeconds: 1,
    };
  }

  if (details.isTimeoutOrNetwork) {
    return {
      httpStatus: details.status === 504 ? 504 : 503,
      errorCode: 'AI_TIMEOUT',
      userMessageAr:
        'استغرقت خدمة الذكاء الاصطناعي وقتاً أطول من المعتاد أو تعثّر الاتصال مؤقتاً. تم الحفاظ على رسالتك وسياق المحادثة بالكامل — يمكنك إعادة المحاولة الآن.',
      retryable: true,
      retryAfterSeconds: 3,
    };
  }

  return {
    httpStatus: 503,
    errorCode: 'AI_TEMPORARY_UNAVAILABLE',
    userMessageAr:
      'خدمة المستشار الذكي غير متاحة مؤقتاً في هذه اللحظة. تم الحفاظ على رسالتك وسياق المحادثة — يرجى إعادة المحاولة بعد لحظات.',
    retryable: true,
    retryAfterSeconds: 4,
  };
}

let searchQuotaCooldownUntilMs = 0;
let primaryModelCooldownUntilMs = 0;
let fallbackModelCooldownUntilMs = 0;
const modelCooldownMap = new Map<string, number>();

export function isSearchQuotaInCooldown(now = Date.now()): boolean {
  return now < searchQuotaCooldownUntilMs;
}

export function markSearchQuotaExhausted(cooldownMs = 15 * 60_000): void {
  searchQuotaCooldownUntilMs = Math.max(searchQuotaCooldownUntilMs, Date.now() + cooldownMs);
}

export function isModelInCooldown(modelName: string, now = Date.now()): boolean {
  if (modelName === 'gemini-4-hydrogen' && now < primaryModelCooldownUntilMs) {
    return true;
  }
  if (modelName === 'gemini-3.1-flash-lite' && now < fallbackModelCooldownUntilMs) {
    return true;
  }
  const until = modelCooldownMap.get(modelName) ?? 0;
  return now < until;
}

export function markModelCooldown(modelName: string, retryAfterSeconds?: number): void {
  const waitMs = Math.min(Math.max((retryAfterSeconds ?? 15) * 1000, 5_000), 30_000);
  const nextUntil = Math.max(modelCooldownMap.get(modelName) ?? 0, Date.now() + waitMs);
  modelCooldownMap.set(modelName, nextUntil);
  if (modelName === 'gemini-4-hydrogen') {
    primaryModelCooldownUntilMs = Math.max(primaryModelCooldownUntilMs, Date.now() + waitMs);
  } else if (modelName === 'gemini-3.1-flash-lite') {
    fallbackModelCooldownUntilMs = Math.max(fallbackModelCooldownUntilMs, Date.now() + waitMs);
  }
}

export function isPrimaryModelInCooldown(now = Date.now()): boolean {
  return now < primaryModelCooldownUntilMs;
}

export function markPrimaryModelCooldown(retryAfterSeconds?: number): void {
  const waitMs = Math.min(Math.max((retryAfterSeconds ?? 15) * 1000, 5_000), 30_000);
  primaryModelCooldownUntilMs = Math.max(primaryModelCooldownUntilMs, Date.now() + waitMs);
}

export function isFallbackModelInCooldown(now = Date.now()): boolean {
  return now < fallbackModelCooldownUntilMs;
}

export function markFallbackModelCooldown(retryAfterSeconds?: number): void {
  const waitMs = Math.min(Math.max((retryAfterSeconds ?? 15) * 1000, 5_000), 30_000);
  fallbackModelCooldownUntilMs = Math.max(fallbackModelCooldownUntilMs, Date.now() + waitMs);
}

export function getCandidateModels(
  primaryModel: string,
  fallbackModel: string,
  extraFallbacks: string[] = ['gemini-3.5-flash-lite', 'gemini-3.8-flash']
): string[] {
  const all = Array.from(new Set([primaryModel, ...extraFallbacks, fallbackModel]));
  const available = all.filter((m) => !isModelInCooldown(m));
  const cooled = all.filter((m) => isModelInCooldown(m));
  return available.length > 0 ? [...available, ...cooled] : all;
}

export interface AdvisorRequestClassification {
  needsExternalSearch: boolean;
  needsCalculatorTool: boolean;
  isComplexAnalysis: boolean;
}

// Strict external-research detection: requires explicit external market/provider/fee/comparison/web-search intent
// so common Arabic terms like "السلة" (cart) or "أبيع عبر منصة سلة" do not falsely trigger Google Search grounding.
const EXTERNAL_SEARCH_PATTERN =
  /(?:(?:أسعار|اسعار|رسوم|عمول(?:ة|ات)|تكلف(?:ة|ه)|شروط|متوسط|مقارن(?:ة|ه)|باقات|أفضل|تحديث(?:ات)?)\s+(?:[^\n.،!؟]{0,25}\s+)?(?:شرك(?:ة|ات)\s*الشحن|بواب(?:ة|ات)\s*الدفع|الدفع\s*(?:الالكتروني|الإلكتروني)|أرامكس|ارامكس|سمسا|ريدبوكس|تمارا|تابي|مدى|stc\s*pay|باقات\s*(?:سلة|زد|شوبيفاي)|منص(?:ة|ات)\s*(?:سلة|زد|شوبيفاي)|تطبيقات\s*(?:سلة|زد|شوبيفاي)|الشحن\s*(?:في|بالسعودية|بالإمارات|بالخليج))|(?:أرامكس|ارامكس|سمسا|ريدبوكس|تمارا|تابي|مدى|stc\s*pay)[^\n.،!؟]{0,30}(?:رسوم|أسعار|عمول(?:ة|ات)|شروط|مقارن(?:ة|ه)|متوسط|كم)|(?:أسعار\s*السوق|متوسط\s*السوق|المنافسين\s*في\s*السوق|ضريبة\s*القيمة\s*المضافة|رسوم\s*(?:تراخيص|سجل\s*تجاري)|في\s*(?:السعودية|الإمارات|الكويت|مصر)\s*(?:حالياً|202\d)|بحث\s*في\s*الويب|ابحث\s*(?:في|عن)))/i;

const CALCULATOR_PATTERN =
  /(?:\d|سعر|تكلفة|تغليف|شحن|توصيل|عمولة|هامش|ربح|خسارة|تسعير|تعادل|نقطة\s*التعادل|صافي|وحدة|قطعة|طلب|مرتجع|إعلان|عائد)/i;

const COMPLEX_ANALYSIS_PATTERN =
  /(?:خطة\s*(?:شاملة|عمل\s*كاملة|تحول\s*كامل|إنقاذ\s*شاملة)|استراتيجية\s*شاملة|إعادة\s*هيكلة\s*شاملة|دراسة\s*جدوى\s*كاملة)/i;

export function classifyAdvisorRequest(
  userText: string,
  _opts: { hasSavedDiagnostic?: boolean } = {}
): AdvisorRequestClassification {
  const text = userText.trim();
  const needsExternalSearch = EXTERNAL_SEARCH_PATTERN.test(text);
  const needsCalculatorTool = CALCULATOR_PATTERN.test(text);
  const isComplexAnalysis = COMPLEX_ANALYSIS_PATTERN.test(text) || text.length >= 400;

  return {
    needsExternalSearch,
    needsCalculatorTool,
    isComplexAnalysis,
  };
}

export function selectAdvisorModels(params: {
  fastModel: string;
  capableModel: string;
  isComplexAnalysis: boolean;
  extraModels?: string[];
}): string[] {
  const {
    fastModel,
    capableModel,
    isComplexAnalysis,
    extraModels = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
  } = params;

  // Follow user specification:
  // First flash 3.1, then second flash (3.5), then hydrogen for hard tasks/fallbacks, then 3.8
  const baseOrder = isComplexAnalysis
    ? [capableModel, 'gemini-3.5-flash-lite', fastModel, ...extraModels]
    : [fastModel, 'gemini-3.5-flash-lite', capableModel, ...extraModels];

  const unique = Array.from(new Set(baseOrder));
  const available = unique.filter((m) => !isModelInCooldown(m));
  const cooled = unique.filter((m) => isModelInCooldown(m));

  return available.length > 0 ? [...available, ...cooled] : unique;
}

