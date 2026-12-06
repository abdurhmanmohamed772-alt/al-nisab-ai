/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ArrowLeft,
  CheckSquare,
  MessageSquareText,
  Printer,
  RotateCcw,
  Square,
} from 'lucide-react';
import {
  buildSevenDayActionPlan,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  RecommendationPriority,
} from '../core/nisab';

interface RecommendationsPlanViewProps {
  answers: NisabDiagnosticAnswers | null;
  analysis: NisabAnalysisResult | null;
  completedDays: number[];
  onToggleDay: (day: number) => void;
  onResetDays: () => void;
  onStartWizard: () => void;
  onOpenChat: () => void;
}

function getPriorityStyle(priority: RecommendationPriority): {
  label: string;
  textClass: string;
  borderClass: string;
} {
  if (priority === 'P1_عاجل') {
    return {
      label: 'عاجل',
      textClass: 'text-[#D64545]',
      borderClass: 'border-[#D64545]/35',
    };
  }
  if (priority === 'P2_مهم') {
    return {
      label: 'مهم',
      textClass: 'text-[#2878D0]',
      borderClass: 'border-[#2878D0]/35',
    };
  }
  return {
    label: 'تحسيني',
    textClass: 'text-[#123B70]',
    borderClass: 'border-[#D8E2F0]',
  };
}

