/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import type { VerifiedSupabaseUser } from './supabaseRepository';
import { getEmailCredentialByUserId } from './db';

const LOCAL_TOKEN_PREFIX = 'nisab_acct.';
const LOCAL_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const ephemeralSigningSecret = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.AUTH_TOKEN_SECRET?.trim() || ephemeralSigningSecret;
}

export function hashAccountPassword(password: string): {
  saltHex: string;
  hashHex: string;
} {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, saltHex, 64);
  return {
    saltHex,
    hashHex: derived.toString('hex'),
  };
}

export function verifyAccountPassword(
  password: string,
  saltHex: string,
  expectedHashHex: string
): boolean {
  if (!password || !saltHex || !expectedHashHex) return false;
  try {
    const derived = crypto.scryptSync(password, saltHex, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function createLocalAccountBearerToken(params: {
  userId: string;
  email: string;
}): string {
  const payload = {
    uid: params.userId,
    email: params.email,
    iat: Date.now(),
    exp: Date.now() + LOCAL_TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${LOCAL_TOKEN_PREFIX}${payloadB64}.${sig}`;
}

export function verifyLocalAccountBearerUser(
  authorizationHeader: string | undefined
): VerifiedSupabaseUser | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) return null;

  const rawToken = match[1].trim();
  if (!rawToken.startsWith(LOCAL_TOKEN_PREFIX)) return null;

  const rest = rawToken.slice(LOCAL_TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf('.');
  if (dotIdx <= 0 || dotIdx >= rest.length - 1) return null;

  const payloadB64 = rest.slice(0, dotIdx);
  const providedSig = rest.slice(dotIdx + 1);

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  const bufProvided = Buffer.from(providedSig, 'utf-8');
  const bufExpected = Buffer.from(expectedSig, 'utf-8');
  if (bufProvided.length !== bufExpected.length) return null;
  if (!crypto.timingSafeEqual(bufProvided, bufExpected)) return null;

  let parsed: { uid?: unknown; email?: unknown; exp?: unknown };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      uid?: unknown;
      email?: unknown;
      exp?: unknown;
    };
  } catch {
    return null;
  }

  if (
    typeof parsed.uid !== 'string' ||
    typeof parsed.email !== 'string' ||
    typeof parsed.exp !== 'number' ||
    Date.now() >= parsed.exp
  ) {
    return null;
  }

  const cred = getEmailCredentialByUserId(parsed.uid);
  if (!cred || cred.email !== parsed.email.toLowerCase()) return null;

  return {
    userId: cred.userId,
    email: cred.email,
    emailConfirmed: cred.emailVerified,
    provider: 'email',
    ...(cred.storeName ? { storeName: cred.storeName } : {}),
  };
}

export function generateDeterministicEmailUserId(email: string): string {
  const normalized = email.trim().toLowerCase();
  const digest = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 20);
  return `usr_${digest}`;
}

export function createRecoveryGrantToken(email: string): string {
  const normalized = email.trim().toLowerCase();
  const payload = {
    purpose: 'pw_reset',
    email: normalized,
    exp: Date.now() + 10 * 60_000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`reset:${payloadB64}`)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyRecoveryGrantToken(email: string, token: string): boolean {
  if (!email || !token) return false;
  const normalized = email.trim().toLowerCase();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx >= token.length - 1) return false;

  const payloadB64 = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`reset:${payloadB64}`)
    .digest('base64url');

  const bufA = Buffer.from(providedSig, 'utf-8');
  const bufB = Buffer.from(expectedSig, 'utf-8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      purpose?: unknown;
      email?: unknown;
      exp?: unknown;
    };
    return (
      parsed.purpose === 'pw_reset' &&
      parsed.email === normalized &&
      typeof parsed.exp === 'number' &&
      Date.now() < parsed.exp
    );
  } catch {
    return false;
  }
}

