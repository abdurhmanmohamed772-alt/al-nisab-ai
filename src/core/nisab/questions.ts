/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DiagnosticQuestionDefinition } from './types';

/**
 * The official 6 interconnected diagnostic questions for Al-Nisab AI (نِصاب).
 * Preserves canonical QuestionId keys while embedding the official business diagnostic flow:
 * Q1 Store Identity & Channels, Q2 Team & Operations, Q3 Pricing & Cost Structure,
 * Q4 Cash Flow & Profitability, Q5 Marketing & Growth Barriers, Q6 Digital Transformation Budget.
 */
export const NISAB_DIAGNOSTIC_QUESTIONS: DiagnosticQuestionDefinition[] = [
  {
    id: 'business_profile',
    order: 1,
    titleAr: 'هوية المتجر وقنوات البيع',
    questionAr:
      'ما هو مجال متجرك أو مشروعك (أزياء، عطور، عناية، مأكولات، إلخ)، وأين تبيع حالياً (إنستغرام وواتساب أم متجر إلكتروني مثل سلة وزد)؟',
    helperAr:
      'تحديد نشاطك وقنوات البيع (يمكنك اختيار أكثر من قناة) يكشف فوراً هل يعتمد المشروع على الرد اليدوي أم بنية قابلة للأتمتة والقياس.',
    linkedDimensions: ['digital_operations_maturity', 'pricing_and_unit_economics'],
    requiredSignals: ['sector', 'salesChannels', 'primaryChannel', 'averageOrderValueSar'],
  },
  {
    id: 'sales_revenue',
    order: 2,
    titleAr: 'الفريق والتشغيل وتسجيل الطلبات',
    questionAr:
      'كم شخصاً يدير المشروع معك، وكيف تسجل الطلبات والمخزون حالياً (دفتر ورقي، ملاحظات الجوال، إكسل، أم نظام محاسبي)؟',
    helperAr:
      'يمكنك أيضاً إدخال مبيعاتك وعدد طلباتك الشهرية إن توفرت؛ وإذا لم تتوفر فاختر "غير متوفر" ولن نفترض أي أرقام نيابةً عنك.',
    linkedDimensions: ['digital_operations_maturity', 'accounting_and_data_discipline'],
    requiredSignals: ['teamSize', 'trackingMethod', 'monthlyRevenueSar', 'monthlyOrdersCount'],
  },
  {
    id: 'cogs_pricing',
    order: 3,
    titleAr: 'التسعير وهيكل التكاليف',
    questionAr:
      'هل تحسب في تسعيرك البضاعة والتغليف فقط أم تضيف الإعلانات والتوصيل والهالك؟ وأعطني مثالاً لمنتج: تكلفته المباشرة، التغليف، التوصيل، وسعر بيعه.',
    helperAr:
      'التمييز بين "الربح الظاهري" قبل المصاريف الخفية و"صافي الربح الفعلي" يحميك من البيع بخسارة غير مرئية.',
    linkedDimensions: ['pricing_and_unit_economics', 'financial_health_and_margins'],
    requiredSignals: ['unitExample', 'costInclusionScope', 'pricingMethod'],
  },
  {
    id: 'operating_expenses',
    order: 4,
    titleAr: 'التدفق النقدي ووضوح الربحية',
    questionAr:
      'هل تعرف صافي ربحك الحقيقي نهاية الشهر، أم تشعر أن المبيعات ممتازة لكن السيولة تختفي ولا تدري أين تذهب؟',
    helperAr:
      'اختفاء السيولة رغم جودة المبيعات غالباً ما يشير إلى تكاليف غير مسجلة أو تجميد النقد في مخزون بطيء أو مصاريف تسويق غير مضبوطة.',
    linkedDimensions: ['financial_health_and_margins', 'accounting_and_data_discipline'],
    requiredSignals: ['cashflowClarity', 'monthlyFixedOpexSar', 'monthlyMarketingSpendSar'],
  },
  {
    id: 'operations_management',
    order: 5,
    titleAr: 'التسويق وعقبات النمو',
    questionAr:
      'ما أكبر عقبة تمنع مضاعفة مبيعاتك الشهر القادم (نقص الخبرة التسويقية، ارتفاع تكلفة الإعلانات، ضيق الوقت بسبب الرد اليدوي على العملاء، أم نقص رأس المال العامل)؟',
    helperAr:
      'تحديد الاختناق الرئيسي يوجّه التوصيات لحل السبب الجذري بدلاً من اقتراح أدوات لا تناسب طاقة الفريق.',
    linkedDimensions: ['digital_operations_maturity', 'budget_and_growth_readiness'],
    requiredSignals: ['growthBarrier', 'operationsSystem', 'accountingLevel'],
  },
  {
    id: 'budget_capacity',
    order: 6,
    titleAr: 'ميزانية التحول الرقمي والأولوية',
    questionAr:
      'كم الميزانية الشهرية المتاحة لديك للأدوات الرقمية (مجاني فقط، أقل من 30 دولاراً، بين 30 و100 دولار، أم أكثر)، وما أولويتك الأساسية الآن؟',
    helperAr:
      'تُصمَّم جميع الخطوات التنفيذية والأدوات المرشحة بحيث تلتزم تماماً بسقف ميزانيتك الفعلية وقدرة فريقك.',
    linkedDimensions: ['budget_and_growth_readiness'],
    requiredSignals: ['monthlyToolsBudgetTier', 'monthlyToolsBudgetUsd', 'primaryGoal'],
  },
];
