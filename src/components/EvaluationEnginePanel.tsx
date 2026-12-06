/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import {
  AlertOctagon,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
} from 'lucide-react';
import {
  DiagnosticConfidenceLevel,
  NisabEvaluationResult,
} from '../core/nisab';

interface EvaluationEnginePanelProps {
  evaluation: NisabEvaluationResult;
  onEditMissingData?: () => void;
}

function getConfidenceLabel(level: DiagnosticConfidenceLevel): {
  label: string;
  className: string;
} {
  if (level === 'high') {
    return {
      label: 'ثقة عالية',
      className: 'bg-[#EBF7F2] text-[#16865B] border-[#16865B]/25',
    };
  }
  if (level === 'medium') {
    return {
      label: 'ثقة متوسطة',
      className: 'bg-[#E8F2FF] text-[#123B70] border-[#2878D0]/30',
    };
  }
  return {
    label: 'ثقة أولية',
    className: 'bg-[#FDF1F1] text-[#D64545] border-[#D64545]/25',
  };
}

export function EvaluationEnginePanel({
  evaluation,
  onEditMissingData,
}: EvaluationEnginePanelProps) {
  const [expandedPillar, setExpandedPillar] = useState<string | null>(null);
  const confBadge = getConfidenceLabel(evaluation.overallConfidence);
  const isInsufficient =
    evaluation.evaluationStatus === 'insufficient_data' || evaluation.finalScore === null;

  const totalConfirmedEvidence = evaluation.pillars.reduce(
    (sum, p) => sum + p.evidence.filter((e) => e.isConfirmedFact).length,
    0
  );
  const totalEstimatedEvidence = evaluation.pillars.reduce(
    (sum, p) => sum + p.evidence.filter((e) => !e.isConfirmedFact).length,
    0
  );
  const consolidatedMissingData = Array.from(
    new Set([
      ...evaluation.blockingMissingDataAr,
      ...evaluation.pillars.flatMap((p) => p.missingData),
    ])
  );
  const rawAssessedPoints = evaluation.pillars.reduce(
    (sum, p) => sum + (p.status !== 'insufficient_data' && p.score !== null ? p.score : 0),
    0
  );

  return (
    <section
      aria-labelledby="evaluation-engine-heading"
      className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print-avoid-break"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#D8E2F0] pb-4">
        <div className="flex items-center gap-2.5">
          <Award className="h-5 w-5 text-[#2878D0]" aria-hidden="true" />
          <h2 id="evaluation-engine-heading" className="text-lg font-bold text-[#123B70]">
            التقييم الموزون (7 محاور)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={`rounded border px-2.5 py-1 font-semibold ${confBadge.className}`}>
            {confBadge.label}
          </span>
          <span className="rounded border border-[#D8E2F0] bg-[#F3F6FA] px-2.5 py-1 font-mono font-bold tabular-nums text-[#123B70]">
            تغطية: {evaluation.coveragePercent}%
          </span>
        </div>
      </div>

      {/* Summary Banner */}
      {isInsufficient ? (
        <div className="mb-5 rounded-xl border border-[#D64545]/35 bg-[#FDF1F1] p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="flex items-start gap-3">
              <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-[#D64545]" aria-hidden="true" />
              <div>
                <h3 className="text-base font-bold text-[#D64545]">{evaluation.ratingLabelAr}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#1E293B]">
                  {evaluation.ratingSummaryAr}
                </p>
                {evaluation.blockingMissingDataAr.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs font-medium text-[#D64545]">
                    {evaluation.blockingMissingDataAr.map((item, idx) => (
                      <li key={idx}>• {item}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {onEditMissingData && (
              <button
                type="button"
                onClick={onEditMissingData}
                className="shrink-0 whitespace-nowrap rounded-lg bg-[#D64545] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B83838] transition-colors print:hidden"
              >
                استكمال البيانات
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="mb-5 flex flex-col justify-between gap-4 rounded-xl border border-[#123B70] bg-[#123B70] p-5 text-white sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#E8F2FF]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                {evaluation.evaluationStatus === 'complete' ? 'تقييم مكتمل' : 'تقييم أولي'}
              </span>
            </div>
            <h3 className="mt-1.5 text-lg font-bold text-white">{evaluation.ratingLabelAr}</h3>
            <p className="mt-1 text-xs leading-relaxed text-white/85">
              {evaluation.ratingSummaryAr}
            </p>
          </div>
          <div className="shrink-0 rounded-xl border border-white/20 bg-white/10 px-5 py-3 text-center">
            <p className="text-[11px] text-[#E8F2FF]">الدرجة الموزونة</p>
            <p className="font-mono text-3xl font-bold tabular-nums text-white">
              {evaluation.finalScore}
              <span className="text-sm text-[#E8F2FF]"> / 100</span>
            </p>
          </div>
        </div>
      )}

      {/* Formula, Confidence & Missing Info */}
      <div className="mb-6 rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-[#D8E2F0] bg-white p-3.5">
            <p className="text-[11px] font-bold text-[#2878D0]">معادلة الاحتساب</p>
            <p className="mt-1 font-mono text-xs font-bold text-[#123B70]">
              (نقاط المحاور ÷ الوزن المُقيَّم) × 100
            </p>
            <p className="mt-1.5 text-[11px] tabular-nums text-[#475569]">
              {isInsufficient
                ? `متوقف مؤقتاً (${evaluation.assessedWeightTotal}% من 100%).`
                : `(${Math.round(rawAssessedPoints * 10) / 10} ÷ ${evaluation.assessedWeightTotal}%) × 100 = ${evaluation.finalScore}/100`}
            </p>
          </div>

          <div className="rounded-lg border border-[#D8E2F0] bg-white p-3.5">
            <p className="text-[11px] font-bold text-[#16865B]">الأدلة والثقة</p>
            <p className="mt-1 text-xs font-bold text-[#123B70]">
              {confBadge.label} ({evaluation.coveragePercent}%)
            </p>
            <p className="mt-1.5 text-[11px] tabular-nums text-[#475569]">
              أدلة مؤكدة: {totalConfirmedEvidence} · تقديرات: {totalEstimatedEvidence}
            </p>
          </div>

          <div className="rounded-lg border border-[#D8E2F0] bg-white p-3.5">
            <p className="text-[11px] font-bold text-[#D64545]">
              البيانات الناقصة ({consolidatedMissingData.length})
            </p>
            {consolidatedMissingData.length > 0 ? (
              <p className="mt-1 text-[11px] leading-relaxed text-[#475569]">
                {consolidatedMissingData.slice(0, 3).join(' · ')}
                {consolidatedMissingData.length > 3 ? ` (+${consolidatedMissingData.length - 3})` : ''}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-[#16865B]">البيانات مكتملة.</p>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#D8E2F0] pt-3 text-[11px]">
          <span className="font-bold text-[#123B70]">الأوزان:</span>
          {evaluation.pillars.map((p) => (
            <span
              key={p.id}
              className="rounded border border-[#D8E2F0] bg-white px-2 py-0.5 tabular-nums text-[#475569]"
            >
              {p.titleAr}: <strong className="font-mono text-[#123B70]">{p.weightPercent}%</strong>
            </span>
          ))}
        </div>
      </div>

      {/* 7 Weighted Pillars Breakdown */}
      <div className="space-y-3">
        {evaluation.pillars.map((pillar) => {
          const isExpanded = expandedPillar === pillar.id;
          const pillarConf = getConfidenceLabel(pillar.confidenceLevel);
          const pct = pillar.normalizedPercent ?? 0;

          return (
            <div
              key={pillar.id}
              className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4"
            >
              <button
                type="button"
                onClick={() => setExpandedPillar(isExpanded ? null : pillar.id)}
                className="w-full text-start"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#123B70]">{pillar.titleAr}</span>
                    <span className="rounded border border-[#D8E2F0] bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#2878D0]">
                      {pillar.weightPercent}%
                    </span>
                    <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${pillarConf.className}`}>
                      {pillarConf.label}
                    </span>
                    {pillar.aiFindingsLinked.length > 0 && (
                      <span className="rounded border border-[#2878D0]/30 bg-[#E8F2FF] px-2 py-0.5 text-[10px] font-semibold text-[#123B70]">
                        مدمج مع المستشار
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span
                      className={`font-mono text-sm font-bold tabular-nums ${
                        pillar.score === null ? 'text-[#D64545]' : 'text-[#123B70]'
                      }`}
                    >
                      {pillar.score !== null
                        ? `${pillar.score} / ${pillar.maxScore}`
                        : 'بيان غير كافٍ'}
                    </span>
                    <span className="print:hidden">
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                      )}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#D8E2F0]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      pillar.score === null
                        ? 'bg-[#CBD5E1]'
                        : pct >= 70
                          ? 'bg-[#16865B]'
                          : pct >= 45
                            ? 'bg-[#2878D0]'
                            : 'bg-[#D64545]'
                    }`}
                    style={{ width: `${pillar.score === null ? 0 : pct}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-[#475569]">{pillar.summaryAr}</p>
              </button>

              {isExpanded && (
                <div className="mt-4 space-y-3 border-t border-[#D8E2F0] pt-3 text-xs">
                  <p className="text-[#475569]">
                    <strong className="text-[#123B70]">الوزن:</strong> {pillar.weightRationaleAr}
                  </p>

                  {pillar.criteria.length > 0 && (
                    <div className="space-y-2 rounded-lg border border-[#D8E2F0] bg-white p-3">
                      <p className="font-bold text-[#123B70]">معايير الاحتساب:</p>
                      {pillar.criteria.map((c) => (
                        <div
                          key={c.key}
                          className="flex flex-col justify-between gap-1 border-b border-[#F3F6FA] pb-2 last:border-b-0 last:pb-0 sm:flex-row sm:items-baseline"
                        >
                          <div>
                            <p className="font-semibold text-[#123B70]">{c.labelAr}</p>
                            <p className="text-[11px] text-[#475569]">{c.ruleAr}</p>
                            <p className="text-[11px] text-[#16865B]">الدليل: {c.evidenceAr}</p>
                          </div>
                          <span className="shrink-0 font-mono font-bold tabular-nums text-[#2878D0]">
                            {c.earned !== null ? `${c.earned} / ${c.max}` : 'ناقص'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {pillar.evidence.length > 0 && (
                    <div>
                      <p className="mb-1 font-bold text-[#123B70]">الأدلة:</p>
                      <ul className="space-y-1 text-[#475569]">
                        {pillar.evidence.map((ev, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <CheckCircle2
                              className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                ev.isConfirmedFact ? 'text-[#16865B]' : 'text-[#2878D0]'
                              }`}
                              aria-hidden="true"
                            />
                            <span>
                              {ev.descriptionAr}{' '}
                              <span className="text-[10px] text-[#64748B]">
                                ({ev.isConfirmedFact ? 'حقيقة موثقة' : 'تقدير'})
                              </span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {pillar.missingData.length > 0 && (
                    <div className="rounded-lg border border-[#D64545]/25 bg-[#FDF1F1] p-2.5 text-[#D64545]">
                      <span className="font-bold">بيانات ناقصة: </span>
                      {pillar.missingData.join(' · ')}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
