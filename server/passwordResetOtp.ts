/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import nodemailer from 'nodemailer';

export type OtpPurpose = 'email_verify' | 'forgot_password' | 'google_verify';

interface OtpChallengeRecord {
  emailKey: string;
  purpose: OtpPurpose;
  otpDigestHex: string;
  linkTokenDigestHex: string;
  expiresAtMs: number;
  resendAllowedAtMs: number;
  attemptsLeft: number;
}

export const OTP_EXPIRY_MS = 10 * 60_000;
export const OTP_RESEND_COOLDOWN_MS = 30_000;
export const OTP_MAX_ATTEMPTS = 5;

export function isRealEmailDeliveryConfigured(): boolean {
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasGmail = Boolean(
    process.env.GMAIL_USER?.trim() && process.env.GMAIL_APP_PASSWORD?.trim()
  );
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  return hasResend || hasGmail || hasSmtp;
}

const processOtpSecret =
  process.env.OTP_HMAC_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const activeOtpChallenges = new Map<string, OtpChallengeRecord>();

function normalizeArabicDigits(input: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const easternArabic = '۰۱۲۳۴۵۶۷۸۹';
  return input
    .replace(/[٠-٩]/g, (d) => String(arabicIndic.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(easternArabic.indexOf(d)));
}

export function normalizeOtpEmail(rawEmail: string): {
  ok: boolean;
  email: string;
  error?: string;
} {
  if (typeof rawEmail !== 'string') {
    return { ok: false, email: '', error: 'يرجى إدخال البريد الإلكتروني.' };
  }
  const email = rawEmail.trim().toLowerCase();
  if (!email || email.length > 160) {
    return { ok: false, email: '', error: 'صيغة البريد الإلكتروني غير صالحة.' };
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailRegex.test(email)) {
    return { ok: false, email: '', error: 'صيغة البريد الإلكتروني غير صحيحة.' };
  }
  return { ok: true, email };
}

function computeOtpDigestHex(emailKey: string, codeOrToken: string): string {
  return crypto
    .createHmac('sha256', processOtpSecret)
    .update(`${emailKey}:${codeOrToken}`)
    .digest('hex');
}

function pruneExpiredChallenges(now = Date.now()): void {
  for (const [k, rec] of activeOtpChallenges.entries()) {
    if (now >= rec.expiresAtMs) {
      activeOtpChallenges.delete(k);
    }
  }
}

function sanitizeOriginUrl(rawOrigin?: string): string | null {
  if (!rawOrigin || typeof rawOrigin !== 'string') return null;
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function buildOtpEmailContent(params: {
  otp: string;
  verificationUrl: string | null;
  purpose: OtpPurpose;
}): { subject: string; text: string; html: string } {
  const subject =
    params.purpose === 'google_verify'
      ? 'رمز التحقق لتأكيد حساب Google في نِصاب (Al-Nisab AI)'
      : params.purpose === 'email_verify'
        ? 'تأكيد البريد الإلكتروني لإكمال الدخول في نِصاب (Al-Nisab AI)'
        : 'رمز التحقق لتسجيل الدخول في نِصاب (Al-Nisab AI)';

  const heading =
    params.purpose === 'google_verify'
      ? 'تأكيد ملكية حساب Google'
      : params.purpose === 'email_verify'
        ? 'تأكيد البريد الإلكتروني في نِصاب'
        : 'رمز التحقق لاستعادة الدخول';

  const intro =
    params.purpose === 'google_verify'
      ? 'استخدم رمز التحقق التالي لتأكيد ملكية حساب Google ومتابعة التسجيل في تطبيق نِصاب:'
      : params.purpose === 'email_verify'
        ? 'حسابك بانتظار التحقق من البريد الإلكتروني. أدخل رمز التحقق التالي داخل التطبيق لإتمام الدخول ونقل بيانات جلستك:'
        : 'استخدم رمز التحقق التالي لتسجيل الدخول إلى حسابك في تطبيق نِصاب:';

  const linkLine = params.verificationUrl
    ? `\n\nأو يمكنك تأكيد بريدك مباشرة عبر الرابط التالي:\n${params.verificationUrl}`
    : '';

  const text = `مرحباً،\n\n${intro}\n\nرمز التحقق: ${params.otp}${linkLine}\n\nصلاحية الرمز: 10 دقائق.\nإذا لم تطلب هذا الرمز يمكنك تجاهل هذه الرسالة بأمان.`;

  const linkHtmlBlock = params.verificationUrl
    ? `<p style="margin:20px 0 0;"><a href="${params.verificationUrl}" style="display:inline-block;background:#2878D0;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 20px;border-radius:10px;font-size:14px;">تأكيد البريد الإلكتروني مباشرة</a></p>`
    : '';

  const html = `
    <div dir="rtl" lang="ar" style="font-family:Tahoma,Arial,sans-serif;background:#F3F6FA;padding:24px;color:#1E293B;">
      <div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #D8E2F0;border-radius:16px;padding:24px;">
        <h2 style="margin:0 0 12px;color:#123B70;font-size:18px;">${heading}</h2>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.7;color:#475569;">${intro}</p>
        <div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:12px;padding:16px;text-align:center;">
          <span dir="ltr" style="font-family:monospace;font-size:28px;font-weight:700;letter-spacing:8px;color:#123B70;">${params.otp}</span>
        </div>
        ${linkHtmlBlock}
        <p style="margin:20px 0 0;font-size:12px;color:#64748B;line-height:1.6;">
          صلاحية الرمز 10 دقائق. إذا لم تطلب هذا الإجراء يمكنك تجاهل هذه الرسالة بأمان.
        </p>
      </div>
    </div>
  `.trim();

  return { subject, text, html };
}

async function sendOtpEmailViaResend(params: {
  toEmail: string;
  otp: string;
  verificationUrl: string | null;
  apiKey: string;
  purpose: OtpPurpose;
}): Promise<{ ok: boolean; error?: string }> {
  const fromEmail =
    process.env.RESEND_FROM_EMAIL?.trim() || 'Nisab AI <onboarding@resend.dev>';
  const content = buildOtpEmailContent({
    otp: params.otp,
    verificationUrl: params.verificationUrl,
    purpose: params.purpose,
  });

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [params.toEmail],
      subject: content.subject,
      text: content.text,
      html: content.html,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    return {
      ok: false,
      error: `تعذر إرسال البريد عبر مزود الخدمة (${response.status}): ${errText.slice(0, 140)}`,
    };
  }

  return { ok: true };
}

async function sendOtpEmailViaSmtp(params: {
  toEmail: string;
  otp: string;
  verificationUrl: string | null;
  purpose: OtpPurpose;
}): Promise<{ ok: boolean; configured: boolean; error?: string }> {
  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailPass = process.env.GMAIL_APP_PASSWORD?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();

  if (gmailUser && gmailPass) {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: gmailUser, pass: gmailPass },
    });
    const content = buildOtpEmailContent({
      otp: params.otp,
      verificationUrl: params.verificationUrl,
      purpose: params.purpose,
    });
    const fromAddr = process.env.SMTP_FROM?.trim() || `نِصاب | Al-Nisab AI <${gmailUser}>`;
    await transporter.sendMail({
      from: fromAddr,
      to: params.toEmail,
      subject: content.subject,
      text: content.text,
      html: content.html,
    });
    return { ok: true, configured: true };
  }

  if (smtpHost && smtpUser && smtpPass) {
    const portNum = Number(process.env.SMTP_PORT?.trim() || '465');
    const port = Number.isFinite(portNum) && portNum > 0 ? portNum : 465;
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port,
      secure: port === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });
    const content = buildOtpEmailContent({
      otp: params.otp,
      verificationUrl: params.verificationUrl,
      purpose: params.purpose,
    });
    const fromAddr = process.env.SMTP_FROM?.trim() || `نِصاب | Al-Nisab AI <${smtpUser}>`;
    await transporter.sendMail({
      from: fromAddr,
      to: params.toEmail,
      subject: content.subject,
      text: content.text,
      html: content.html,
    });
    return { ok: true, configured: true };
  }

  return { ok: false, configured: false };
}

