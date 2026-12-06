/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Info,
  Scale,
  TrendingUp,
} from 'lucide-react';
import {
  FinancialAnalysisReport,
  FinancialMetricStatus,
  FinancialMetricValue,
} from '../core/nisab';

interface FinancialEnginePanelProps {
  report: FinancialAnalysisReport;
}

function formatMetricValue(metric: FinancialMetricValue): string {
  if (metric.value === null) {
    return metric.status === 'not_applicable' ? 'غير منطبق' : 'بيان ناقص';
  }
  const formatted = new Intl.NumberFormat('ar-EG', {
    maximumFractionDigits: 2,
  }).format(metric.value);
  if (metric.unit === '%') return `${formatted}%`;
  if (metric.unit === 'SAR' || metric.unit === 'currency') return `${formatted} ر.س`;
  return formatted;
}

function getStatusBadge(status: FinancialMetricStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'verified':
      return {
        label: 'محسوب فعلياً',
        className: 'bg-[#EBF7F2] text-[#16865B] border-[#16865B]/25',
      };
    case 'estimated':
      return {
        label: 'تقدير استرشادي',
        className: 'bg-[#E8F2FF] text-[#123B70] border-[#2878D0]/30',
      };
    case 'partial':
      return {
        label: 'جزئي',
        className: 'bg-[#E8F2FF] text-[#123B70] border-[#2878D0]/30',
      };
    case 'not_applicable':
      return {
        label: 'غير منطبق',
        className: 'bg-[#F3F6FA] text-[#475569] border-[#CBD5E1]',
      };
    default:
      return {
        label: 'بيان ناقص',
        className: 'bg-[#FDF1F1] text-[#D64545] border-[#D64545]/25',
      };
  }
}

