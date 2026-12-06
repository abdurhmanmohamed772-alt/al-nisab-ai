/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Calculator,
  Clock,
  Edit3,
  ExternalLink,
  LayoutDashboard,
  MessageSquareText,
  RotateCcw,
  Send,
} from 'lucide-react';
import {
  buildDeterministicChatFallback,
  ClarificationResolutionInput,
  ConversationalDiagnosticState,
  DiagnosticSessionRecord,
  NisabAnalysisResult,
  NisabDiagnosticAnswers,
  parseStrictNumericInput,
} from '../core/nisab';
import {
  ApiClientError,
  BackendChatMessage,
  clearChatHistoryOnServer,
  sendChatMessageStreamToServer,
} from '../services/api';

interface ChatWorkspaceProps {
  answers: NisabDiagnosticAnswers | null;
  analysis: NisabAnalysisResult | null;
  persistedMessages: BackendChatMessage[];
  conversationalDiagnostic?: ConversationalDiagnosticState | null;
  initialPrompt?: string | null;
  onClearInitialPrompt?: () => void;
  onMessagesChange: (messages: BackendChatMessage[]) => void;
  onConversationalUpdate?: (
    state: ConversationalDiagnosticState | null,
    updatedDiagnostic?: DiagnosticSessionRecord | null
  ) => void;
  onResolveClarification?: (resolution: ClarificationResolutionInput) => Promise<void>;
  onStartWizard: () => void;
  onOpenDashboard?: () => void;
}

