/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Menu,
  X,
} from 'lucide-react';
import {
  ClarificationResolutionInput,
  ConversationalDiagnosticState,
  DiagnosticSessionRecord,
  NisabDiagnosticAnswers,
  ResolvedClarificationRecord,
} from './core/nisab';
import {
  BackendChatMessage,
  bootstrapSession,
  DiagnosticDraftPayload,
  resetClientSessionToken,
  resolveClarificationOnServer,
  saveDiagnosticDraftToServer,
  saveDiagnosticToServer,
} from './services/api';
import {
  SavedDiagnosticEntry,
  useAuthSession,
} from './context/AuthSessionProvider';
import { AccountClaimModal } from './components/AccountClaimModal';
import { ChatWorkspace } from './components/ChatWorkspace';
import { DashboardView } from './components/DashboardView';
import { DiagnosticWizard } from './components/DiagnosticWizard';
import { HeaderAccountControl } from './components/HeaderAccountControl';
import { LandingPage } from './components/LandingPage';
import { NisabLogo } from './components/NisabLogo';

type ScreenView = 'landing' | 'wizard' | 'dashboard' | 'chat';

function isSampleOrDemoAnswers(answers?: NisabDiagnosticAnswers | null): boolean {
  if (!answers) return false;
  const storeName = answers.q1BusinessProfile?.storeName?.trim() ?? '';
  const unitName = answers.q3CogsPricing?.unitExample?.productNameAr?.trim() ?? '';
  return (
    storeName === 'متجر رواد للعناية والهدايا (نموذج تجريبي)' ||
    storeName === 'براند عبايات (حالة دراسية تجريبية)' ||
    storeName.includes('(نموذج تجريبي)') ||
    storeName.includes('(حالة دراسية تجريبية)') ||
    unitName === 'عباية (مثال تشخيصي)'
  );
}

function isSampleOrDemoDiagnostic(record?: DiagnosticSessionRecord | null): boolean {
  if (!record) return false;
  if (
    record.sessionId === 'demo-sample-store' ||
    record.sessionId === 'abaya-case-study-local'
  ) {
    return true;
  }
  return isSampleOrDemoAnswers(record.answers);
}

function dedupeChatMessages(messages: BackendChatMessage[]): BackendChatMessage[] {
  const seenIds = new Set<string>();
  const seenRequestRole = new Set<string>();
  const deduped: BackendChatMessage[] = [];

  for (const msg of messages) {
    if (seenIds.has(msg.id)) continue;
    if (msg.clientRequestId) {
      const reqKey = `${msg.role}:${msg.clientRequestId}`;
      if (seenRequestRole.has(reqKey)) continue;
      seenRequestRole.add(reqKey);
    }
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      prev.role === msg.role &&
      msg.role === 'assistant' &&
      prev.content.trim() === msg.content.trim()
    ) {
      continue;
    }
    seenIds.add(msg.id);
    deduped.push(msg);
  }

  return deduped;
}

