/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';

export interface RuntimeSupabasePublicConfig {
  supabaseUrl?: string | null;
  supabaseAnonKey?: string | null;
}

const SUPABASE_AUTH_STORAGE_KEY = 'nisab_supabase_auth_v1';

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';

function resolveUrlAndAnonKey(override?: RuntimeSupabasePublicConfig): {
  url: string;
  anonKey: string;
} {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL
      ? String(import.meta.env.VITE_SUPABASE_URL).trim()
      : '';
  const envAnonKey =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY
      ? String(import.meta.env.VITE_SUPABASE_ANON_KEY).trim()
      : '';

  const url = (override?.supabaseUrl?.trim() || envUrl).replace(/\/+$/, '');
  const anonKey = override?.supabaseAnonKey?.trim() || envAnonKey;

  return { url, anonKey };
}

export function initSupabaseClient(
  override?: RuntimeSupabasePublicConfig
): SupabaseClient | null {
  const { url, anonKey } = resolveUrlAndAnonKey(override);
  if (!url || !anonKey) {
    return cachedClient;
  }

  const nextKey = `${url}::${anonKey}`;
  if (cachedClient && cachedConfigKey === nextKey) {
    return cachedClient;
  }

  cachedConfigKey = nextKey;
  cachedClient = createClient(url, anonKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: SUPABASE_AUTH_STORAGE_KEY,
    },
  });

  return cachedClient;
}

export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  return initSupabaseClient();
}

export async function getValidSupabaseAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) {
      return null;
    }

    const session = data.session;
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof session.expires_at === 'number' && session.expires_at - nowSec <= 45) {
      const refreshed = await client.auth.refreshSession();
      if (refreshed.error || !refreshed.data.session?.access_token) {
        return null;
      }
      return refreshed.data.session.access_token;
    }

    return session.access_token || null;
  } catch {
    return null;
  }
}

export function translateSupabaseAuthErrorAr(rawError: unknown): string {
  const message =
    rawError instanceof Error
      ? rawError.message
      : typeof rawError === 'object' &&
          rawError !== null &&
          'message' in rawError &&
          typeof (rawError as { message?: unknown }).message === 'string'
        ? (rawError as { message: string }).message
        : String(rawError ?? '');

  const lower = message.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  }
  if (lower.includes('email not confirmed')) {
    return 'الحساب بانتظار تأكيد البريد الإلكتروني. افتح بريدك واضغط رابط التفعيل أو أدخل رمز التحقق.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول أو استعادة كلمة المرور.';
  }
  if (lower.includes('password should be at least')) {
    return 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.';
  }
  if (lower.includes('new password should be different')) {
    return 'يجب أن تكون كلمة المرور الجديدة مختلفة عن كلمة المرور السابقة.';
  }
  if (lower.includes('unable to validate email address') || lower.includes('invalid email')) {
    return 'صيغة البريد الإلكتروني غير صالحة.';
  }
  if (
    lower.includes('for security purposes, you can only request this after') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return 'تم إرسال عدة طلبات متتالية. يرجى الانتظار قليلاً ثم المحاولة مجدداً.';
  }
  if (lower.includes('token has expired') || lower.includes('otp_expired')) {
    return 'انتهت صلاحية رمز أو رابط التحقق. يرجى طلب رسالة تحقق جديدة.';
  }
  if (lower.includes('invalid otp') || lower.includes('token is invalid')) {
    return 'رمز التحقق غير صحيح أو منتهي الصلاحية.';
  }
  if (lower.includes('unsupported provider') || lower.includes('provider is not enabled')) {
    return 'مزود تسجيل الدخول بحساب Google غير مفعّل حالياً في إعدادات Supabase Dashboard.';
  }
  if (lower.includes('signups not allowed')) {
    return 'تسجيل الحسابات الجديدة متوقف مؤقتاً في إعدادات المشروع.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('fetch')
  ) {
    return 'تعذر الاتصال بخدمة المصادقة حالياً. تحقق من اتصالك بالإنترنت ثم حاول مجدداً — بيانات جلستك محفوظة بأمان.';
  }

  return message.trim()
    ? `تعذر إتمام عملية المصادقة: ${message}`
    : 'حدث خطأ غير متوقع أثناء المصادقة. بيانات جلستك محفوظة بأمان.';
}