export function RecommendationsPlanView({
  answers,
  analysis,
  completedDays,
  onToggleDay,
  onResetDays,
  onStartWizard,
  onOpenChat,
}: RecommendationsPlanViewProps) {
  if (!answers || !analysis) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <div className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-8 text-center">
          <h2 className="text-xl font-bold text-[#123B70]">
            أكمل التشخيص لعرض التوصيات وخطة 7 أيام
          </h2>
          <button
            type="button"
            onClick={onStartWizard}
            className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#2878D0] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1F63B0]"
          >
            <span>ابدأ التشخيص</span>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  const sevenDayPlan = buildSevenDayActionPlan(answers, analysis);
  const recommendedTools = analysis.recommendedTools ?? [];
  const completedCount = sevenDayPlan.filter((d) => completedDays.includes(d.day)).length;
  const planProgressPct = Math.round((completedCount / sevenDayPlan.length) * 100);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D8E2F0] pb-4 print:hidden">
        <h1 className="text-xl font-bold text-[#123B70] sm:text-2xl">التوصيات وخطة 7 أيام</h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-3.5 py-1.5 text-xs font-semibold text-[#123B70] hover:border-[#2878D0] hover:bg-[#E8F2FF] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
            <span>طباعة PDF</span>
          </button>
          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#2878D0] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1F63B0] whitespace-nowrap"
          >
            <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>المستشار الذكي</span>
          </button>
        </div>
      </div>

      {/* 3 Immediate Actions */}
      {analysis.topThreeActions && analysis.topThreeActions.length > 0 && (
        <section className="space-y-3 print-avoid-break">
          <h2 className="text-base font-bold text-[#123B70]">3 إجراءات فورية</h2>
          <div className="grid gap-4 lg:grid-cols-3">
            {analysis.topThreeActions.map((act) => (
              <article
                key={act.rank}
                className="flex flex-col justify-between rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-4 text-xs"
              >
                <div className="space-y-2">
                  <span className="font-mono font-bold text-[#2878D0]">#0{act.rank}</span>
                  <h3 className="text-sm font-bold text-[#123B70]">{act.titleAr}</h3>
                  <p className="leading-relaxed text-[#1E293B]">{act.ownerActionAr}</p>
                </div>
                <div className="mt-3 border-t border-[#D8E2F0] pt-2.5">
                  <p className="font-semibold text-[#16865B]">{act.expectedOutcomeAr}</p>
                  {act.estimatedCostAr && (
                    <p className="mt-0.5 text-[#475569]">التكلفة: {act.estimatedCostAr}</p>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Budget-Matched Digital Tools */}
      {recommendedTools.length > 0 && (
        <section className="space-y-3 print-avoid-break">
          <h2 className="text-base font-bold text-[#123B70]">
            أدوات مقترحة لميزانيتك ({recommendedTools.length})
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            {recommendedTools.map((tool) => (
              <article
                key={tool.id}
                className="flex flex-col justify-between rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-4 text-xs"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-[#475569]">
                    <span>{tool.categoryAr}</span>
                    <span className="font-semibold text-[#16865B]">{tool.estimatedCostAr}</span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-bold text-[#123B70]">{tool.nameAr}</h3>
                  <p className="mt-2 leading-relaxed text-[#475569]">{tool.whyRecommendedAr}</p>
                </div>
                <p className="mt-3 border-t border-[#D8E2F0] pt-2 font-semibold text-[#123B70]">
                  {tool.expectedImpactAr}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Concise Recommendations */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-[#123B70]">
          التوصيات ({analysis.recommendations.length})
        </h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {analysis.recommendations.map((rec) => {
            const style = getPriorityStyle(rec.priority);
            return (
              <article
                key={rec.id}
                className={`flex flex-col justify-between rounded-xl border bg-[#FFFFFF] p-5 text-xs print-avoid-break ${style.borderClass}`}
              >
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className={`font-bold ${style.textClass}`}>{style.label}</span>
                    <span className="tabular-nums text-[#475569]">{rec.timeframeDays} يوماً</span>
                  </div>
                  <h3 className="text-sm font-bold text-[#123B70]">{rec.titleAr}</h3>
                  <ol className="mt-3 space-y-1.5 border-t border-[#D8E2F0] pt-3 leading-relaxed text-[#1E293B]">
                    {rec.actionStepsAr.slice(0, 3).map((step, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="font-mono font-bold text-[#2878D0]">{i + 1}.</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
                <p className="mt-3 border-t border-[#D8E2F0] pt-2.5 font-semibold text-[#16865B]">
                  {rec.expectedOutcomeAr}
                </p>
              </article>
            );
          })}
        </div>
      </section>

      {/* Interactive 7-Day Action Plan */}
      <section className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#D8E2F0] pb-3">
          <h2 className="text-base font-bold text-[#123B70]">خطة العمل خلال 7 أيام</h2>
          <div className="flex items-center gap-3 print:hidden">
            <span className="font-mono text-xs font-bold tabular-nums text-[#123B70]">
              {completedCount} / 7 ({planProgressPct}%)
            </span>
            {completedCount > 0 && (
              <button
                type="button"
                onClick={onResetDays}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#475569] hover:text-[#D64545]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>تصفير</span>
              </button>
            )}
          </div>
        </div>

        <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-[#E8F2FF] print:hidden">
          <div
            className="h-full rounded-full bg-[#16865B] transition-all duration-300"
            style={{ width: `${planProgressPct}%` }}
          />
        </div>

        <div className="divide-y divide-[#D8E2F0]">
          {sevenDayPlan.map((step) => {
            const done = completedDays.includes(step.day);
            return (
              <div
                key={step.day}
                className={`py-3.5 first:pt-0 last:pb-0 print-avoid-break ${
                  done ? 'opacity-65' : ''
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => onToggleDay(step.day)}
                    aria-pressed={done}
                    aria-label={`تحديد ${step.dayLabelAr} كمكتمل`}
                    className="mt-0.5 shrink-0 text-[#123B70] hover:text-[#2878D0] print:hidden"
                  >
                    {done ? (
                      <CheckSquare className="h-5 w-5 text-[#16865B]" aria-hidden="true" />
                    ) : (
                      <Square className="h-5 w-5 text-[#94A3B8]" aria-hidden="true" />
                    )}
                  </button>

                  <div className="flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-[#2878D0]">{step.dayLabelAr}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#475569]">{step.focusAreaAr}</span>
                    </div>
                    <h3
                      className={`text-sm font-bold text-[#123B70] ${
                        done ? 'line-through' : ''
                      }`}
                    >
                      {step.taskTitleAr}
                    </h3>
                    <p className="text-xs leading-relaxed text-[#475569]">{step.actionDetailAr}</p>
                    <p className="text-xs font-semibold text-[#16865B]">
                      النتيجة: {step.expectedResultAr}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
