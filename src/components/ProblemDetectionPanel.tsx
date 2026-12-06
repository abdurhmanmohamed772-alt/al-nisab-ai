/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  HelpCircle,
  SearchCheck,
  ShieldAlert,
} from 'lucide-react';
import {
  DetectedProblemRecord,
  ProblemDetectionReport,
  ProblemSeverityLevel,
} from '../core/nisab';

interface ProblemDetectionPanelProps {
  report: ProblemDetectionReport;
}

function getSeverityMeta(severity: ProblemSeverityLevel): {
  label: string;
  badgeClass: string;
  borderClass: string;
} {
  switch (severity) {
    case 'critical':
      return {
        label: 'حرج',
        badgeClass: 'bg-[#D64545] text-white',
        borderClass: 'border-[#D64545]/35',
      };
    case 'high':
      return {
        label: 'مرتفع',
        badgeClass: 'bg-[#FDF1F1] text-[#D64545] border border-[#D64545]/30',
        borderClass: 'border-[#D64545]/25',
      };
    case 'medium':
      return {
        label: 'متوسط',
        badgeClass: 'bg-[#E8F2FF] text-[#123B70] border border-[#2878D0]/30',
        borderClass: 'border-[#D8E2F0]',
      };
    default:
      return {
        label: 'منخفض',
        badgeClass: 'bg-[#F3F6FA] text-[#475569] border border-[#CBD5E1]',
        borderClass: 'border-[#D8E2F0]',
      };
  }
}

export function ProblemDetectionPanel({ report }: ProblemDetectionPanelProps) {
  const problemsById = new Map<string, DetectedProblemRecord>(
    report.problems.map((p) => [p.id, p])
  );

  return (
    <section
      aria-labelledby="problem-detection-heading"
      className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print-avoid-break"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#D8E2F0] pb-4">
        <div className="flex items-center gap-2.5">
          <SearchCheck className="h-5 w-5 text-[#D64545]" aria-hidden="true" />
          <h2 id="problem-detection-heading" className="text-lg font-bold text-[#123B70]">
            المشكلات المثبتة بالأدلة ({report.problemsCount})
          </h2>
        </div>
      </div>

      {/* Contradiction Warnings */}
      {report.contradictionWarningsAr.length > 0 && (
        <div className="mb-5 rounded-xl border border-[#2878D0]/30 bg-[#E8F2FF] p-4">
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-[#123B70]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#2878D0]" aria-hidden="true" />
            <span>تعارضات بيانات مرصودة</span>
          </div>
          <ul className="space-y-1 text-xs leading-relaxed text-[#1E293B]">
            {report.contradictionWarningsAr.map((w, i) => (
              <li key={i}>• {w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Healthy Store / Zero Problems State */}
      {report.problemsCount === 0 ? (
        <div className="rounded-xl border border-[#16865B]/25 bg-[#EBF7F2] p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#16865B]" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-bold text-[#16865B]">
                مؤشرات المتجر مستقرة دون مشكلات مرصودة
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#1E293B]">
                {report.healthyStoreMessageAr ||
                  'بناءً على البيانات المتوفرة، لم يتم رصد اختلالات جوهرية.'}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {report.problems.map((prob) => {
            const sev = getSeverityMeta(prob.severity);
            return (
              <article
                key={prob.id}
                className={`rounded-xl border bg-[#F3F6FA] p-5 ${sev.borderClass}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[#2878D0]">{prob.domainLabelAr}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${sev.badgeClass}`}>
                        {sev.label} ({prob.severityScore}/100)
                      </span>
                      <span className="rounded border border-[#D8E2F0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                        الثقة:{' '}
                        {prob.confidenceLevel === 'high'
                          ? 'عالية'
                          : prob.confidenceLevel === 'medium'
                            ? 'متوسطة'
                            : 'أولية'}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-[#123B70]">{prob.titleAr}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                      <strong className="text-[#123B70]">العَرَض:</strong>{' '}
                      {prob.symptomSummaryAr}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  {/* Root Causes */}
                  <div className="rounded-lg border border-[#D8E2F0] bg-white p-3.5">
                    <p className="mb-2 text-xs font-bold text-[#123B70]">الأسباب الجذرية:</p>
                    <ul className="space-y-2 text-xs">
                      {prob.rootCauses.map((rc) => (
                        <li key={rc.id} className="leading-relaxed">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                rc.status === 'confirmed'
                                  ? 'bg-[#FDF1F1] text-[#D64545]'
                                  : 'bg-[#E8F2FF] text-[#123B70]'
                              }`}
                            >
                              {rc.status === 'confirmed' ? 'سبب مؤكد' : 'سبب محتمل'}
                            </span>
                            <span className="font-semibold text-[#123B70]">{rc.causeAr}</span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#475569]">{rc.explanationAr}</p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Supporting Evidence */}
                  <div className="rounded-lg border border-[#D8E2F0] bg-white p-3.5">
                    <p className="mb-2 text-xs font-bold text-[#123B70]">الأدلة الداعمة:</p>
                    <ul className="space-y-1.5 text-xs text-[#475569]">
                      {prob.supportingEvidence.map((ev, idx) => (
                        <li key={idx} className="flex items-start gap-1.5 leading-relaxed">
                          <ShieldAlert
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              ev.isConfirmedFact ? 'text-[#16865B]' : 'text-[#2878D0]'
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {ev.labelAr}{' '}
                            <span className="text-[10px] text-[#64748B]">
                              ({ev.isConfirmedFact ? 'مؤكد' : 'تقدير'})
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 border-t border-[#F3F6FA] pt-2 text-[11px] text-[#475569]">
                      <strong className="text-[#123B70]">قاعدة الخطورة:</strong> {prob.severityRuleAr}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-col gap-2 border-t border-[#D8E2F0] pt-3 text-xs">
                  <p className="font-medium text-[#D64545]">
                    الأثر المالي: {prob.businessImpactAr}
                  </p>
                  <p className="font-semibold text-[#16865B]">
                    الإجراء الموصى به: {prob.recommendedActionAr}
                  </p>
                  {prob.missingInformationAr.length > 0 && (
                    <p className="flex items-start gap-1.5 text-[11px] text-[#475569]">
                      <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2878D0]" aria-hidden="true" />
                      <span>
                        <strong>معلومات ناقصة:</strong>{' '}
                        {prob.missingInformationAr.join(' · ')}
                      </span>
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Cross-Problem Causal Relationships */}
      {report.relationships.length > 0 && (
        <div className="mt-5 rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-bold text-[#123B70]">
            <GitBranch className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
            <span>العلاقات السببية بين المشكلات</span>
          </div>
          <ul className="space-y-1.5 text-xs text-[#475569]">
            {report.relationships.map((rel, i) => {
              const srcTitle = problemsById.get(rel.sourceProblemId)?.titleAr ?? rel.sourceProblemId;
              const dstTitle = problemsById.get(rel.targetProblemId)?.titleAr ?? rel.targetProblemId;
              return (
                <li key={i} className="leading-relaxed">
                  • <strong className="text-[#123B70]">{srcTitle}</strong> ←{' '}
                  <strong className="text-[#D64545]">{dstTitle}</strong>: {rel.explanationAr}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