function formatTime(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  return date.toLocaleTimeString('ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildWelcomeText(
  answers: NisabDiagnosticAnswers | null,
  analysis: NisabAnalysisResult | null
): string {
  if (answers && analysis) {
    const storeTitle = answers.q1BusinessProfile.storeName?.trim() || 'متجرك';
    const evalResult = analysis.evaluationResult;
    const isScoreAssessed =
      evalResult &&
      evalResult.evaluationStatus !== 'insufficient_data' &&
      evalResult.finalScore !== null &&
      !analysis.integrityReport?.hasBlockingIssues;
    const scoreText = isScoreAssessed
      ? `النضج: ${evalResult.finalScore}/100`
      : 'البيانات غير مكتملة';
    const top1 = analysis.topTwoProblems[0]?.titleAr;
    return `ملف ${storeTitle} (${scoreText})${top1 ? ` — ${top1}` : ''}.\nاسألني عن متجرك وسأعطيك الحل العملي مباشرة.`;
  }

  return 'اكتب تفاصيل متجرك أو سؤالك، أو ابدأ التشخيص السريع.';
}

function createClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `req_${crypto.randomUUID()}`;
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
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

export function ChatWorkspace({
  answers,
  analysis,
  persistedMessages,
  conversationalDiagnostic,
  initialPrompt,
  onClearInitialPrompt,
  onMessagesChange,
  onConversationalUpdate,
  onResolveClarification,
  onStartWizard,
  onOpenDashboard,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [streamingReplyText, setStreamingReplyText] = useState<string>('');
  const [isSending, setIsSending] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorRetryable, setErrorRetryable] = useState<boolean>(true);
  const [retryCountdown, setRetryCountdown] = useState<number>(0);
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(null);
  const [clarificationDrafts, setClarificationDrafts] = useState<Record<string, string>>({});
  const [resolvingClarificationId, setResolvingClarificationId] = useState<string | null>(null);
  const [clarificationError, setClarificationError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const dispatchedInitialRef = useRef<string | null>(null);
  const persistedMessagesRef = useRef<BackendChatMessage[]>(
    dedupeChatMessages(persistedMessages)
  );
  const activeAbortRef = useRef<AbortController | null>(null);
  const isSendingRef = useRef<boolean>(false);
  const activeClientRequestIdRef = useRef<string | null>(null);

  useEffect(() => {
    persistedMessagesRef.current = dedupeChatMessages(persistedMessages);
  }, [persistedMessages]);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [persistedMessages, pendingUserText, streamingReplyText, isSending, errorMessage]);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setRetryCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryCountdown]);

  const quickPrompts = analysis
    ? [
        {
          label: 'كيف أحل المشكلة الأولى؟',
          prompt: 'ما الخطوة العملية الفورية لحل أكبر مشكلة في متجري؟',
        },
        {
          label: 'مراجعة التسعير والهامش',
          prompt: 'هل تسعير منتجاتي يغطي التكاليف؟ وما التعديل المطلوب؟',
        },
      ]
    : [];

  const adjustTextareaHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  };

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isSendingRef.current || isSending) return;

    isSendingRef.current = true;
    activeAbortRef.current?.abort();
    const requestController = new AbortController();
    activeAbortRef.current = requestController;
    const clientRequestId = createClientRequestId();
    activeClientRequestIdRef.current = clientRequestId;

    setErrorMessage(null);
    setErrorRetryable(true);
    setRetryCountdown(0);
    setLastFailedMessage(null);
    setPendingUserText(trimmed);
    setStreamingReplyText('');
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    setIsSending(true);

    try {
      const knownIds = new Set(persistedMessagesRef.current.map((m) => m.id));
      const result = await sendChatMessageStreamToServer({
        message: trimmed,
        diagnosticAnswers: answers,
        isDemoMode: false,
        knownMessageIds: knownIds,
        clientRequestId,
        signal: requestController.signal,
        onDelta: (accumulated) => {
          if (activeClientRequestIdRef.current === clientRequestId && !requestController.signal.aborted) {
            setStreamingReplyText(accumulated);
          }
        },
      });
      if (requestController.signal.aborted) return;

      const nextMessages = dedupeChatMessages([
        ...persistedMessagesRef.current,
        result.userMessage,
        result.assistantMessage,
      ]);
      persistedMessagesRef.current = nextMessages;
      activeClientRequestIdRef.current = null;
      setPendingUserText(null);
      setStreamingReplyText('');
      setIsSending(false);
      isSendingRef.current = false;
      onMessagesChange(nextMessages);
      if (onConversationalUpdate) {
        onConversationalUpdate(
          result.conversationalDiagnostic ?? null,
          result.diagnostic ?? null
        );
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setPendingUserText(null);
        setStreamingReplyText('');
        return;
      }
      setPendingUserText(null);
      setStreamingReplyText('');
      setLastFailedMessage(trimmed);
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
        setErrorRetryable(err.retryable);
        setRetryCountdown(err.retryAfterSeconds ?? 0);
      } else {
        setErrorMessage('تعذر استلام الرد مؤقتاً. تم الحفاظ على رسالتك — يمكنك إعادة المحاولة.');
        setErrorRetryable(true);
      }
    } finally {
      if (activeAbortRef.current === requestController) {
        activeAbortRef.current = null;
      }
      if (activeClientRequestIdRef.current === clientRequestId) {
        activeClientRequestIdRef.current = null;
      }
      isSendingRef.current = false;
      setIsSending(false);
    }
  };

  useEffect(() => {
    if (!initialPrompt) {
      dispatchedInitialRef.current = null;
      return;
    }
    const trimmed = initialPrompt.trim();
    if (!trimmed || dispatchedInitialRef.current === trimmed) return;
    dispatchedInitialRef.current = trimmed;
    onClearInitialPrompt?.();
    void sendMessage(trimmed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  const handleReset = async () => {
    if (isSending || isClearing) return;
    activeAbortRef.current?.abort();
    setErrorMessage(null);
    setLastFailedMessage(null);
    setStreamingReplyText('');
    setRetryCountdown(0);
    setIsClearing(true);
    try {
      await clearChatHistoryOnServer();
      persistedMessagesRef.current = [];
      onMessagesChange([]);
      onConversationalUpdate?.(null, null);
      setInput('');
      textareaRef.current?.focus();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'تعذر بدء محادثة جديدة. يرجى المحاولة مجدداً.'
      );
    } finally {
      setIsClearing(false);
    }
  };

  const handleRetry = () => {
    if (!lastFailedMessage || isSending || retryCountdown > 0) return;
    void sendMessage(lastFailedMessage);
  };

  const handleRestoreFailedMessage = () => {
    if (!lastFailedMessage) return;
    setInput(lastFailedMessage);
    setLastFailedMessage(null);
    setErrorMessage(null);
    setRetryCountdown(0);
    window.setTimeout(() => {
      adjustTextareaHeight();
      textareaRef.current?.focus();
    }, 0);
  };

  const displayMessages = dedupeChatMessages(persistedMessages);
  const welcomeMessage = buildWelcomeText(answers, analysis);
  const showStarterActions =
    displayMessages.length === 0 && !pendingUserText && !isSending;

  const activeTurnAlreadyPersisted = Boolean(
    activeClientRequestIdRef.current &&
      displayMessages.some(
        (m) => m.role === 'assistant' && m.clientRequestId === activeClientRequestIdRef.current
      )
  );
  const activeUserAlreadyPersisted = Boolean(
    activeClientRequestIdRef.current &&
      displayMessages.some(
        (m) => m.role === 'user' && m.clientRequestId === activeClientRequestIdRef.current
      )
  );

  const pendingClarifications = (
    conversationalDiagnostic?.pendingClarifications ??
    analysis?.integrityReport?.pendingClarifications ??
    []
  ).filter((c) => c.status === 'pending');

  const handleChatClarificationAction = async (
    clarificationId: string,
    fieldKeys: string[],
    action: 'confirm_as_is' | 'correct'
  ) => {
    if (!onResolveClarification || resolvingClarificationId) return;
    setClarificationError(null);

    if (action === 'correct') {
      const corrections: Record<string, unknown> = {};
      for (const fk of fieldKeys) {
        const draftKey = `${clarificationId}::${fk}`;
        const rawVal = clarificationDrafts[draftKey]?.trim();
        if (!rawVal) continue;
        if (fk === 'currencyCode') {
          corrections[fk] = rawVal.toUpperCase();
        } else {
          const parsed = parseStrictNumericInput(rawVal, {
            fieldLabelAr: fk,
            allowNegative: false,
          });
          if (!parsed.ok || parsed.isEmpty || parsed.value === null) {
            setClarificationError(
              parsed.errorMessageAr ?? 'أدخل قيمة رقمية صحيحة وغير سالبة للتصحيح.'
            );
            return;
          }
          corrections[fk] = parsed.value;
        }
      }
      if (Object.keys(corrections).length === 0) {
        setClarificationError('أدخل القيمة المصححة أولاً قبل الحفظ.');
        return;
      }

      setResolvingClarificationId(clarificationId);
      try {
        await onResolveClarification({
          clarificationId,
          action: 'correct',
          corrections,
        });
      } catch (err: unknown) {
        setClarificationError(
          err instanceof Error ? err.message : 'تعذر حفظ القيمة المصححة.'
        );
      } finally {
        setResolvingClarificationId(null);
      }
      return;
    }

    setResolvingClarificationId(clarificationId);
    try {
      await onResolveClarification({
        clarificationId,
        action: 'confirm_as_is',
      });
    } catch (err: unknown) {
      setClarificationError(
        err instanceof Error ? err.message : 'تعذر تأكيد القيمة.'
      );
    } finally {
      setResolvingClarificationId(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl">
      <section className="flex h-[calc(100vh-8.5rem)] min-h-[540px] max-h-[820px] w-full flex-col overflow-hidden rounded-2xl border border-[#D8E2F0] bg-[#FFFFFF]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0E2E59] bg-[#123B70] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2878D0] text-white">
              <MessageSquareText className="h-4 w-4" aria-hidden="true" />
            </div>
            <h1 className="text-sm font-bold text-white">المستشار الذكي</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!analysis && (
              <button
                type="button"
                onClick={onStartWizard}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2878D0] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1F63B0] transition-colors whitespace-nowrap shrink-0"
              >
                <span>ابدأ التشخيص</span>
              </button>
            )}
            {onOpenDashboard && analysis && (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0"
              >
                <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
                <span>نتائج التشخيص</span>
              </button>
            )}
            <button
              type="button"
              disabled={isSending || isClearing}
              onClick={() => void handleReset()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isClearing ? 'جاري المسح...' : 'محادثة جديدة'}</span>
            </button>
          </div>
        </div>

        {/* Pending Clarifications */}
        {pendingClarifications.length > 0 && (
          <div className="border-b border-[#D64545]/25 bg-[#FDF1F1] px-5 py-3 text-xs text-[#1E293B]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#D64545]">
                قيم تتطلب تأكيدك ({pendingClarifications.length})
              </span>
              {clarificationError && (
                <span className="font-semibold text-[#D64545]">{clarificationError}</span>
              )}
            </div>
            <div className="mt-2 space-y-2">
              {pendingClarifications.slice(0, 2).map((item) => {
                const isResolving = resolvingClarificationId === item.id;
                const primaryKey = item.fieldKeys[0] ?? 'value';
                const draftKey = `${item.id}::${primaryKey}`;
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D8E2F0] bg-[#FFFFFF] p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#123B70]">{item.issueExplanationAr}</p>
                      <p className="mt-0.5 text-[11px] text-[#475569]">
                        {item.clarificationQuestionAr}
                      </p>
                    </div>
                    {onResolveClarification && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <input
                          type="text"
                          value={clarificationDrafts[draftKey] ?? ''}
                          onChange={(e) =>
                            setClarificationDrafts((prev) => ({
                              ...prev,
                              [draftKey]: e.target.value,
                            }))
                          }
                          placeholder={primaryKey === 'currencyCode' ? 'SAR' : 'القيمة...'}
                          className="w-28 rounded border border-[#CBD5E1] bg-[#F3F6FA] px-2 py-1 font-mono text-[11px] text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isResolving}
                          onClick={() =>
                            void handleChatClarificationAction(item.id, [primaryKey], 'correct')
                          }
                          className="rounded bg-[#2878D0] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1F63B0] disabled:opacity-50 whitespace-nowrap"
                        >
                          تصحيح
                        </button>
                        {item.canConfirmAsIs && (
                          <button
                            type="button"
                            disabled={isResolving}
                            onClick={() =>
                              void handleChatClarificationAction(
                                item.id,
                                item.fieldKeys,
                                'confirm_as_is'
                              )
                            }
                            className="rounded border border-[#2878D0]/40 bg-[#E8F2FF] px-2.5 py-1 text-[11px] font-semibold text-[#123B70] hover:bg-[#D8E9FF] disabled:opacity-50 whitespace-nowrap"
                          >
                            تأكيد
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#F3F6FA] p-4 sm:p-5">
          <div className="flex flex-col items-end">
            <div className="mb-1 flex items-center gap-2 text-[11px] text-[#475569]">
              <span className="font-bold text-[#2878D0]">نِصاب</span>
            </div>
            <div className="max-w-[92%] rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] px-4 py-3 text-sm leading-[1.8] text-[#1E293B] whitespace-pre-wrap sm:max-w-[82%]">
              {welcomeMessage}
            </div>
          </div>

          {displayMessages.map((msg) => {
            const isUser = msg.role === 'user';

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}
              >
                <div className="mb-1 flex items-center gap-2 text-[11px] text-[#475569]">
                  <span className={`font-bold ${isUser ? 'text-[#123B70]' : 'text-[#2878D0]'}`}>
                    {isUser ? 'أنت' : 'نِصاب'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatTime(msg.createdAt)}</span>
                </div>

                <div
                  className={`max-w-[92%] rounded-xl px-4 py-3 text-sm leading-[1.8] whitespace-pre-wrap sm:max-w-[82%] ${
                    isUser
                      ? 'bg-[#123B70] text-white'
                      : 'border border-[#D8E2F0] bg-[#FFFFFF] text-[#1E293B]'
                  }`}
                >
                  {msg.content}

                  {!isUser && msg.sources && msg.sources.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-[#D8E2F0] pt-2 text-[11px]">
                      {msg.sources.map((src, sIdx) => (
                        <a
                          key={sIdx}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#123B70] underline decoration-[#2878D0]/60 underline-offset-4 hover:text-[#2878D0]"
                        >
                          <span>{src.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {pendingUserText && !activeUserAlreadyPersisted && (
            <div className="flex flex-col items-start">
              <div className="mb-1 flex items-center gap-2 text-[11px] text-[#475569]">
                <span className="font-bold text-[#123B70]">أنت</span>
                <span aria-hidden="true">·</span>
                <span>الآن</span>
              </div>
              <div className="max-w-[92%] rounded-xl bg-[#123B70] px-4 py-3 text-sm leading-[1.8] text-white whitespace-pre-wrap sm:max-w-[82%]">
                {pendingUserText}
              </div>
            </div>
          )}

          {isSending && !activeTurnAlreadyPersisted && (
            <div className="flex flex-col items-end">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[#2878D0]">
                <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{streamingReplyText ? 'نِصاب' : 'جاري الرد...'}</span>
              </div>
              {streamingReplyText ? (
                <div className="max-w-[92%] rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] px-4 py-3 text-sm leading-[1.8] text-[#1E293B] whitespace-pre-wrap sm:max-w-[82%]">
                  {streamingReplyText}
                </div>
              ) : (
                <div className="w-52 rounded-xl border border-[#D8E2F0] bg-[#FFFFFF] p-4">
                  <div className="space-y-2">
                    <div className="h-2.5 w-full rounded bg-[#D8E2F0]" />
                    <div className="h-2.5 w-3/4 rounded bg-[#D8E2F0]" />
                  </div>
                </div>
              )}
            </div>
          )}

          {errorMessage && (
            <div className="space-y-3">
              <div
                role="alert"
                className="rounded-xl border border-[#D64545]/30 bg-[#FDF1F1] p-4 text-xs text-[#D64545]"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-[#123B70]">تعذر إتمام الرد</p>
                      {retryCountdown > 0 && (
                        <span className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums text-[#2878D0]">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{retryCountdown}ث</span>
                        </span>
                      )}
                    </div>
                    <p className="leading-relaxed text-[#D64545]">{errorMessage}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {lastFailedMessage && errorRetryable && (
                        <button
                          type="button"
                          disabled={isSending || retryCountdown > 0}
                          onClick={handleRetry}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2878D0] px-3.5 py-1.5 font-semibold text-white hover:bg-[#1F63B0] disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>إعادة المحاولة</span>
                        </button>
                      )}
                      {lastFailedMessage && (
                        <button
                          type="button"
                          onClick={handleRestoreFailedMessage}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 py-1.5 font-semibold text-[#123B70] hover:border-[#2878D0] whitespace-nowrap shrink-0 transition-colors"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
                          <span>تعديل الرسالة</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {(() => {
                const chatFallback = buildDeterministicChatFallback({
                  userMessage: lastFailedMessage,
                  historyMessages: persistedMessages,
                  answers,
                  analysis,
                });
                return (
                  <div
                    data-testid="chat-rule-fallback"
                    className="rounded-xl border border-[#123B70]/20 bg-[#FFFFFF] p-4 text-xs text-[#1E293B]"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E2F0] pb-2">
                      <span className="inline-flex items-center gap-1.5 rounded bg-[#E8F2FF] px-2.5 py-1 text-[11px] font-bold text-[#123B70]">
                        <Calculator className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
                        <span>{chatFallback.badgeAr}</span>
                      </span>
                      <span className="text-[11px] font-semibold text-[#475569]">
                        {chatFallback.titleAr}
                      </span>
                    </div>
                    <p className="font-semibold leading-relaxed text-[#123B70]">
                      {chatFallback.summaryAr}
                    </p>
                    {chatFallback.costDrivers.length > 0 && (
                      <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
                        {chatFallback.costDrivers.slice(0, 4).map((d) => (
                          <div
                            key={d.key}
                            className="flex items-center justify-between rounded bg-[#F3F6FA] px-2.5 py-1.5"
                          >
                            <span>{d.labelAr}</span>
                            <span className="font-mono font-bold tabular-nums text-[#123B70]">
                              {d.amountSar} {chatFallback.currencySymbolAr}
                              {d.shareOfPricePercent !== null ? ` (${d.shareOfPricePercent}%)` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {chatFallback.recommendationsAr.length > 0 && (
                      <ul className="mt-2.5 list-disc space-y-1 pr-4 text-[#475569]">
                        {chatFallback.recommendationsAr.map((rec, idx) => (
                          <li key={idx}>{rec}</li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-2.5 border-t border-[#D8E2F0] pt-2 text-[11px] text-[#64748B]">
                      {chatFallback.disclaimerAr}
                    </p>
                  </div>
                );
              })()}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Starter Quick Actions */}
        {showStarterActions && quickPrompts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[#D8E2F0] bg-[#FFFFFF] px-4 pt-3 pb-1">
            {quickPrompts.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={isSending}
                onClick={() => void sendMessage(item.prompt)}
                className="inline-flex min-h-[36px] items-center rounded-lg border border-[#D8E2F0] bg-[#F3F6FA] px-3.5 py-1.5 text-xs font-medium text-[#123B70] hover:border-[#2878D0] hover:bg-[#E8F2FF] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        {/* Composer: One Input + Send Button */}
        <form
          onSubmit={handleSubmit}
          className="flex items-end gap-3 border-t border-[#D8E2F0] bg-[#FFFFFF] p-4"
        >
          <div className="flex-1">
            <label htmlFor="nisab-chat-box" className="sr-only">
              اكتب سؤالك هنا
            </label>
            <textarea
              id="nisab-chat-box"
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                adjustTextareaHeight();
              }}
              onKeyDown={handleKeyDown}
              disabled={isSending}
              placeholder="اكتب سؤالك عن متجرك..."
              className="block max-h-36 min-h-[46px] w-full resize-none rounded-xl border border-[#CBD5E1] bg-[#F3F6FA] px-4 py-3 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:bg-[#FFFFFF] focus:outline-none disabled:opacity-60"
            />
          </div>
          <button
            type="submit"
            disabled={isSending || input.trim().length === 0}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#2878D0] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1F63B0] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#64748B] transition-colors whitespace-nowrap shrink-0"
          >
            <span>إرسال</span>
            <Send className="h-4 w-4 -scale-x-100" aria-hidden="true" />
          </button>
        </form>
      </section>
    </div>
  );
}