export async function requestEmailOtpChallenge(
  rawEmail: string,
  purpose: OtpPurpose = 'forgot_password',
  rawOrigin?: string
): Promise<{
  ok: boolean;
  httpStatus: number;
  email?: string;
  deliveryMode?: 'email';
  expiresInSeconds?: number;
  resendCooldownSeconds?: number;
  maxAttempts?: number;
  retryAfterSeconds?: number;
  error?: string;
}> {
  const now = Date.now();
  pruneExpiredChallenges(now);

  const emailCheck = normalizeOtpEmail(rawEmail);
  if (!emailCheck.ok) {
    return {
      ok: false,
      httpStatus: 400,
      error: emailCheck.error,
    };
  }

  const challengeKey = `${purpose}:${emailCheck.email}`;
  const existing = activeOtpChallenges.get(challengeKey);
  if (existing && now < existing.resendAllowedAtMs) {
    const waitSecs = Math.max(1, Math.ceil((existing.resendAllowedAtMs - now) / 1000));
    return {
      ok: false,
      httpStatus: 429,
      retryAfterSeconds: waitSecs,
      resendCooldownSeconds: waitSecs,
      maxAttempts: OTP_MAX_ATTEMPTS,
      error: `تم إرسال رمز تحقق للتو — يرجى الانتظار ${waitSecs} ثانية قبل إعادة الإرسال.`,
    };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const linkToken = crypto.randomBytes(24).toString('hex');
  const safeOrigin = sanitizeOriginUrl(rawOrigin);
  const verificationUrl = safeOrigin
    ? `${safeOrigin}/?verify_email=${encodeURIComponent(emailCheck.email)}&verify_token=${encodeURIComponent(linkToken)}`
    : null;

  const record: OtpChallengeRecord = {
    emailKey: emailCheck.email,
    purpose,
    otpDigestHex: computeOtpDigestHex(emailCheck.email, otp),
    linkTokenDigestHex: computeOtpDigestHex(emailCheck.email, `link:${linkToken}`),
    expiresAtMs: now + OTP_EXPIRY_MS,
    resendAllowedAtMs: now + OTP_RESEND_COOLDOWN_MS,
    attemptsLeft: OTP_MAX_ATTEMPTS,
  };
  activeOtpChallenges.set(challengeKey, record);

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const sendRes = await sendOtpEmailViaResend({
        toEmail: emailCheck.email,
        otp,
        verificationUrl,
        apiKey: resendKey,
        purpose,
      });
      if (!sendRes.ok) {
        activeOtpChallenges.delete(challengeKey);
        console.error('[Al-Nisab OTP Resend error]:', sendRes.error);
        return {
          ok: false,
          httpStatus: 502,
          error:
            'تعذر تسليم رسالة التحقق عبر مزود البريد حالياً. تأكد من صحة عنوان البريد وإعدادات الإرسال.',
        };
      }
      return {
        ok: true,
        httpStatus: 200,
        email: emailCheck.email,
        deliveryMode: 'email',
        expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
        resendCooldownSeconds: Math.ceil(OTP_RESEND_COOLDOWN_MS / 1000),
        maxAttempts: OTP_MAX_ATTEMPTS,
      };
    } catch (err) {
      activeOtpChallenges.delete(challengeKey);
      console.error('[Al-Nisab OTP Resend exception]:', err);
      return {
        ok: false,
        httpStatus: 502,
        error: 'تعذر الاتصال بخدمة إرسال البريد حالياً.',
      };
    }
  }

  try {
    const smtpRes = await sendOtpEmailViaSmtp({
      toEmail: emailCheck.email,
      otp,
      verificationUrl,
      purpose,
    });
    if (smtpRes.configured && smtpRes.ok) {
      return {
        ok: true,
        httpStatus: 200,
        email: emailCheck.email,
        deliveryMode: 'email',
        expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
        resendCooldownSeconds: Math.ceil(OTP_RESEND_COOLDOWN_MS / 1000),
        maxAttempts: OTP_MAX_ATTEMPTS,
      };
    }
  } catch (err) {
    activeOtpChallenges.delete(challengeKey);
    console.error('[Al-Nisab OTP SMTP error]:', err);
    return {
      ok: false,
      httpStatus: 502,
      error: 'تعذر إرسال رمز التحقق عبر خادم البريد (SMTP). تأكد من بيانات الإرسال وحاول مجدداً.',
    };
  }

  // Never reveal OTP codes in API responses or UI when real email delivery is not configured
  activeOtpChallenges.delete(challengeKey);
  console.warn(
    '[Al-Nisab OTP] Real email delivery is not configured. Add RESEND_API_KEY or GMAIL_USER + GMAIL_APP_PASSWORD or SMTP_* in Secrets.'
  );
  return {
    ok: false,
    httpStatus: 503,
    error:
      'خدمة إرسال البريد الإلكتروني الحقيقي غير مفعّلة على الخادم بعد. لإرسال الرمز إلى بريدك الإلكتروني دون عرضه في التطبيق، أضف RESEND_API_KEY أو (GMAIL_USER و GMAIL_APP_PASSWORD) في إعدادات الأسرار (Secrets).',
  };
}

