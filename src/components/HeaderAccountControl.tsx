/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  Cloud,
  Download,
  LogOut,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useAuthSession } from '../context/AuthSessionProvider';

interface HeaderAccountControlProps {
  onAfterLogout?: () => void;
  onContinueAsGuest?: () => void;
  compact?: boolean;
}

export function HeaderAccountControl({
  onAfterLogout,
  onContinueAsGuest,
  compact = false,
}: HeaderAccountControlProps) {
  const {
    user,
    authStatus,
    authCapabilities,
    pendingGuestTransfer,
    openClaimModal,
    enterGuestMode,
    exportBackupJson,
    transferPendingGuestData,
    logout,
  } = useAuthSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setStatusNote(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setStatusNote(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  if (user.isGuest) {
    const isPendingVerify = authStatus === 'pending_email_verification';
    return (
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            enterGuestMode();
            onContinueAsGuest?.();
          }}
          title="الدخول الفوري بوضع الضيف المؤقت دون بريد أو كلمة مرور"
          className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-[#F1F5F9] px-3 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#E2E8F0] hover:text-[#1E293B] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#123B70]"
        >
          ضيف
        </button>

        <button
          type="button"
          onClick={() => openClaimModal('manual')}
          className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-[#2878D0] text-xs font-semibold text-white hover:bg-[#1F63B0] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#123B70] ${
            compact ? 'px-3.5 py-1.5' : 'px-4 py-1.5'
          }`}
        >
          {isPendingVerify && (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#FDE68A]" aria-hidden="true" />
          )}
          <span>{isPendingVerify ? 'إكمال التحقق' : 'تسجيل الدخول'}</span>
        </button>
      </div>
    );
  }

  const handleExportJson = () => {
    const res = exportBackupJson();
    setStatusNote(`تم تصدير النسخة الاحتياطية (${res.exportedCount} تشخيص)`);
    window.setTimeout(() => {
      setStatusNote(null);
      setMenuOpen(false);
    }, 1800);
  };

  const handleTransferGuest = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      const res = await transferPendingGuestData();
      if (res) {
        setStatusNote(
          `تم نقل بيانات الضيف (${res.transferredDiagnosticsCount} تشخيص) إلى حسابك.`
        );
      }
    } catch (err) {
      setStatusNote(
        err instanceof Error ? err.message : 'تعذر نقل بيانات الضيف حالياً.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleCloudStatusClick = () => {
    setStatusNote(
      authCapabilities.supabaseConfigured
        ? 'حسابك مربوط ومزامن سحابياً عبر Supabase مع حماية ملكية البيانات.'
        : 'المزامنة السحابية غير مفعّلة في إعدادات البيئة الحالية — بياناتك محفوظة بأمان على الخادم.'
    );
  };

  const handleLogout = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setMenuOpen(false);
    setStatusNote(null);
    try {
      await logout();
      onAfterLogout?.();
    } finally {
      setIsBusy(false);
    }
  };

  const accountBadgeLabel =
    user.authProvider === 'google' ? 'Google موثّق' : 'بريد موثّق';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => {
          setMenuOpen((prev) => !prev);
          setStatusNote(null);
        }}
        className="inline-flex min-h-[38px] max-w-[235px] items-center gap-2 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#123B70] hover:border-[#2878D0] hover:bg-[#F3F6FA] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#123B70]"
      >
        <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#16865B]" aria-hidden="true" />
        <span className="truncate">{user.storeName || user.contact || 'حسابي'}</span>
        <span className="shrink-0 rounded bg-[#E8F2FF] px-1.5 py-0.5 text-[10px] font-bold text-[#123B70] border border-[#2878D0]/25">
          {accountBadgeLabel}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#475569] transition-transform ${
            menuOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {menuOpen && (
        <div
          role="menu"
          dir="rtl"
          aria-label="خيارات الحساب"
          className="absolute left-0 z-40 mt-2 w-68 overflow-hidden rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] shadow-lg"
        >
          <div className="border-b border-[#D8E2F0] bg-[#F8FAFC] px-3.5 py-2.5">
            <p className="truncate text-xs font-bold text-[#123B70]">
              {user.storeName || 'حساب التاجر'}
            </p>
            <p dir="ltr" className="truncate text-right text-[11px] text-[#64748B]">
              {user.contact}
            </p>
          </div>

          <div className="p-1.5 space-y-0.5">
            {pendingGuestTransfer?.eligible && (
              <button
                type="button"
                role="menuitem"
                disabled={isBusy}
                onClick={() => void handleTransferGuest()}
                className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#E8F2FF] px-3 py-2 text-start text-xs font-bold text-[#123B70] hover:bg-[#D8E9FF] transition-colors disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-2">
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#2878D0]" aria-hidden="true" />
                  <span>نقل بيانات الضيف المعلقة</span>
                </span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={handleExportJson}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#1E293B] hover:bg-[#F3F6FA] hover:text-[#123B70] transition-colors"
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-[#2878D0]" aria-hidden="true" />
              <span>تصدير نسخة احتياطية JSON</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={handleCloudStatusClick}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#475569] hover:bg-[#F3F6FA] transition-colors"
            >
              <span className="inline-flex items-center gap-2.5">
                <Cloud
                  className={`h-3.5 w-3.5 shrink-0 ${
                    authCapabilities.supabaseConfigured ? 'text-[#16865B]' : 'text-[#64748B]'
                  }`}
                  aria-hidden="true"
                />
                <span>المزامنة السحابية</span>
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  authCapabilities.supabaseConfigured
                    ? 'bg-[#ECFDF5] text-[#16865B]'
                    : 'bg-[#F1F5F9] text-[#64748B]'
                }`}
              >
                {authCapabilities.supabaseConfigured ? 'مفعّلة' : 'غير مهيأة'}
              </span>
            </button>

            <div className="my-1 border-t border-[#E2E8F0]" />

            <button
              type="button"
              role="menuitem"
              disabled={isBusy}
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#D64545] hover:bg-[#FDF1F1] transition-colors disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>تسجيل الخروج</span>
            </button>
          </div>

          {statusNote && (
            <div className="border-t border-[#D8E2F0] bg-[#E8F2FF]/70 px-3.5 py-2 text-[11px] leading-relaxed font-medium text-[#123B70]">
              {statusNote}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