export default function App() {
  const {
    user,
    authStatus,
    isAuthInitialized,
    authBannerError,
    clearAuthBannerError,
    diagnosticsHistory,
    activeHistoryEntryId,
    setActiveHistoryEntryId,
    saveDiagnosticToHistory,
    syncInitialDiagnosticIfEmpty,
    deleteDiagnosticEntry,
    openClaimModal,
    hydrateFromBootstrap,
    workspaceRestoration,
    clearWorkspaceRestoration,
    pendingGuestTransfer,
    transferPendingGuestData,
    dismissPendingGuestTransfer,
  } = useAuthSession();

  const [screen, setScreen] = useState<ScreenView>('landing');
  const [wizardInitialStep, setWizardInitialStep] = useState<number>(0);
  const [wizardMode, setWizardMode] = useState<'fresh' | 'edit'>('fresh');
  const [wizardPrefillAnswers, setWizardPrefillAnswers] =
    useState<NisabDiagnosticAnswers | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);

  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [savedSession, setSavedSession] = useState<DiagnosticSessionRecord | null>(null);
  const [savedDraft, setSavedDraft] = useState<DiagnosticDraftPayload | null>(null);
  const [conversationalDiagnostic, setConversationalDiagnostic] =
    useState<ConversationalDiagnosticState | null>(null);
  const [chatMessages, setChatMessages] = useState<BackendChatMessage[]>([]);
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);

  const diagnosticsHistoryRef = useRef<SavedDiagnosticEntry[]>(diagnosticsHistory);
  diagnosticsHistoryRef.current = diagnosticsHistory;

  const syncInitialRef = useRef(syncInitialDiagnosticIfEmpty);
  syncInitialRef.current = syncInitialDiagnosticIfEmpty;

  const hydrateRef = useRef(hydrateFromBootstrap);
  hydrateRef.current = hydrateFromBootstrap;

  const [isTransferringGuest, setIsTransferringGuest] = useState<boolean>(false);

  const loadSessionFromServer = useCallback(async () => {
    setIsBootstrapping(true);
    setBootstrapError(null);
    try {
      const data = await bootstrapSession();
      if (data.authenticatedUser) {
        hydrateRef.current({
          authenticatedUser: data.authenticatedUser,
          accountDiagnostics: data.accountDiagnostics,
          eligibleGuestSession: data.eligibleGuestSession,
        });
      }

      const validDiagnostic = isSampleOrDemoDiagnostic(data.diagnostic)
        ? null
        : data.diagnostic;
      const validDraft =
        data.diagnosticDraft && !isSampleOrDemoAnswers(data.diagnosticDraft.answers)
          ? data.diagnosticDraft
          : null;

      if (validDiagnostic) {
        setSavedSession(validDiagnostic);
        syncInitialRef.current(validDiagnostic);
      } else if (data.authenticatedUser) {
        setSavedSession(data.accountDiagnostics?.[0]?.record ?? null);
      } else if (diagnosticsHistoryRef.current.length > 0) {
        setSavedSession(diagnosticsHistoryRef.current[0].record);
      } else {
        setSavedSession(null);
      }

      setSavedDraft(validDraft);
      setConversationalDiagnostic(data.conversationalDiagnostic ?? null);
      setChatMessages(dedupeChatMessages(data.chatMessages));
    } catch (err: unknown) {
      if (diagnosticsHistoryRef.current.length > 0) {
        setSavedSession(diagnosticsHistoryRef.current[0].record);
      }
      setBootstrapError(
        err instanceof Error
          ? err.message
          : 'تعذر الاتصال بخادم الجلسات حالياً.'
      );
    } finally {
      setIsBootstrapping(false);
    }
  }, []);

  useEffect(() => {
    if (!isAuthInitialized) return;
    void loadSessionFromServer();
  }, [isAuthInitialized, loadSessionFromServer]);

  useEffect(() => {
    if (!workspaceRestoration) return;
    const activeDiag =
      workspaceRestoration.diagnostics.find(
        (d) => d.id === workspaceRestoration.activeDiagnosticId
      )?.record ??
      workspaceRestoration.diagnostics[0]?.record ??
      null;
    const validDiag = isSampleOrDemoDiagnostic(activeDiag) ? null : activeDiag;
    const validDraft =
      workspaceRestoration.diagnosticDraft &&
      !isSampleOrDemoAnswers(workspaceRestoration.diagnosticDraft.answers)
        ? workspaceRestoration.diagnosticDraft
        : null;

    setSavedSession(validDiag);
    setSavedDraft(validDraft);
    setConversationalDiagnostic(workspaceRestoration.conversationalDiagnostic ?? null);
    setChatMessages(dedupeChatMessages(workspaceRestoration.chatMessages ?? []));
    clearWorkspaceRestoration();
  }, [workspaceRestoration, clearWorkspaceRestoration]);

  useEffect(() => {
    if (!actionError) return;
    const timer = window.setTimeout(() => setActionError(null), 5000);
    return () => window.clearTimeout(timer);
  }, [actionError]);

  useEffect(() => {
    if (!statusBanner) return;
    const timer = window.setTimeout(() => setStatusBanner(null), 4500);
    return () => window.clearTimeout(timer);
  }, [statusBanner]);

  const handleOpenWizardEdit = (stepIndex = 0) => {
    setWizardPrefillAnswers(null);
    setWizardInitialStep(stepIndex);
    setWizardMode(savedSession ? 'edit' : 'fresh');
    setMobileNavOpen(false);
    setActionError(null);
    setScreen('wizard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRestartFreshWizard = () => {
    setWizardPrefillAnswers(null);
    setWizardInitialStep(0);
    setWizardMode('fresh');
    setMobileNavOpen(false);
    setActionError(null);
    setScreen('wizard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleResumeDraftWizard = () => {
    if (!savedDraft) return;
    setWizardPrefillAnswers(savedDraft.answers);
    setWizardInitialStep(savedDraft.stepIndex);
    setWizardMode('fresh');
    setMobileNavOpen(false);
    setActionError(null);
    setScreen('wizard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveWizardDraft = useCallback(
    (stepIdx: number, draftAnswers: NisabDiagnosticAnswers) => {
      setSavedDraft({
        stepIndex: stepIdx,
        answers: draftAnswers,
        updatedAt: new Date().toISOString(),
      });
      void saveDiagnosticDraftToServer(stepIdx, draftAnswers).catch(() => {
        // Non-blocking background draft persistence
      });
    },
    []
  );

  const handleCompleteWizard = async (
    answers: NisabDiagnosticAnswers,
    meta?: {
      originalAnswersSnapshot?: NisabDiagnosticAnswers;
      resolvedClarifications?: ResolvedClarificationRecord[];
    }
  ) => {
    const result = await saveDiagnosticToServer(answers, {
      originalAnswersSnapshot: meta?.originalAnswersSnapshot,
      resolvedClarifications: meta?.resolvedClarifications,
    });
    setSavedSession(result.diagnostic);
    setSavedDraft(null);
    setWizardPrefillAnswers(null);
    setScreen('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const historyOutcome = saveDiagnosticToHistory(result.diagnostic, {
      allowReplaceSingleGuestDuplicate: wizardMode === 'edit',
    });
    if (historyOutcome.saved) {
      setStatusBanner('تم حفظ نتائج التشخيص في سجلك بنجاح.');
    }
  };

  const handleSaveCurrentToHistory = () => {
    if (!savedSession) return;
    const outcome = saveDiagnosticToHistory(savedSession, {
      allowReplaceSingleGuestDuplicate: false,
    });
    if (outcome.saved) {
      setStatusBanner('تمت إضافة نسخة من التقرير إلى سجل التشخيصات.');
    }
  };

  const handleSelectHistoryEntry = (entry: SavedDiagnosticEntry) => {
    setActiveHistoryEntryId(entry.entryId);
    setSavedSession(entry.record);
    setActionError(null);
    setStatusBanner(`تم عرض تقرير «${entry.storeName}» المحفوظ.`);
  };

  const handleResolveClarification = async (resolution: ClarificationResolutionInput) => {
    setActionError(null);
    if (!savedSession) return;

    try {
      const res = await resolveClarificationOnServer(resolution);
      setSavedSession(res.diagnostic);
      saveDiagnosticToHistory(res.diagnostic, { allowReplaceSingleGuestDuplicate: true });
      if (res.conversationalDiagnostic !== undefined) {
        setConversationalDiagnostic(res.conversationalDiagnostic);
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'تعذر حفظ وتأكيد التوضيح على الخادم.';
      setActionError(msg);
      throw err;
    }
  };

  const handleDeleteHistoryEntry = async (entryId: string) => {
    setActionError(null);
    const res = await deleteDiagnosticEntry(entryId);
    if (!res.ok) {
      setActionError(res.error ?? 'تعذر حذف التقرير من السجل.');
      return;
    }
    const remaining = diagnosticsHistory.filter((item) => item.entryId !== entryId);
    if (activeHistoryEntryId === entryId) {
      setSavedSession(remaining[0]?.record ?? null);
    }
    setStatusBanner('تم حذف التقرير من السجل.');
  };

  const handleAccountAuthSuccess = (message: string) => {
    setStatusBanner(message);
  };

  const handleConfirmPendingGuestTransfer = async () => {
    if (isTransferringGuest) return;
    setIsTransferringGuest(true);
    setActionError(null);
    try {
      const res = await transferPendingGuestData();
      if (res) {
        setStatusBanner(
          `تم نقل بيانات جلسة الضيف (${res.transferredDiagnosticsCount} تشخيص و ${res.transferredMessagesCount} رسالة) إلى حسابك.`
        );
      }
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'تعذر نقل بيانات الضيف إلى حسابك.'
      );
    } finally {
      setIsTransferringGuest(false);
    }
  };

  const handleAfterLogout = () => {
    resetClientSessionToken(true);
    setSavedSession(null);
    setSavedDraft(null);
    setConversationalDiagnostic(null);
    setChatMessages([]);
    setMobileNavOpen(false);
    setScreen('landing');
    setStatusBanner('تم تسجيل الخروج بنجاح — أنت الآن في جلسة ضيف جديدة.');
    void loadSessionFromServer();
  };

  const navigateWorkspace = (target: ScreenView) => {
    setMobileNavOpen(false);
    setScreen(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleContinueAsGuest = () => {
    setMobileNavOpen(false);
    setActionError(null);
    if (screen === 'landing') {
      if (savedSession) {
        navigateWorkspace('dashboard');
      } else {
        handleRestartFreshWizard();
      }
    }
    setStatusBanner('أنت الآن في وضع الضيف — يمكنك المتابعة فوراً دون بريد إلكتروني أو كلمة مرور.');
  };

  if (isBootstrapping) {
    return (
      <div
        dir="rtl"
        lang="ar"
        className="flex min-h-screen flex-col items-center justify-center bg-[#F3F6FA] px-4 text-[#1E293B]"
      >
        <div className="flex flex-col items-center gap-4 text-center">
          <NisabLogo />
          <div className="flex items-center gap-2 text-sm text-[#475569]">
            <Loader2 className="h-4 w-4 animate-spin text-[#2878D0]" aria-hidden="true" />
            <span>جاري التحميل...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <AccountClaimModal
        defaultStoreName={savedSession?.answers.q1BusinessProfile.storeName}
        workspaceSnapshot={{
          diagnostic: savedSession,
          conversationalDiagnostic,
        }}
        onSuccess={handleAccountAuthSuccess}
      />

      {/* 1. Homepage */}
      {screen === 'landing' && (
        <>
          {bootstrapError && (
            <div
              role="alert"
              dir="rtl"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D64545]/25 bg-[#FDF1F1] px-4 py-2.5 text-xs text-[#D64545]"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{bootstrapError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadSessionFromServer()}
                className="rounded border border-[#D64545]/30 bg-white px-3 py-1 font-semibold hover:bg-[#FDF1F1]"
              >
                إعادة المحاولة
              </button>
            </div>
          )}
          {authBannerError && (
            <div
              role="alert"
              dir="rtl"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D64545]/25 bg-[#FDF1F1] px-4 py-2.5 text-xs text-[#D64545]"
            >
              <span>{authBannerError}</span>
              <button
                type="button"
                onClick={clearAuthBannerError}
                className="rounded border border-[#D64545]/30 bg-white px-2.5 py-0.5 font-semibold"
              >
                إغلاق
              </button>
            </div>
          )}
          {!user.isGuest && authStatus === 'authenticated' && pendingGuestTransfer?.eligible && (
            <div
              role="region"
              aria-label="نقل بيانات جلسة الضيف"
              dir="rtl"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2878D0]/25 bg-[#E8F2FF] px-4 py-2.5 text-xs text-[#123B70]"
            >
              <span>
                لديك بيانات من جلسة الضيف السابقة (
                {pendingGuestTransfer.storeName || 'متجر ضيف'}
                ). هل ترغب في نقلها إلى حسابك؟
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isTransferringGuest}
                  onClick={() => void handleConfirmPendingGuestTransfer()}
                  className="rounded-lg bg-[#2878D0] px-3 py-1 font-bold text-white hover:bg-[#1F63B0] disabled:opacity-60"
                >
                  {isTransferringGuest ? 'جاري النقل...' : 'نقل إلى حسابي'}
                </button>
                <button
                  type="button"
                  disabled={isTransferringGuest}
                  onClick={dismissPendingGuestTransfer}
                  className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 font-semibold text-[#475569] hover:text-[#123B70]"
                >
                  تجاهل
                </button>
              </div>
            </div>
          )}
          {statusBanner && (
            <div
              role="status"
              dir="rtl"
              className="border-b border-[#16865B]/25 bg-[#ECFDF5] px-4 py-2 text-center text-xs font-semibold text-[#16865B]"
            >
              {statusBanner}
            </div>
          )}
          <LandingPage
            hasSavedSession={Boolean(savedSession)}
            savedStoreName={
              savedSession?.answers.q1BusinessProfile.storeName?.trim() ||
              (!user.isGuest ? user.storeName : undefined)
            }
            hasDraft={Boolean(savedDraft)}
            draftStep={savedDraft?.stepIndex ?? 0}
            onStartDiagnostic={handleRestartFreshWizard}
            onResumeDraft={handleResumeDraftWizard}
            onOpenDashboard={() => navigateWorkspace('dashboard')}
            onOpenChat={() => navigateWorkspace('chat')}
            onContinueAsGuest={handleContinueAsGuest}
            onAfterLogout={handleAfterLogout}
          />
        </>
      )}

      {/* 2. Store Diagnosis (6 Questions) */}
      {screen === 'wizard' && (
        <DiagnosticWizard
          key={`${wizardMode}-${wizardInitialStep}-${wizardPrefillAnswers ? 'draft' : 'std'}`}
          initialAnswers={getWizardInitial()}
          initialStep={wizardInitialStep}
          onSaveDraft={wizardMode === 'fresh' ? handleSaveWizardDraft : undefined}
          onComplete={handleCompleteWizard}
          onCancel={() => {
            setWizardPrefillAnswers(null);
            navigateWorkspace(savedSession ? 'dashboard' : 'landing');
          }}
        />
      )}

      {/* 3. Diagnosis Results & 4. AI Consultant Shell (Unified 3-Zone Top Navigation) */}
      {(screen === 'dashboard' || screen === 'chat') && (
        <div
          dir="rtl"
          lang="ar"
          className="flex min-h-screen flex-col bg-[#F3F6FA] text-[#1E293B] print:bg-white"
        >
          <header className="sticky top-0 z-30 border-b border-[#D8E2F0] bg-[#FFFFFF] print:hidden">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:flex-nowrap sm:gap-4 sm:px-6">
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen((prev) => !prev)}
                  aria-label="قائمة التنقل"
                  aria-expanded={mobileNavOpen}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#D8E2F0] text-[#123B70] hover:bg-[#E8F2FF] md:hidden"
                >
                  {mobileNavOpen ? (
                    <X className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Menu className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigateWorkspace('landing')}
                  className="text-start"
                >
                  <NisabLogo size="sm" />
                </button>
              </div>

              <nav
                aria-label="التنقل الرئيسي"
                className="hidden md:flex items-center gap-6 text-sm font-medium text-[#475569]"
              >
                <button
                  type="button"
                  onClick={() => navigateWorkspace('landing')}
                  className="hover:text-[#123B70] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  الرئيسية
                </button>
                <button
                  type="button"
                  onClick={() => navigateWorkspace('dashboard')}
                  className={`transition-colors whitespace-nowrap shrink-0 ${
                    screen === 'dashboard'
                      ? 'font-bold text-[#123B70] underline underline-offset-4'
                      : 'hover:text-[#123B70] hover:underline underline-offset-4'
                  }`}
                >
                  نتائج التشخيص
                </button>
                <button
                  type="button"
                  onClick={() => navigateWorkspace('chat')}
                  className={`transition-colors whitespace-nowrap shrink-0 ${
                    screen === 'chat'
                      ? 'font-bold text-[#123B70] underline underline-offset-4'
                      : 'hover:text-[#123B70] hover:underline underline-offset-4'
                  }`}
                >
                  المستشار الذكي
                </button>
              </nav>

              <div className="flex items-center gap-2 shrink-0">
                <HeaderAccountControl
                  onContinueAsGuest={handleContinueAsGuest}
                  onAfterLogout={handleAfterLogout}
                  compact
                />
                <button
                  type="button"
                  onClick={handleRestartFreshWizard}
                  className={`hidden sm:inline-flex min-h-[38px] items-center rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    user.isGuest
                      ? 'border border-[#D8E2F0] bg-[#FFFFFF] text-[#123B70] hover:border-[#2878D0] hover:bg-[#F3F6FA]'
                      : 'bg-[#2878D0] text-white hover:bg-[#1F63B0]'
                  }`}
                >
                  {savedSession ? 'تشخيص جديد' : 'ابدأ التشخيص'}
                </button>
              </div>
            </div>

            {/* Mobile Dropdown Nav */}
            {mobileNavOpen && (
              <nav
                aria-label="قائمة الجوال"
                className="flex flex-col gap-1 border-t border-[#D8E2F0] bg-[#FFFFFF] px-4 py-2 md:hidden"
              >
                <button
                  type="button"
                  onClick={() => navigateWorkspace('landing')}
                  className="rounded-lg px-3 py-2 text-start text-sm font-medium text-[#475569] hover:bg-[#E8F2FF] hover:text-[#123B70]"
                >
                  الرئيسية
                </button>
                <button
                  type="button"
                  onClick={() => navigateWorkspace('dashboard')}
                  className={`rounded-lg px-3 py-2 text-start text-sm font-medium ${
                    screen === 'dashboard'
                      ? 'bg-[#E8F2FF] font-bold text-[#123B70]'
                      : 'text-[#475569] hover:bg-[#E8F2FF] hover:text-[#123B70]'
                  }`}
                >
                  نتائج التشخيص
                </button>
                <button
                  type="button"
                  onClick={() => navigateWorkspace('chat')}
                  className={`rounded-lg px-3 py-2 text-start text-sm font-medium ${
                    screen === 'chat'
                      ? 'bg-[#E8F2FF] font-bold text-[#123B70]'
                      : 'text-[#475569] hover:bg-[#E8F2FF] hover:text-[#123B70]'
                  }`}
                >
                  المستشار الذكي
                </button>
                <button
                  type="button"
                  onClick={handleRestartFreshWizard}
                  className="mt-1 rounded-lg bg-[#2878D0] px-3 py-2 text-center text-sm font-semibold text-white hover:bg-[#1F63B0] sm:hidden"
                >
                  {savedSession ? 'تشخيص جديد' : 'ابدأ التشخيص'}
                </button>
              </nav>
            )}
          </header>

          {bootstrapError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D64545]/25 bg-[#FDF1F1] px-4 py-2.5 text-xs text-[#D64545] print:hidden"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{bootstrapError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadSessionFromServer()}
                className="rounded border border-[#D64545]/30 bg-white px-3 py-1 font-semibold hover:bg-[#FDF1F1]"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {statusBanner && (
            <div
              role="status"
              className="border-b border-[#16865B]/25 bg-[#ECFDF5] px-4 py-2 text-center text-xs font-semibold text-[#16865B] print:hidden"
            >
              {statusBanner}
            </div>
          )}

          {actionError && (
            <div
              role="alert"
              className="border-b border-[#D64545]/25 bg-[#FDF1F1] px-4 py-2.5 text-center text-xs font-semibold text-[#D64545] print:hidden"
            >
              {actionError}
            </div>
          )}

          {!user.isGuest && authStatus === 'authenticated' && pendingGuestTransfer?.eligible && (
            <div
              role="region"
              aria-label="نقل بيانات جلسة الضيف"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2878D0]/25 bg-[#E8F2FF] px-4 py-2.5 text-xs text-[#123B70] print:hidden"
            >
              <span>
                لديك بيانات من جلسة الضيف السابقة (
                {pendingGuestTransfer.storeName || 'متجر ضيف'}
                ). هل ترغب في نقلها إلى حسابك؟
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isTransferringGuest}
                  onClick={() => void handleConfirmPendingGuestTransfer()}
                  className="rounded-lg bg-[#2878D0] px-3 py-1 font-bold text-white hover:bg-[#1F63B0] disabled:opacity-60"
                >
                  {isTransferringGuest ? 'جاري النقل...' : 'نقل إلى حسابي'}
                </button>
                <button
                  type="button"
                  disabled={isTransferringGuest}
                  onClick={dismissPendingGuestTransfer}
                  className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 font-semibold text-[#475569] hover:text-[#123B70]"
                >
                  تجاهل
                </button>
              </div>
            </div>
          )}

          <main className="w-full flex-1 px-4 py-6 sm:px-6 lg:py-8 print:p-0">
            {screen === 'dashboard' && (
              <DashboardView
                answers={savedSession?.answers ?? null}
                analysis={savedSession?.analysis ?? null}
                onStartWizard={handleOpenWizardEdit}
                onRestartFresh={handleRestartFreshWizard}
                onOpenChat={() => navigateWorkspace('chat')}
                onResolveClarification={handleResolveClarification}
                savedDiagnosticsHistory={diagnosticsHistory}
                activeHistoryEntryId={activeHistoryEntryId}
                onSelectHistoryEntry={handleSelectHistoryEntry}
                onDeleteHistoryEntry={(entryId) => void handleDeleteHistoryEntry(entryId)}
                onSaveCurrentToHistory={handleSaveCurrentToHistory}
                isGuestSession={user.isGuest}
                onRequestClaimAccount={() => openClaimModal('manual', savedSession)}
              />
            )}

            {screen === 'chat' && (
              <ChatWorkspace
                answers={savedSession?.answers ?? null}
                analysis={savedSession?.analysis ?? null}
                persistedMessages={chatMessages}
                conversationalDiagnostic={conversationalDiagnostic}
                initialPrompt={pendingChatPrompt}
                onClearInitialPrompt={() => setPendingChatPrompt(null)}
                onMessagesChange={(msgs) => setChatMessages(dedupeChatMessages(msgs))}
                onConversationalUpdate={(nextState, updatedDiag) => {
                  setConversationalDiagnostic(nextState);
                  if (updatedDiag) {
                    setSavedSession(updatedDiag);
                    saveDiagnosticToHistory(updatedDiag, {
                      allowReplaceSingleGuestDuplicate: true,
                    });
                  }
                }}
                onResolveClarification={handleResolveClarification}
                onStartWizard={handleRestartFreshWizard}
                onOpenDashboard={() => navigateWorkspace('dashboard')}
              />
            )}
          </main>
        </div>
      )}
    </>
  );

  // Compute wizardInitial above cleanly
  function getWizardInitial(): NisabDiagnosticAnswers | null {
    return wizardPrefillAnswers ?? (wizardMode === 'edit' ? savedSession?.answers ?? null : null);
  }
}