export function verifyEmailOtpChallenge(params: {
  rawEmail: string;
  rawCode?: string;
  rawToken?: string;
  expectedPurpose?: OtpPurpose;
}): {
  ok: boolean;
  httpStatus: number;
  email?: string;
  purpose?: OtpPurpose;
  attemptsRemaining?: number;
  maxAttempts?: number;
  lockedOut?: boolean;
  error?: string;
} {
  const now = Date.now();
  pruneExpiredChallenges(now);

  const emailCheck = normalizeOtpEmail(params.rawEmail);
  if (!emailCheck.ok) {
    return { ok: false, httpStatus: 400, error: emailCheck.error };
  }

  const rawToken = typeof params.rawToken === 'string' ? params.rawToken.trim() : '';
  const cleanedCode = normalizeArabicDigits(String(params.rawCode ?? '').trim()).replace(
    /\s+/g,
    ''
  );

  if (!rawToken && !/^\d{6}$/.test(cleanedCode)) {
    return {
      ok: false,
      httpStatus: 400,
      maxAttempts: OTP_MAX_ATTEMPTS,
      error: 'يرجى إدخال رمز التحقق المكوّن من 6 أرقام.',
    };
  }

  const purposesToCheck: OtpPurpose[] = params.expectedPurpose
    ? [params.expectedPurpose]
    : ['forgot_password', 'email_verify', 'google_verify'];

  let challengeKey = '';
  let challenge: OtpChallengeRecord | undefined;
  for (const p of purposesToCheck) {
    const k = `${p}:${emailCheck.email}`;
    const candidate = activeOtpChallenges.get(k);
    if (candidate) {
      challengeKey = k;
      challenge = candidate;
      break;
    }
  }

  if (!challenge || now >= challenge.expiresAtMs) {
    if (challengeKey) activeOtpChallenges.delete(challengeKey);
    return {
      ok: false,
      httpStatus: 400,
      attemptsRemaining: 0,
      maxAttempts: OTP_MAX_ATTEMPTS,
      lockedOut: true,
      error: 'انتهت صلاحية رمز التحقق أو لم يُطلب بعد. اضغط على «إعادة إرسال الرمز».',
    };
  }

  let matched = false;
  if (rawToken) {
    if (/^[a-f0-9]{48}$/i.test(rawToken)) {
      const candidateHex = computeOtpDigestHex(emailCheck.email, `link:${rawToken.toLowerCase()}`);
      const expectedBuf = Buffer.from(challenge.linkTokenDigestHex, 'hex');
      const candidateBuf = Buffer.from(candidateHex, 'hex');
      matched =
        expectedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(expectedBuf, candidateBuf);
    }
  } else {
    const candidateHex = computeOtpDigestHex(emailCheck.email, cleanedCode);
    const expectedBuf = Buffer.from(challenge.otpDigestHex, 'hex');
    const candidateBuf = Buffer.from(candidateHex, 'hex');
    matched =
      expectedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(expectedBuf, candidateBuf);
  }

  if (!matched) {
    challenge.attemptsLeft -= 1;
    if (challenge.attemptsLeft <= 0) {
      activeOtpChallenges.delete(challengeKey);
      return {
        ok: false,
        httpStatus: 400,
        attemptsRemaining: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        lockedOut: true,
        error: `تم استنفاد الحد الأقصى للمحاولات (${OTP_MAX_ATTEMPTS} محاولات). اطلب رمز تحقق جديداً.`,
      };
    }
    return {
      ok: false,
      httpStatus: 400,
      attemptsRemaining: challenge.attemptsLeft,
      maxAttempts: OTP_MAX_ATTEMPTS,
      lockedOut: false,
      error: `رمز التحقق غير صحيح (المتبقي ${challenge.attemptsLeft} من ${OTP_MAX_ATTEMPTS} محاولات).`,
    };
  }

  const matchedPurpose = challenge.purpose;
  activeOtpChallenges.delete(challengeKey);
  return {
    ok: true,
    httpStatus: 200,
    email: emailCheck.email,
    purpose: matchedPurpose,
    attemptsRemaining: OTP_MAX_ATTEMPTS,
    maxAttempts: OTP_MAX_ATTEMPTS,
  };
}
