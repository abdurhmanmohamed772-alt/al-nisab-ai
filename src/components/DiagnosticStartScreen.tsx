/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  FileUp,
  MessageSquareText,
} from 'lucide-react';
import { SmartImportExtractedData } from '../core/nisab';
import { NisabLogo } from './NisabLogo';
import { SmartImportModal } from './SmartImportModal';

interface DiagnosticStartScreenProps {
  hasSavedSession: boolean;
  savedStoreName?: string;
  hasDraft?: boolean;
  draftStep?: number;
  onResumeDraft?: () => void;
  onStartWizard: () => void;
  onStartWizardWithImport: (extracted: SmartImportExtractedData) => void;
  onResumeSaved: () => void;
  onOpenChat: () => void;
  onBackToLanding: () => void;
}

export function DiagnosticStartScreen({
  hasSavedSession,
  savedStoreName,
  hasDraft = false,
  draftStep = 0,
  onResumeDraft,
  onStartWizard,
  onStartWizardWithImport,
  onResumeSaved,
  onOpenChat,
  onBackToLanding,
}: DiagnosticStartScreenProps) {
  const [importOpen, setImportOpen] = useState(false);

  return (
    <div dir="rtl" lang="ar" className="flex min-h-screen flex-col bg-[#F3F6FA] text-[#1E293B]">
      <header className="border-b border-[#D8E2F0] bg-[#FFFFFF]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <NisabLogo />
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#2878D0] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#1F63B0] transition-colors whitespace-nowrap shrink-0"
            >
              <MessageSquareText className="h-4 w-4" aria-hidden="true" />
              <span>المستشار الذكي</span>
            </button>
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-3.5 py-2 text-xs sm:text-sm font-medium text-[#475569] hover:text-[#123B70] hover:bg-[#F3F6FA] transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
              <span>الرئيسية</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 items-center px-4 py-10 sm:px-6">
        <div className="w-full rounded-2xl border border-[#D8E2F0] bg-[#FFFFFF] p-6 sm:p-10">
          <h1 className="text-balance text-2xl font-bold leading-snug text-[#123B70] sm:text-3xl">
            تشخيص المتجر (6 أسئلة)
          </h1>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onStartWizard}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#2878D0] px-7 py-3 text-sm font-bold text-white hover:bg-[#1F63B0] transition-colors whitespace-nowrap shrink-0"
            >
              <span>ابدأ التشخيص</span>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            {hasDraft && onResumeDraft && (
              <button
                type="button"
                onClick={onResumeDraft}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#2878D0]/35 bg-[#E8F2FF] px-5 py-3 text-sm font-bold text-[#123B70] hover:bg-[#D8E9FF] transition-colors whitespace-nowrap shrink-0"
              >
                <span>استكمال المسودة ({draftStep + 1} من 6)</span>
              </button>
            )}

            {hasSavedSession && (
              <button
                type="button"
                onClick={onResumeSaved}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#123B70] bg-[#FFFFFF] px-5 py-3 text-sm font-semibold text-[#123B70] hover:bg-[#E8F2FF] transition-colors whitespace-nowrap shrink-0"
              >
                <span>
                  آخر تشخيص محفوظ{savedStoreName ? ` (${savedStoreName})` : ''}
                </span>
              </button>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-[#D8E2F0] pt-5 text-xs font-semibold text-[#475569]">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 text-[#123B70] hover:text-[#2878D0] transition-colors whitespace-nowrap"
            >
              <FileUp className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
              <span>استيراد بيانات من ملف أو نص</span>
            </button>
          </div>
        </div>
      </main>

      <SmartImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onApply={(extracted) => onStartWizardWithImport(extracted)}
      />
    </div>
  );
}
