/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileUp,
  Loader2,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { SmartImportExtractedData } from '../core/nisab';
import { ApiClientError, smartImportFinancialText } from '../services/api';

interface SmartImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (data: SmartImportExtractedData) => void;
  titleAr?: string;
}

const EXTRACTED_FIELD_LABELS: Array<{
  key: keyof SmartImportExtractedData;
  label: string;
  unit?: string;
}> = [
  { key: 'storeName', label: 'اسم المتجر' },
  { key: 'monthlyRevenueSar', label: 'المبيعات الشهرية', unit: 'ر.س' },
  { key: 'monthlyOrdersCount', label: 'عدد الطلبات الشهرية', unit: 'طلب' },
  { key: 'averageSellingPriceSar', label: 'متوسط سعر الطلب', unit: 'ر.س' },
  { key: 'monthlyCogsSar', label: 'تكلفة المنتجات الشهرية', unit: 'ر.س' },
  { key: 'estimatedCogsPercent', label: 'نسبة التكلفة التقديرية', unit: '%' },
  { key: 'monthlyFixedOpexSar', label: 'المصاريف الثابتة الشهرية', unit: 'ر.س' },
  { key: 'monthlyMarketingSpendSar', label: 'ميزانية الإعلانات', unit: 'ر.س' },
  { key: 'unitPackagingCostSar', label: 'تكلفة التغليف للطلب', unit: 'ر.س' },
  { key: 'unitShippingCostSar', label: 'تكلفة الشحن للطلب', unit: 'ر.س' },
  { key: 'paymentFeePercent', label: 'رسوم بوابة الدفع', unit: '%' },
  { key: 'returnRatePercent', label: 'نسبة المرتجعات', unit: '%' },
  { key: 'available90DayBudgetSar', label: 'ميزانية 90 يوماً', unit: 'ر.س' },
];

