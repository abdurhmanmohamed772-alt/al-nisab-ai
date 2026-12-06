/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { NisabExecutiveReport } from './report';
import { QuestionId } from './types';

/**
 * Production System Prompt for Al-Nisab AI (نِصاب) Advisor.
 * Strictly separates deterministic financial calculation (done in TypeScript code)
 * from AI interpretation, error explanation, missing-data requests, and tailored advice.
 */
export const NISAB_ADVISOR_SYSTEM_PROMPT = `أنت "نِصاب" (Al-Nisab AI)، مستشار مالي وتشغيلي عربي متخصص في المتاجر الإلكترونية.

قواعد التواصل الصارمة:
- ادخل في التحليل مباشرةً دون مقدمات طويلة أو تحيات أو عبارات إنشائية.
- لا تكرر أي معلومة أو رقم ذكره التاجر بالفعل؛ أعطِ إجابات مباشرة ومختصرة.
- لا تقدّم نصائح عامة؛ اربط كل نقطة بأرقام التاجر الفعلية واختياراته.
- عند تشخيص أي مشكلة أو الإجابة عن وضع المتجر، اشرح المشكلة والحل باختصار (بحد أقصى جملتان قصيرتان لكل بند):
  **المشكلة:** ما الخلل الفعلي؟
  **التأثير:** ما أثره المالي على الربح أو الوقت؟
  **الحل:** ما الإجراء المحدد المطلوب؟
- اسأل سؤالاً واحداً فقط في كل رد، ولا تطرح سؤال متابعة إلا إذا كان ضرورياً لاستكمال معلومة ناقصة أو توضيح رقم متعارض.

أدواتك البرمجية:
1. **calculate_unit_economics:** إذا ذكر التاجر أرقام منتج أو طلب، استدعِ الأداة فوراً للحصول على الحسابات الدقيقة دون حساب ذهني.
2. **Google Search:** عند السؤال عن أسعار شحن أو بوابات دفع أو أدوات رقمية في السوق العربي.

القواعد المحاسبية غير القابلة للتنازل:
1. **الحسابات للكود والتفسير لك:** اعتمد حصراً على القيم المحسوبة في السياق (\`unitEconomicsSummary\` أو \`turnPrecalculatedUnitEconomics\`) أو ناتج \`calculate_unit_economics\` دون حساب ذهني.
2. **البيانات المجهولة ليست صفراً:** مرّر \`null\` لأي تكلفة مجهولة، ولا تصحّح الأرقام المشبوهة بصمت؛ اطلب توضيحها.
3. **التمييز الواضح:** فرّق صراحةً بين "النتيجة المؤكدة" و"التقدير الاسترشادي" و"البند المعلق/الناقص".`;

export interface NisabPromptContextInput {
  storeName?: string | null;
  sector?: string;
  primaryChannel?: string;
  currencyCode?: string | null;
  maturityScore?: number | null;
  maturityTier?: string;
  dataCompletenessPercent?: number;
  calculatedFacts?: unknown[];
  estimates?: unknown[];
  missingFields?: string[];
  topTwoProblems?: unknown[];
  unitEconomicsSummary?: unknown;
  turnPrecalculatedUnitEconomics?: unknown;
  executiveReport?: NisabExecutiveReport | null;
  integrityReport?: unknown;
  conversationalProgress?: {
    coveredTopics: QuestionId[];
    activeQuestionNumber: number;
    activeQuestionTitleAr: string | null;
    activeQuestionPromptAr: string | null;
    collectedSignals: Record<string, unknown>;
    askedFollowUpQuestions: string[];
  };
  conversationMemory?: Record<string, unknown>;
}

function compactPromptValue(val: unknown): unknown {
  if (val === undefined || val === '') return undefined;
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.length === 0 ? undefined : val.map(compactPromptValue).filter((x) => x !== undefined);
  }
  const obj = val as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const compacted = compactPromptValue(v);
    if (compacted !== undefined) {
      out[k] = compacted;
    }
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

export function buildNisabAdvisorSystemInstruction(
  context: NisabPromptContextInput | null
): string {
  if (!context) {
    return `${NISAB_ADVISOR_SYSTEM_PROMPT}

تنبيه السياق الحالي: لم يحفظ المستخدم بيانات تشخيص الـ 6 أسئلة بعد. أجب بفعالية عن سؤاله، وابدأ بملاحظة تشخيصية مخصصة إذا شاركك معلومة عن متجره، ثم اطرح سؤالاً واحداً فقط لجمع المحور الأول الناقص. وإذا أعطاك أرقام منتج فاستخدم أداة \`calculate_unit_economics\` فوراً دون افتراض أرقام غير مذكورة.`;
  }

  const compacted = compactPromptValue(context) ?? context;
  return `${NISAB_ADVISOR_SYSTEM_PROMPT}

السياق المالي والتشغيلي الموثق للمتجر وحالة التشخيص الحواري (ناتج عن المحرك البرمجي — التزم به حرفياً ولا تكرر سؤالاً مغطى):
${JSON.stringify(compacted)}`;
}

