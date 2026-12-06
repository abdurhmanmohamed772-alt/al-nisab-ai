/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import {
  GuestWorkspaceSnapshot,
  useAuthSession,
  validateEmailAddress,
} from '../context/AuthSessionProvider';

interface AccountClaimModalProps {
  defaultStoreName?: string;
  workspaceSnapshot?: GuestWorkspaceSnapshot;
  onSuccess?: (message: string) => void;
}

type ModalScreen =
  | 'auth'
  | 'pending_verification'
  | 'forgot_password'
  | 'reset_password';

type AuthTab = 'login' | 'register';

function WhiteGoogleIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M21.35 11.1H12.18V13.83H18.69C18.36 17.64 15.19 19.27 12.19 19.27C8.36 19.27 5 16.25 5 12C5 7.9 8.2 4.73 12.2 4.73C15.29 4.73 17.1 6.7 17.1 6.7L19 4.72C19 4.72 16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12C2.03 17.05 6.16 22 12.25 22C17.6 22 21.5 18.33 21.5 12.91C21.5 11.76 21.35 11.1 21.35 11.1Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function formatCountdownSeconds(secs: number): string {
  const clamped = Math.max(0, Math.floor(secs));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function normalizeDigits(input: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const easternArabic = '۰۱۲۳۴۵۶۷۸۹';
  return input
    .trim()
    .replace(/\s+/g, '')
    .replace(/[٠-٩]/g, (d) => String(arabicIndic.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(easternArabic.indexOf(d)));
}

export function AccountClaimModal({
  defaultStoreName = '',
  workspaceSnapshot,
  onSuccess,
}: AccountClaimModalProps) {
  const {
    user,
    authCapabilities,
    diagnosticsHistory,
    pendingDiagnosticToSave,
    pendingEmailVerification,
    isClaimModalOpen,
    claimModalReason,
    closeClaimModal,
    registerWithEmail,
    loginWithEmail,
    resendEmailVerification,
    verifyEmailCode,
    refreshVerificationStatus,
    cancelPendingEmailVerification,
    startGoogleOAuthLogin,
    requestPasswordResetEmail,
    updatePasswordAfterRecovery,
    transferPendingGuestData,
    enterGuestMode,
  } = useAuthSession();

  const [screen, setScreen] = useState<ModalScreen>('auth');
  const [authTab, setAuthTab] = useState<AuthTab>('login');

  const [storeName, setStoreName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [transferGuestOnAuth, setTransferGuestOnAuth] = useState<boolean>(true);

  const [verifyTargetEmail, setVerifyTargetEmail] = useState<string>('');
  const [otpCode, setOtpCode] = useState<string>('');
  const [resendCooldownSec, setResendCooldownSec] = useState<number>(0);

  const [recoveryEmail, setRecoveryEmail] = useState<string>('');
  const [recoverySent, setRecoverySent] = useState<boolean>(false);
  const [recoveryCode, setRecoveryCode] = useState<string>('');

  const [newRecoveryPassword, setNewRecoveryPassword] = useState<string>('');
  const [confirmRecoveryPassword, setConfirmRecoveryPassword] = useState<string>('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState<boolean>(false);

  const [googleExternalUrl, setGoogleExternalUrl] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmationMsg, setConfirmationMsg] = useState<string | null>(null);

  const emailInputRef = useRef<HTMLInputElement | null>(null);

  const inferredStoreName = useMemo(() => {
    const pendingName = pendingDiagnosticToSave?.answers.q1BusinessProfile.storeName?.trim();
    const snapshotName = workspaceSnapshot?.diagnostic?.answers.q1BusinessProfile.storeName?.trim();
    const historyName = diagnosticsHistory[0]?.storeName?.trim();
    return (
      defaultStoreName.trim() ||
      pendingName ||
      snapshotName ||
      (historyName && historyName !== 'متجرك الإلكتروني' ? historyName : '') ||
      user.storeName.trim()
    );
  }, [
    defaultStoreName,
    diagnosticsHistory,
    pendingDiagnosticToSave,
    user.storeName,
    workspaceSnapshot?.diagnostic,
  ]);

  const hasGuestProgressToTransfer = useMemo(() => {
    return Boolean(
      pendingDiagnosticToSave ||
        workspaceSnapshot?.diagnostic ||
        diagnosticsHistory.length > 0
    );
  }, [diagnosticsHistory.length, pendingDiagnosticToSave, workspaceSnapshot?.diagnostic]);

  useEffect(() => {
    if (!isClaimModalOpen) return;

    setErrorMsg(null);
    setConfirmationMsg(null);
    setIsSubmitting(false);
    setGoogleExternalUrl(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setOtpCode('');
    setRecoveryCode('');
    setNewRecoveryPassword('');
    setConfirmRecoveryPassword('');
    setShowRecoveryPassword(false);

    if (claimModalReason === 'password_recovery') {
      setScreen('reset_password');
      return;
    }

    if (pendingEmailVerification) {
      setScreen('pending_verification');
      setVerifyTargetEmail(pendingEmailVerification.email);
      setResendCooldownSec(0);
      return;
    }

    setScreen('auth');
    setAuthTab(claimModalReason === 'history_limit' ? 'register' : 'login');
    setStoreName(inferredStoreName);
    setEmail(user.contact || '');
    setVerifyTargetEmail(user.contact || '');
    setRecoveryEmail(user.contact || '');
    setRecoverySent(false);
    setTransferGuestOnAuth(true);

    const timer = window.setTimeout(() => {
      emailInputRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [
    claimModalReason,
    inferredStoreName,
    isClaimModalOpen,
    pendingEmailVerification,
    user.contact,
  ]);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldownSec]);

  useEffect(() => {
    if (!isClaimModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        closeClaimModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isClaimModalOpen, isSubmitting, closeClaimModal]);

  if (!isClaimModalOpen) return null;

  const isHistoryLimit = claimModalReason === 'history_limit';

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg(null);
    setConfirmationMsg(null);
    setGoogleExternalUrl(null);

    const emailCheck = validateEmailAddress(email);
    if (!emailCheck.ok) {
      setErrorMsg(emailCheck.error ?? 'يرجى إدخال بريد إلكتروني صحيح.');
      emailInputRef.current?.focus();
      return;
    }

    if (!password || !password.trim()) {
      setErrorMsg('كلمة المرور مطلوبة.');
      return;
    }

    if (authTab === 'register') {
      if (password.length < 6) {
        setErrorMsg('يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.');
        return;
      }
      if (confirmPassword && password !== confirmPassword) {
        setErrorMsg('تأكيد كلمة المرور غير مطابق لكلمة المرور.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (authTab === 'register') {
        const res = await registerWithEmail({
          email: emailCheck.email,
          password,
          storeName: storeName.trim() || undefined,
        });

        if (!res.ok) {
          setErrorMsg(res.error ?? 'تعذر إنشاء الحساب حالياً.');
          return;
        }

        if (res.status === 'pending_email_verification') {
          setVerifyTargetEmail(emailCheck.email);
          setResendCooldownSec(60);
          setScreen('pending_verification');
          setConfirmationMsg(
            res.message ??
              `أرسلنا رسالة تفعيل إلى ${emailCheck.email}. تبقى بيانات الضيف محفوظة حتى تأكيد البريد.`
          );
          return;
        }

        if (transferGuestOnAuth && hasGuestProgressToTransfer) {
          try {
            await transferPendingGuestData({
              storeName: storeName.trim() || undefined,
              fallbackDiagnostic:
                pendingDiagnosticToSave ?? workspaceSnapshot?.diagnostic ?? null,
            });
          } catch {
            // Non-blocking: banner remains available if transfer needs retry
          }
        }
        onSuccess?.('تم إنشاء حسابك وتفعيله بنجاح.');
        return;
      }

      const res = await loginWithEmail({
        email: emailCheck.email,
        password,
      });

      if (!res.ok) {
        if (res.status === 'pending_email_verification') {
          setVerifyTargetEmail(emailCheck.email);
          setScreen('pending_verification');
          setErrorMsg(res.error ?? 'الحساب بانتظار تأكيد البريد الإلكتروني.');
          return;
        }
        setErrorMsg(res.error ?? 'تعذر تسجيل الدخول.');
        return;
      }

      if (transferGuestOnAuth && hasGuestProgressToTransfer) {
        try {
          await transferPendingGuestData({
            fallbackDiagnostic:
              pendingDiagnosticToSave ?? workspaceSnapshot?.diagnostic ?? null,
          });
        } catch {
          // Non-blocking: user can still trigger transfer from banner if needed
        }
      }

      onSuccess?.('تم تسجيل الدخول واستعادة مساحة متجرك بنجاح.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleContinue = async () => {
    if (isSubmitting) return;
    setErrorMsg(null);
    setConfirmationMsg(null);
    setGoogleExternalUrl(null);
    setIsSubmitting(true);
    try {
      const res = await startGoogleOAuthLogin();
      if (!res.ok) {
        setErrorMsg(res.error ?? 'تعذر بدء تسجيل الدخول بحساب Google.');
        return;
      }
      if (res.status === 'authenticated') {
        if (transferGuestOnAuth && hasGuestProgressToTransfer) {
          try {
            await transferPendingGuestData({
              fallbackDiagnostic:
                pendingDiagnosticToSave ?? workspaceSnapshot?.diagnostic ?? null,
            });
          } catch {
            // Non-blocking: banner remains available if transfer needs retry
          }
        }
        onSuccess?.('تم تسجيل الدخول بحساب Google بنجاح.');
        return;
      }
      if (res.externalUrl) {
        setGoogleExternalUrl(res.externalUrl);
        setConfirmationMsg(
          res.message ?? 'افتح رابط Google أدناه في نافذة جديدة لإتمام المصادقة.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (isSubmitting || resendCooldownSec > 0) return;
    setErrorMsg(null);
    setConfirmationMsg(null);
    setIsSubmitting(true);
    try {
      const res = await resendEmailVerification(verifyTargetEmail);
      if (!res.ok) {
        setErrorMsg(res.error ?? 'تعذر إعادة إرسال رسالة التحقق.');
        return;
      }
      setResendCooldownSec(60);
      setConfirmationMsg(
        res.message ??
          `تمت إعادة إرسال رسالة التحقق إلى ${verifyTargetEmail}. تفقد البريد الوارد ومجلد Spam.`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtpOrRefresh = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg(null);
    setConfirmationMsg(null);
    setIsSubmitting(true);
    try {
      const code = normalizeDigits(otpCode);
      if (code.length > 0) {
        const res = await verifyEmailCode({
          email: verifyTargetEmail,
          code,
          type: 'signup',
        });
        if (!res.ok) {
          setErrorMsg(res.error ?? 'رمز التحقق غير صحيح أو منتهي الصلاحية.');
          return;
        }
        if (hasGuestProgressToTransfer) {
          try {
            await transferPendingGuestData({
              fallbackDiagnostic:
                pendingDiagnosticToSave ?? workspaceSnapshot?.diagnostic ?? null,
            });
          } catch {
            // Optional fallback handled via banner
          }
        }
        onSuccess?.('تم تأكيد البريد الإلكتروني وتفعيل حسابك بنجاح.');
        return;
      }

      const refreshRes = await refreshVerificationStatus();
      if (!refreshRes.ok) {
        setErrorMsg(refreshRes.error ?? 'البريد لم يُؤكّد بعد.');
        return;
      }
      onSuccess?.('تم تأكيد البريد الإلكتروني وتفعيل حسابك بنجاح.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg(null);
    setConfirmationMsg(null);
    setIsSubmitting(true);
    try {
      const res = await requestPasswordResetEmail(recoveryEmail);
      if (!res.ok) {
        setErrorMsg(res.error ?? 'تعذر إرسال رابط استعادة كلمة المرور.');
        return;
      }
      setRecoverySent(true);
      setResendCooldownSec(60);
      setConfirmationMsg(
        res.message ??
          `تم إرسال رابط استعادة كلمة المرور إلى ${recoveryEmail.trim().toLowerCase()}.`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyRecoveryCode = async () => {
    if (isSubmitting) return;
    const code = normalizeDigits(recoveryCode);
    if (!code) {
      setErrorMsg('أدخل رمز الاستعادة المرسل إلى بريدك.');
      return;
    }
    setErrorMsg(null);
    setConfirmationMsg(null);
    setIsSubmitting(true);
    try {
      const res = await verifyEmailCode({
        email: recoveryEmail,
        code,
        type: 'recovery',
      });
      if (!res.ok) {
        setErrorMsg(res.error ?? 'رمز الاستعادة غير صحيح.');
        return;
      }
      setScreen('reset_password');
      setConfirmationMsg('تم التحقق. أدخل كلمة المرور الجديدة الآن.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg(null);
    setConfirmationMsg(null);

    if (newRecoveryPassword.length < 6) {
      setErrorMsg('يجب أن تتكون كلمة المرور الجديدة من 6 أحرف على الأقل.');
      return;
    }
    if (newRecoveryPassword !== confirmRecoveryPassword) {
      setErrorMsg('تأكيد كلمة المرور الجديدة غير مطابق.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await updatePasswordAfterRecovery(newRecoveryPassword);
      if (!res.ok) {
        setErrorMsg(res.error ?? 'تعذر تحديث كلمة المرور.');
        return;
      }
      onSuccess?.(res.message ?? 'تم تحديث كلمة المرور وتسجيل دخولك بنجاح.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const headerTitle =
    screen === 'pending_verification'
      ? 'بانتظار التحقق من البريد الإلكتروني'
      : screen === 'forgot_password'
        ? 'استعادة كلمة المرور'
        : screen === 'reset_password'
          ? 'تعيين كلمة مرور جديدة'
          : authTab === 'register'
            ? 'إنشاء حساب وحفظ تقارير متجرك'
            : 'تسجيل الدخول';

  const headerSubtitle =
    screen === 'pending_verification'
      ? 'تبقى بيانات جلسة الضيف محفوظة بأمان وتُنقل فقط بعد تأكيد ملكية البريد'
      : screen === 'forgot_password'
        ? 'سنرسل رابط استعادة كلمة المرور إلى بريدك الإلكتروني المسجل'
        : screen === 'reset_password'
          ? 'أدخل كلمة مرور جديدة لتأمين حسابك ومتابعة العمل'
          : isHistoryLimit
            ? 'سجّل دخولك أو أنشئ حساباً لحفظ أكثر من تشخيص في السجل واسترجاعها لاحقاً'
            : 'ادخل بالبريد الإلكتروني وكلمة المرور أو بحساب Google';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-claim-modal-title"
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/50 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!isSubmitting) closeClaimModal();
      }}
    >
      <div
        className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl border border-[#D8E2F0] bg-[#FFFFFF] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#D8E2F0] bg-[#F3F6FA] px-5 py-4">
          <div>
            <h2
              id="account-claim-modal-title"
              className="text-base font-bold text-[#123B70]"
            >
              {headerTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#475569]">{headerSubtitle}</p>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={closeClaimModal}
            aria-label="إغلاق"
            className="rounded-lg p-1.5 text-[#475569] hover:bg-[#E8F2FF] hover:text-[#123B70] transition-colors disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Screen 1: Login / Register */}
        {screen === 'auth' && (
          <form onSubmit={(e) => void handleAuthSubmit(e)} noValidate className="space-y-4 p-5">
            {/* Mode Switcher */}
            <div
              role="tablist"
              aria-label="نوع العملية"
              className="grid grid-cols-2 rounded-xl border border-[#D8E2F0] bg-[#F8FAFC] p-1 text-xs font-bold"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'login'}
                onClick={() => {
                  setAuthTab('login');
                  setErrorMsg(null);
                  setConfirmationMsg(null);
                }}
                className={`rounded-lg py-2 transition-colors ${
                  authTab === 'login'
                    ? 'bg-[#FFFFFF] text-[#123B70] shadow-xs'
                    : 'text-[#64748B] hover:text-[#123B70]'
                }`}
              >
                تسجيل الدخول
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'register'}
                onClick={() => {
                  setAuthTab('register');
                  setErrorMsg(null);
                  setConfirmationMsg(null);
                }}
                className={`rounded-lg py-2 transition-colors ${
                  authTab === 'register'
                    ? 'bg-[#FFFFFF] text-[#123B70] shadow-xs'
                    : 'text-[#64748B] hover:text-[#123B70]'
                }`}
              >
                إنشاء حساب جديد
              </button>
            </div>

            {pendingEmailVerification && (
              <div className="rounded-xl border border-[#D97706]/35 bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                <p className="font-bold">حساب بانتظار التحقق من البريد</p>
                <p className="mt-0.5">
                  البريد{' '}
                  <strong dir="ltr" className="font-mono">
                    {pendingEmailVerification.email}
                  </strong>{' '}
                  بانتظار التأكيد — بيانات جلسة الضيف محفوظة بأمان.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setVerifyTargetEmail(pendingEmailVerification.email);
                      setScreen('pending_verification');
                    }}
                    className="rounded-lg bg-[#D97706] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#B45309]"
                  >
                    متابعة التحقق من البريد
                  </button>
                  <button
                    type="button"
                    onClick={cancelPendingEmailVerification}
                    className="rounded-lg border border-[#D97706]/30 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#92400E]"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}

            {isHistoryLimit && (
              <div className="rounded-xl border border-[#2878D0]/25 bg-[#E8F2FF] px-3.5 py-2.5 text-xs leading-relaxed text-[#123B70]">
                لحفظ أكثر من تشخيص في السجل واسترجاع تقارير متجرك، أنشئ حساباً أو سجّل
                دخولك دون فقدان أي بيانات من جلستك الحالية.
              </div>
            )}

            {!authCapabilities.supabaseConfigured &&
              !authCapabilities.firebaseConfigured &&
              !authCapabilities.localEmailAuthEnabled && (
                <div className="rounded-xl border border-[#D97706]/35 bg-[#FFFBEB] px-3.5 py-2.5 text-xs leading-relaxed text-[#92400E]">
                  خدمة المصادقة السحابية غير مفعّلة بعد في إعدادات البيئة؛ يمكنك الاستمرار كضيف
                  واستخدام التشخيص والمستشار الذكي بالكامل.
                </div>
              )}

            {authTab === 'register' && (
              <div>
                <label
                  htmlFor="register-store-name"
                  className="mb-1.5 block text-xs font-semibold text-[#123B70]"
                >
                  اسم المتجر (اختياري)
                </label>
                <div className="relative">
                  <Store
                    className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                    aria-hidden="true"
                  />
                  <input
                    id="register-store-name"
                    type="text"
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    disabled={isSubmitting}
                    placeholder="مثال: متجر أثر"
                    maxLength={80}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] py-2.5 pr-9 pl-3 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:outline-none disabled:bg-[#F8FAFC]"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email-input"
                className="mb-1.5 block text-xs font-semibold text-[#123B70]"
              >
                البريد الإلكتروني
                <span className="mr-1 text-[#D64545]">*</span>
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  ref={emailInputRef}
                  id="auth-email-input"
                  type="email"
                  required
                  dir="auto"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="name@store.com"
                  maxLength={160}
                  className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] py-2.5 pr-9 pl-3 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:outline-none disabled:bg-[#F8FAFC]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password-input"
                className="mb-1.5 block text-xs font-semibold text-[#123B70]"
              >
                كلمة المرور
                <span className="mr-1 text-[#D64545]">*</span>
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  id="auth-password-input"
                  type={showPassword ? 'text' : 'password'}
                  required
                  dir="auto"
                  autoComplete={authTab === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="••••••••"
                  maxLength={128}
                  className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] py-2.5 pr-9 pl-10 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:outline-none disabled:bg-[#F8FAFC]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#64748B] hover:text-[#123B70]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {authTab === 'login' && (
                <div className="mt-2 flex items-center justify-between">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setRecoveryEmail(email.trim());
                      setRecoverySent(false);
                      setErrorMsg(null);
                      setConfirmationMsg(null);
                      setScreen('forgot_password');
                    }}
                    className="text-xs font-semibold text-[#2878D0] hover:text-[#123B70] underline underline-offset-4 transition-colors disabled:opacity-50"
                  >
                    هل نسيت كلمة المرور؟
                  </button>
                </div>
              )}
            </div>

            {authTab === 'register' && (
              <div>
                <label
                  htmlFor="auth-confirm-password-input"
                  className="mb-1.5 block text-xs font-semibold text-[#123B70]"
                >
                  تأكيد كلمة المرور
                  <span className="mr-1 text-[#D64545]">*</span>
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-confirm-password-input"
                    type={showPassword ? 'text' : 'password'}
                    required
                    dir="auto"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={isSubmitting}
                    placeholder="أعد كتابة كلمة المرور"
                    maxLength={128}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] py-2.5 pr-9 pl-3 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:outline-none disabled:bg-[#F8FAFC]"
                  />
                </div>
              </div>
            )}

            {hasGuestProgressToTransfer && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#D8E2F0] bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#1E293B]">
                <input
                  type="checkbox"
                  checked={transferGuestOnAuth}
                  onChange={(e) => setTransferGuestOnAuth(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#2878D0] focus:ring-[#2878D0]"
                />
                <span className="leading-relaxed">
                  نقل نتائج التشخيص والمحادثة من جلسة الضيف الحالية إلى حسابي بعد التحقق
                </span>
              </label>
            )}

            {confirmationMsg && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-[#16865B]/30 bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#16865B]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{confirmationMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#D64545]/30 bg-[#FDF1F1] px-3.5 py-2.5 text-xs font-medium text-[#D64545]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#2878D0] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1F63B0] transition-colors disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{authTab === 'register' ? 'إنشاء حساب وتأكيد البريد' : 'تسجيل الدخول'}</span>
            </button>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-[#E2E8F0]" />
              <span className="mx-3 shrink-0 text-[11px] font-medium text-[#64748B]">أو</span>
              <div className="flex-grow border-t border-[#E2E8F0]" />
            </div>

            {googleExternalUrl ? (
              <div className="space-y-2 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3">
                <a
                  href={googleExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white hover:bg-[#1E293B]"
                >
                  <WhiteGoogleIcon />
                  <span>فتح تسجيل الدخول بحساب Google</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void refreshVerificationStatus()}
                  className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#2878D0]/30 bg-white px-3 py-2 text-xs font-semibold text-[#123B70] hover:bg-[#E8F2FF]"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-[#2878D0]" aria-hidden="true" />
                  <span>أكملت الدخول عبر Google — تحديث الجلسة</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleGoogleContinue()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#0F172A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E293B] transition-colors disabled:opacity-60"
              >
                <WhiteGoogleIcon />
                <span>المتابعة بحساب Google</span>
              </button>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-[#D8E2F0] pt-3 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#64748B]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#16865B]" aria-hidden="true" />
                <span>بيانات الضيف محفوظة بأمان</span>
              </span>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={enterGuestMode}
                className="font-semibold text-[#475569] hover:text-[#123B70] underline underline-offset-4 transition-colors"
              >
                الاستمرار كضيف
              </button>
            </div>
          </form>
        )}

        {/* Screen 2: Pending Email Verification */}
        {screen === 'pending_verification' && (
          <form
            onSubmit={(e) => void handleVerifyOtpOrRefresh(e)}
            noValidate
            className="space-y-4 p-5"
          >
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setScreen('auth');
                setErrorMsg(null);
                setConfirmationMsg(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2878D0] hover:text-[#123B70]"
            >
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>تغيير البريد أو العودة لتسجيل الدخول</span>
            </button>

            <div className="rounded-xl border border-[#D97706]/35 bg-[#FFFBEB] px-3.5 py-3 text-xs leading-relaxed text-[#92400E]">
              <div className="flex items-center gap-1.5 font-bold">
                <ShieldAlert className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
                <span>الحالة: بانتظار التحقق من البريد الإلكتروني</span>
              </div>
              <p className="mt-1.5">
                أرسلنا رسالة تأكيد إلى{' '}
                <strong dir="ltr" className="font-mono">
                  {verifyTargetEmail}
                </strong>
                . افتح بريدك واضغط رابط التفعيل أو أدخل رمز التحقق إن وُجد في الرسالة.
              </p>
              <p className="mt-1.5 font-medium">
                تذكير: إذا لم تجد الرسالة خلال دقيقة، تحقّق من مجلد الرسائل غير المرغوب فيها (Spam)
                أو اضغط إعادة الإرسال.
              </p>
            </div>

            <div>
              <label
                htmlFor="pending-otp-code-input"
                className="mb-1.5 block text-xs font-semibold text-[#123B70]"
              >
                رمز التحقق (اختياري إذا ضغطت رابط التفعيل)
              </label>
              <div className="relative">
                <KeyRound
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  id="pending-otp-code-input"
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="أدخل الرمز المرسل لبريدك"
                  maxLength={10}
                  className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] py-2.5 pr-9 pl-3 text-center font-mono text-sm tracking-widest text-[#1E293B] placeholder:tracking-normal placeholder:font-sans placeholder:text-xs placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:outline-none"
                />
              </div>
            </div>

            {confirmationMsg && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-[#16865B]/30 bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#16865B]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{confirmationMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#D64545]/30 bg-[#FDF1F1] px-3.5 py-2.5 text-xs font-medium text-[#D64545]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#2878D0] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1F63B0] transition-colors disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {otpCode.trim()
                  ? 'تأكيد الرمز وتفعيل الحساب'
                  : 'تحققت عبر الرابط — تحديث الحالة'}
              </span>
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D8E2F0] pt-3 text-xs">
              <button
                type="button"
                disabled={isSubmitting || resendCooldownSec > 0}
                onClick={() => void handleResendVerification()}
                className="inline-flex items-center gap-1.5 font-semibold text-[#2878D0] hover:text-[#123B70] disabled:text-[#64748B]"
              >
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {resendCooldownSec > 0
                    ? `إعادة الإرسال بعد ${formatCountdownSeconds(resendCooldownSec)}`
                    : 'إعادة إرسال رسالة التأكيد'}
                </span>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={enterGuestMode}
                className="font-semibold text-[#475569] hover:text-[#123B70] underline underline-offset-4"
              >
                الاستمرار كضيف
              </button>
            </div>
          </form>
        )}

        {/* Screen 3: Forgot Password */}
        {screen === 'forgot_password' && (
          <form onSubmit={(e) => void handleForgotSubmit(e)} noValidate className="space-y-4 p-5">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setScreen('auth');
                setErrorMsg(null);
                setConfirmationMsg(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2878D0] hover:text-[#123B70]"
            >
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>العودة لتسجيل الدخول</span>
            </button>

            <div className="rounded-xl border border-[#D8E2F0] bg-[#F8FAFC] p-3.5 text-xs leading-relaxed text-[#475569]">
              أدخل بريدك الإلكتروني المسجل وسنرسل لك رابطاً آمناً لاستعادة كلمة المرور دون فقدان
              أي من بياناتك.
            </div>

            <div>
              <label
                htmlFor="forgot-email-input"
                className="mb-1.5 block text-xs font-semibold text-[#123B70]"
              >
                البريد الإلكتروني
                <span className="mr-1 text-[#D64545]">*</span>
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  id="forgot-email-input"
                  type="email"
                  required
                  dir="auto"
                  autoComplete="email"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="name@store.com"
                  maxLength={160}
                  className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] py-2.5 pr-9 pl-3 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:border-[#2878D0] focus:outline-none"
                />
              </div>
            </div>

            {recoverySent && (
              <div className="space-y-2 rounded-xl border border-[#D8E2F0] bg-[#F8FAFC] p-3">
                <p className="text-[11px] font-semibold text-[#123B70]">
                  هل وصلك رمز رقمي بدلاً من الرابط؟ أدخله هنا:
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    placeholder="رمز الاستعادة"
                    className="flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-center font-mono text-xs text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isSubmitting || !recoveryCode.trim()}
                    onClick={() => void handleVerifyRecoveryCode()}
                    className="rounded-lg bg-[#123B70] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0E2E59] disabled:opacity-50"
                  >
                    تحقق
                  </button>
                </div>
              </div>
            )}

            {confirmationMsg && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-[#16865B]/30 bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#16865B]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{confirmationMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#D64545]/30 bg-[#FDF1F1] px-3.5 py-2.5 text-xs font-medium text-[#D64545]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || (recoverySent && resendCooldownSec > 0)}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#2878D0] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1F63B0] transition-colors disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>
                {recoverySent && resendCooldownSec > 0
                  ? `إعادة الإرسال بعد ${formatCountdownSeconds(resendCooldownSec)}`
                  : recoverySent
                    ? 'إعادة إرسال رابط الاستعادة'
                    : 'إرسال رابط استعادة كلمة المرور'}
              </span>
            </button>

            <div className="flex justify-end border-t border-[#D8E2F0] pt-3 text-xs">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={enterGuestMode}
                className="font-semibold text-[#475569] hover:text-[#123B70] underline underline-offset-4"
              >
                الاستمرار كضيف
              </button>
            </div>
          </form>
        )}

        {/* Screen 4: Set New Password after PASSWORD_RECOVERY */}
        {screen === 'reset_password' && (
          <form
            onSubmit={(e) => void handleResetPasswordSubmit(e)}
            noValidate
            className="space-y-4 p-5"
          >
            <div className="rounded-xl border border-[#2878D0]/25 bg-[#E8F2FF] p-3.5 text-xs leading-relaxed text-[#123B70]">
              تم التحقق من هويتك بنجاح. أدخل كلمة المرور الجديدة لإكمال تسجيل الدخول.
            </div>

            <div>
              <label
                htmlFor="reset-new-password-input"
                className="mb-1.5 block text-xs font-semibold text-[#123B70]"
              >
                كلمة المرور الجديدة
                <span className="mr-1 text-[#D64545]">*</span>
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  id="reset-new-password-input"
                  type={showRecoveryPassword ? 'text' : 'password'}
                  required
                  dir="auto"
                  autoComplete="new-password"
                  value={newRecoveryPassword}
                  onChange={(e) => setNewRecoveryPassword(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="6 أحرف على الأقل"
                  maxLength={128}
                  className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] py-2.5 pr-9 pl-10 text-sm text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowRecoveryPassword((prev) => !prev)}
                  aria-label={showRecoveryPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#64748B] hover:text-[#123B70]"
                >
                  {showRecoveryPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="reset-confirm-password-input"
                className="mb-1.5 block text-xs font-semibold text-[#123B70]"
              >
                تأكيد كلمة المرور الجديدة
                <span className="mr-1 text-[#D64545]">*</span>
              </label>
              <input
                id="reset-confirm-password-input"
                type={showRecoveryPassword ? 'text' : 'password'}
                required
                dir="auto"
                autoComplete="new-password"
                value={confirmRecoveryPassword}
                onChange={(e) => setConfirmRecoveryPassword(e.target.value)}
                disabled={isSubmitting}
                placeholder="أعد كتابة كلمة المرور الجديدة"
                maxLength={128}
                className="w-full rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#1E293B] focus:border-[#2878D0] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#D64545]/30 bg-[#FDF1F1] px-3.5 py-2.5 text-xs font-medium text-[#D64545]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#2878D0] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1F63B0] transition-colors disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>حفظ كلمة المرور والدخول</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