export function FinancialEnginePanel({ report }: FinancialEnginePanelProps) {
  const { currentPeriod, periodComparison, configWarningsAr, risks, insightsAr } = report;

  const coreMetrics: FinancialMetricValue[] = [
    currentPeriod.totalRevenue,
    currentPeriod.cogs,
    currentPeriod.operatingExpenses,
    currentPeriod.totalExpenses,
    currentPeriod.grossProfit,
    currentPeriod.grossProfitMarginPercent,
    currentPeriod.netProfit,
    currentPeriod.netProfitMarginPercent,
    currentPeriod.averageOrderValue,
  ];

  const be = currentPeriod.breakEven;

  return (
    <section
      aria-labelledby="financial-engine-heading"
      className="rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 print-avoid-break"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#D8E2F0] pb-4">
        <div className="flex items-center gap-2.5">
          <Banknote className="h-5 w-5 text-[#2878D0]" aria-hidden="true" />
          <h2 id="financial-engine-heading" className="text-lg font-bold text-[#123B70]">
            الأداء المالي ونقطة التعادل ({currentPeriod.periodLabel})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-md border border-[#D8E2F0] bg-[#F3F6FA] px-2.5 py-1 font-medium text-[#475569]">
            {report.config.currencyLabelAr}
          </span>
          <span className="rounded-md border border-[#D8E2F0] bg-[#F3F6FA] px-2.5 py-1 font-mono font-bold tabular-nums text-[#123B70]">
            اكتمال مالي: {report.dataCompletenessPercent}%
          </span>
        </div>
      </div>

      {/* Config / Tax Notices */}
      {configWarningsAr.length > 0 && (
        <div className="mb-5 rounded-xl border border-[#2878D0]/25 bg-[#E8F2FF] p-4">
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-[#123B70]">
            <Info className="h-4 w-4 shrink-0 text-[#2878D0]" aria-hidden="true" />
            <span>الضرائب والأساس المحاسبي</span>
          </div>
          <ul className="space-y-1 text-xs leading-relaxed text-[#475569]">
            {configWarningsAr.map((warn, idx) => (
              <li key={idx}>• {warn}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Core 9 Financial Metrics Grid */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {coreMetrics.map((metric) => {
          const badge = getStatusBadge(metric.status);
          const isLoss = metric.value !== null && metric.value < 0;
          return (
            <article
              key={metric.key}
              className="flex flex-col justify-between rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-xs font-bold text-[#123B70]">{metric.labelAr}</h3>
                  <span
                    className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </div>
                <p
                  className={`mt-2 font-mono text-xl font-bold tabular-nums ${
                    metric.value === null
                      ? 'text-[#D64545]'
                      : isLoss
                        ? 'text-[#D64545]'
                        : 'text-[#123B70]'
                  }`}
                >
                  {formatMetricValue(metric)}
                </p>
              </div>
              <div className="mt-3 border-t border-[#D8E2F0] pt-2.5 text-[11px] leading-relaxed text-[#475569]">
                <p className="font-semibold text-[#123B70]">{metric.explanationAr}</p>
                <p className="mt-1 text-[#64748B]">المعادلة: {metric.formulaAr}</p>
              </div>
            </article>
          );
        })}
      </div>

      {/* Store-Level Break-Even + Cross-Period Comparison */}
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#123B70]">نقطة التعادل الشهرية</h3>
            </div>
            <span
              className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                be.status === 'calculated'
                  ? 'border-[#16865B]/25 bg-[#EBF7F2] text-[#16865B]'
                  : be.status === 'unreachable_negative_margin'
                    ? 'border-[#D64545]/25 bg-[#FDF1F1] text-[#D64545]'
                    : 'border-[#CBD5E1] bg-white text-[#475569]'
              }`}
            >
              {be.status === 'calculated'
                ? 'محسوبة'
                : be.status === 'unreachable_negative_margin'
                  ? 'هامش مساهمة سالب'
                  : be.status === 'zero_revenue'
                    ? 'إيراد صفري'
                    : 'بيانات غير مكتملة'}
            </span>
          </div>

          {be.breakEvenRevenueSar !== null ? (
            <div className="mt-3 flex flex-wrap items-baseline gap-6">
              <div>
                <p className="text-[11px] text-[#475569]">مبيعات التعادل</p>
                <p className="font-mono text-xl font-bold tabular-nums text-[#123B70]">
                  {new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(
                    be.breakEvenRevenueSar
                  )}{' '}
                  ر.س
                </p>
              </div>
              {be.breakEvenOrders !== null && (
                <div>
                  <p className="text-[11px] text-[#475569]">عدد الطلبات للتعادل</p>
                  <p className="font-mono text-lg font-bold tabular-nums text-[#16865B]">
                    {be.breakEvenOrders} طلب
                  </p>
                </div>
              )}
            </div>
          ) : null}

          <p className="mt-2.5 text-xs leading-relaxed text-[#475569]">{be.explanationAr}</p>
          <p className="mt-1 text-[11px] text-[#64748B]">المعادلة: {be.formulaAr}</p>
        </div>

        <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#123B70]">المقارنة الزمنية</h3>
            </div>
            {periodComparison.hasPreviousPeriod && periodComparison.previousPeriodLabel && (
              <span className="text-[11px] font-semibold text-[#475569]">
                مقابل: {periodComparison.previousPeriodLabel}
              </span>
            )}
          </div>

          {periodComparison.hasPreviousPeriod ? (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-lg border border-[#D8E2F0] bg-white p-2.5">
                  <p className="text-[11px] text-[#475569]">تغير الإيرادات</p>
                  <p
                    className={`mt-1 flex items-center gap-1 font-mono text-sm font-bold tabular-nums ${
                      (periodComparison.revenueDeltaPercent ?? 0) < 0
                        ? 'text-[#D64545]'
                        : 'text-[#16865B]'
                    }`}
                  >
                    {(periodComparison.revenueDeltaPercent ?? 0) < 0 ? (
                      <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {periodComparison.revenueDeltaPercent !== null
                        ? `${periodComparison.revenueDeltaPercent}%`
                        : '—'}
                    </span>
                  </p>
                </div>

                <div className="rounded-lg border border-[#D8E2F0] bg-white p-2.5">
                  <p className="text-[11px] text-[#475569]">تغير المصروفات</p>
                  <p
                    className={`mt-1 font-mono text-sm font-bold tabular-nums ${
                      periodComparison.unusualExpenseSpikeDetected
                        ? 'text-[#D64545]'
                        : 'text-[#123B70]'
                    }`}
                  >
                    {periodComparison.expensesDeltaPercent !== null
                      ? `${periodComparison.expensesDeltaPercent > 0 ? '+' : ''}${
                          periodComparison.expensesDeltaPercent
                        }%`
                      : '—'}
                  </p>
                </div>

                <div className="rounded-lg border border-[#D8E2F0] bg-white p-2.5">
                  <p className="text-[11px] text-[#475569]">فارق صافي الربح</p>
                  <p
                    className={`mt-1 font-mono text-sm font-bold tabular-nums ${
                      (periodComparison.netProfitDeltaSar ?? 0) < 0
                        ? 'text-[#D64545]'
                        : 'text-[#16865B]'
                    }`}
                  >
                    {periodComparison.netProfitDeltaSar !== null
                      ? `${periodComparison.netProfitDeltaSar > 0 ? '+' : ''}${
                          periodComparison.netProfitDeltaSar
                        } ر.س`
                      : '—'}
                  </p>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-[#123B70]">
                {periodComparison.summaryAr}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-[#475569]">
              {periodComparison.summaryAr}
            </p>
          )}
        </div>
      </div>

      {/* Insights & Risks */}
      {(insightsAr.length > 0 || risks.length > 0) && (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
            <h3 className="mb-2 text-xs font-bold text-[#123B70]">ملخص القراءة المالية</h3>
            <ul className="space-y-1.5 text-xs leading-relaxed text-[#475569]">
              {insightsAr.map((ins, i) => (
                <li key={i}>• {ins}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-[#D8E2F0] bg-[#F3F6FA] p-4">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#D64545]">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>التنبيهات المالية ({risks.length})</span>
            </h3>
            {risks.length === 0 ? (
              <p className="text-xs text-[#16865B]">لا توجد مخاطر مالية حرجة مرصودة.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {risks.map((r) => (
                  <li
                    key={r.id}
                    className="rounded-lg border border-[#D8E2F0] bg-white p-2.5 leading-relaxed"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#123B70]">{r.titleAr}</span>
                      <span
                        className={`text-[10px] font-bold ${
                          r.severity === 'critical'
                            ? 'text-[#D64545]'
                            : r.severity === 'high'
                              ? 'text-[#2878D0]'
                              : 'text-[#475569]'
                        }`}
                      >
                        {r.severity === 'critical'
                          ? 'حرج'
                          : r.severity === 'high'
                            ? 'مرتفع'
                            : r.severity === 'medium'
                              ? 'متوسط'
                              : 'منخفض'}
                      </span>
                    </div>
                    <p className="mt-1 text-[#475569]">{r.explanationAr}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