export function SmartImportModal({
  isOpen,
  onClose,
  onApply,
  titleAr = 'استيراد بيانات (CSV / نص)',
}: SmartImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryCountdown, setRetryCountdown] = useState<number>(0);
  const [extracted, setExtracted] = useState<SmartImportExtractedData | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setRetryCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryCountdown]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isAnalyzing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isAnalyzing, onClose]);

  if (!isOpen) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setRetryCountdown(0);
    setExtracted(null);

    if (file.size > 150 * 1024) {
      setErrorMsg('حجم الملف يتجاوز 150 كيلوبايت. يرجى اختصار الجدول أو نسخ الخلاصة فقط.');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      } catch {
        text = new TextDecoder('windows-1256').decode(buffer);
      }
      setFileName(file.name);
      setRawText(text.slice(0, 38_000));
    } catch {
      setErrorMsg('تعذر قراءة الملف المرفق. تأكد أنه ملف نصي أو CSV صالح.');
    }
  };

  const handleAnalyze = async () => {
    if (isAnalyzing) return;
    const trimmed = rawText.trim();
    if (trimmed.length < 6) {
      setErrorMsg('الصق ملخص مبيعاتك أو ارفع ملف CSV/TXT أولاً.');
      return;
    }

    setIsAnalyzing(true);
    setErrorMsg(null);
    setRetryCountdown(0);
    setExtracted(null);

    try {
      const res = await smartImportFinancialText(trimmed);
      setExtracted(res.extracted);
    } catch (err: unknown) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
        setRetryCountdown(err.retryAfterSeconds ?? 0);
      } else {
        setErrorMsg('تعذر تحليل البيانات المستوردة حالياً. تم الحفاظ على النص، حاول مرة أخرى.');
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const populatedItems = extracted
    ? EXTRACTED_FIELD_LABELS.filter((item) => {
        const val = extracted[item.key];
        return val !== null && val !== undefined && val !== '';
      })
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="smart-import-title"
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#123B70]/45 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!isAnalyzing) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[#D8E2F0] bg-[#FFFFFF] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D8E2F0] bg-[#F3F6FA] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#123B70] text-white">
              <FileUp className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 id="smart-import-title" className="text-sm font-bold text-[#123B70]">
              {titleAr}
            </h2>
          </div>

          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-lg p-1.5 text-[#475569] hover:bg-[#E8F2FF] hover:text-[#123B70] disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5">
          {/* File Upload Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F3F6FA] px-4 py-3">
            <div className="flex items-center gap-2.5 text-xs text-[#123B70]">
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#2878D0]" aria-hidden="true" />
              <span>
                {fileName ? (
                  <strong className="font-semibold text-[#16865B]">تم تحميل: {fileName}</strong>
                ) : (
                  'ملف CSV أو TXT'
                )}
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#123B70] hover:border-[#2878D0] hover:bg-[#E8F2FF] transition-colors whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
              <span>اختيار ملف</span>
            </button>
          </div>

          {/* Raw Text Composer */}
          <div>
            <label
              htmlFor="smart-import-textarea"
              className="mb-1.5 block text-xs font-semibold text-[#123B70]"
            >
              ملخص المبيعات والتكاليف
            </label>
            <textarea
              id="smart-import-textarea"
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              disabled={isAnalyzing}
              placeholder="الصق ملخص المبيعات والتكاليف هنا..."
              className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] p-3 text-xs leading-relaxed text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:outline-none disabled:bg-[#F3F6FA]"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-[#D64545]/30 bg-[#FDF1F1] p-3 text-xs text-[#D64545]"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="flex-1 space-y-1">
                  <p>{errorMsg}</p>
                  {retryCountdown > 0 && (
                    <p className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums text-[#123B70]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>إتاحة إعادة المحاولة خلال {retryCountdown} ثانية</span>
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={isAnalyzing || retryCountdown > 0 || rawText.trim().length < 6}
                onClick={() => void handleAnalyze()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#2878D0] px-3 py-1.5 font-semibold text-white hover:bg-[#1F63B0] disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {retryCountdown > 0
                    ? `إعادة المحاولة (${retryCountdown} ث)`
                    : 'إعادة المحاولة'}
                </span>
              </button>
            </div>
          )}

          {/* Extracted Preview */}
          {extracted && (
            <div className="space-y-3 rounded-xl border border-[#16865B]/25 bg-[#EBF7F2] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#16865B]">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>تم استخراج {populatedItems.length} حقول</span>
                </span>
                {extracted.currencyCode && (
                  <span className="rounded bg-[#FFFFFF] px-2 py-0.5 font-mono text-[11px] text-[#123B70]">
                    العملة: {extracted.currencyCode}
                  </span>
                )}
              </div>

              <p className="text-xs leading-relaxed text-[#1E293B]">
                {extracted.extractionNotesAr}
              </p>

              {extracted.integrityWarningsAr && extracted.integrityWarningsAr.length > 0 && (
                <div
                  role="alert"
                  className="space-y-1.5 rounded-lg border border-[#D64545]/30 bg-[#FDF1F1] p-3 text-xs text-[#D64545]"
                >
                  <p className="font-bold">تنبيهات تتطلب مراجعة:</p>
                  <ul className="space-y-1">
                    {extracted.integrityWarningsAr.map((warn, wIdx) => (
                      <li key={wIdx}>• {warn}</li>
                    ))}
                  </ul>
                </div>
              )}

              {populatedItems.length > 0 && (
                <div className="grid gap-2 border-t border-[#16865B]/15 pt-3 sm:grid-cols-2">
                  {populatedItems.map((item) => {
                    const val = extracted[item.key];
                    return (
                      <div
                        key={item.key}
                        className="flex items-center justify-between rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-3 py-2 text-xs"
                      >
                        <span className="text-[#475569]">{item.label}</span>
                        <span className="font-mono font-bold tabular-nums text-[#123B70]">
                          {typeof val === 'number'
                            ? new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(
                                val
                              )
                            : String(val)}
                          {item.unit ? ` ${item.unit}` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D8E2F0] bg-[#F3F6FA] px-5 py-3.5">
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={onClose}
            className="rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-4 py-2 text-xs font-medium text-[#475569] hover:text-[#123B70] disabled:opacity-50"
          >
            إلغاء
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={isAnalyzing || rawText.trim().length < 6}
              onClick={() => void handleAnalyze()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#123B70] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#123B70] hover:bg-[#E8F2FF] disabled:opacity-50"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2878D0]" aria-hidden="true" />
                  <span>جاري التحليل...</span>
                </>
              ) : (
                <>
                  <FileUp className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
                  <span>{extracted ? 'إعادة التحليل' : 'تحليل واستخراج الأرقام'}</span>
                </>
              )}
            </button>

            {extracted && (
              <button
                type="button"
                onClick={() => {
                  onApply(extracted);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2878D0] px-5 py-2 text-xs font-bold text-white hover:bg-[#1F63B0]"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>تعبئة الحقول</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
