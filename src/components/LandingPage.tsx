/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ArrowLeft, LayoutDashboard, MessageSquareText } from 'lucide-react';
import { useAuthSession } from '../context/AuthSessionProvider';
import { HeaderAccountControl } from './HeaderAccountControl';
import { NisabLogo } from './NisabLogo';

interface LandingPageProps {
  hasSavedSession: boolean;
  savedStoreName?: string;
  hasDraft?: boolean;
  draftStep?: number;
  onStartDiagnostic: () => void;
  onResumeDraft?: () => void;
  onOpenDashboard: () => void;
  onOpenChat: () => void;
  onContinueAsGuest?: () => void;
  onAfterLogout?: () => void;
}

export function LandingPage({
  hasSavedSession,
  savedStoreName,
  hasDraft = false,
  draftStep = 0,
  onStartDiagnostic,
  onResumeDraft,
  onOpenDashboard,
  onOpenChat,
  onContinueAsGuest,
  onAfterLogout,
}: LandingPageProps) {
  const { user, openClaimModal } = useAuthSession();

  return (
    <div dir="rtl" lang="ar" className="flex min-h-screen flex-col bg-[#F3F6FA] text-[#1E293B]">
      {/* Top Bar (RTL, zero clipping) */}
      <header className="border-b border-[#D8E2F0] bg-[#FFFFFF]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:flex-nowrap sm:gap-6 sm:px-6">
          <div className="shrink-0">
            <NisabLogo />
          </div>

          <nav
            aria-label="التنقل الرئيسي"
            className="flex items-center gap-4 text-xs sm:gap-6 sm:text-sm font-medium text-[#475569]"
          >
            {hasSavedSession && (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="hover:text-[#123B70] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                نتائج التشخيص
              </button>
            )}
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex items-center gap-1.5 font-semibold text-[#123B70] hover:text-[#2878D0] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              <MessageSquareText className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
              <span>المستشار الذكي</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <HeaderAccountControl
              onContinueAsGuest={onContinueAsGuest}
              onAfterLogout={onAfterLogout}
            />
          </div>
        </div>
      </header>

      {/* Main Entry */}
      <main className="mx-auto flex w-full max-w-3xl flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full rounded-2xl border border-[#D8E2F0] bg-[#FFFFFF] p-8 text-center sm:p-12">
          <h1 className="text-3xl font-bold text-[#123B70] sm:text-4xl">نِصاب</h1>
          <p className="mt-3 text-base text-[#475569] sm:text-lg">
            شخّص مشكلات متجرك واكتشف الحلول.
          </p>

          <div className="mt-8 flex flex-col items-center">
            <button
              type="button"
              onClick={onStartDiagnostic}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#2878D0] px-8 py-3 text-sm font-bold text-white hover:bg-[#1F63B0] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#123B70]"
            >
              <span>ابدأ التشخيص</span>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            {user.isGuest && (
              <p className="mt-3 text-xs sm:text-sm text-[#64748B]">
                لديك حساب سابق؟{' '}
                <button
                  type="button"
                  onClick={() => openClaimModal('manual')}
                  className="font-semibold text-[#2878D0] hover:text-[#123B70] underline underline-offset-4 transition-colors"
                >
                  سجّل دخولك
                </button>
              </p>
            )}

            {(hasDraft || hasSavedSession) && (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {hasDraft && onResumeDraft && (
                  <button
                    type="button"
                    onClick={onResumeDraft}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#2878D0]/40 bg-[#E8F2FF] px-5 py-2.5 text-sm font-semibold text-[#123B70] hover:bg-[#D8E9FF] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>استكمال المسودة ({draftStep + 1} من 6)</span>
                  </button>
                )}

                {hasSavedSession && (
                  <button
                    type="button"
                    onClick={onOpenDashboard}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#123B70] bg-[#FFFFFF] px-5 py-2.5 text-sm font-semibold text-[#123B70] hover:bg-[#E8F2FF] transition-colors whitespace-nowrap shrink-0"
                  >
                    <LayoutDashboard className="h-4 w-4 text-[#2878D0]" aria-hidden="true" />
                    <span>
                      نتائج التشخيص{savedStoreName ? ` (${savedStoreName})` : ''}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
