/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { getSession, saveSession, touchSession } from './db';

export const SESSION_COOKIE_NAME = 'nisab_sid';
export const SESSION_TOKEN_HEADER = 'x-nisab-session';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  if (
    a.length !== b.length ||
    a.length === 0 ||
    a.length % 2 !== 0 ||
    !/^[0-9a-f]+$/i.test(a) ||
    !/^[0-9a-f]+$/i.test(b)
  ) {
    return false;
  }
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const rawVal = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

/**
 * Extracts candidate composite session credentials (`sessionId.secretToken`) from
 * X-Nisab-Session header and/or HttpOnly cookie (supporting iframe previews & fallback).
 */
export function extractSessionCandidates(req: Request): Array<{
  sessionId: string;
  token: string;
}> {
  const candidates: Array<{ sessionId: string; token: string }> = [];
  const headerVal = req.header(SESSION_TOKEN_HEADER);
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieVal = cookies[SESSION_COOKIE_NAME];

  for (const raw of [headerVal, cookieVal]) {
    if (!raw || typeof raw !== 'string') continue;
    const dotIdx = raw.indexOf('.');
    if (dotIdx <= 0 || dotIdx >= raw.length - 1) continue;

    const sessionId = raw.slice(0, dotIdx).trim();
    const token = raw.slice(dotIdx + 1).trim();
    if (!/^[a-zA-Z0-9_-]{12,64}$/.test(sessionId) || token.length < 32) {
      continue;
    }
    candidates.push({ sessionId, token });
  }

  return candidates;
}

export async function issueNewSession(
  req: Request,
  res: Response,
  ownerUserId: string | null = null
): Promise<{
  sessionId: string;
  compositeToken: string;
}> {
  const sessionId = crypto.randomUUID();
  const secretToken = crypto.randomBytes(32).toString('hex');
  const now = new Date().toISOString();

  await saveSession({
    sessionId,
    tokenHash: hashToken(secretToken),
    ownerUserId,
    ...(ownerUserId ? { claimedAt: now } : {}),
    createdAt: now,
    lastActiveAt: now,
  });

  const isHttpsOrProd =
    process.env.NODE_ENV === 'production' ||
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https';

  const compositeToken = `${sessionId}.${secretToken}`;
  res.cookie(SESSION_COOKIE_NAME, compositeToken, {
    httpOnly: true,
    sameSite: isHttpsOrProd ? 'none' : 'lax',
    secure: isHttpsOrProd,
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });

  return { sessionId, compositeToken };
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttpsOrProd =
    process.env.NODE_ENV === 'production' ||
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https';

  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: isHttpsOrProd ? 'none' : 'lax',
    secure: isHttpsOrProd,
    path: '/',
  });
}

export function verifySessionTokenString(rawToken: string | undefined): string | null {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0 || dotIdx >= rawToken.length - 1) return null;

  const sessionId = rawToken.slice(0, dotIdx).trim();
  const token = rawToken.slice(dotIdx + 1).trim();
  if (!/^[a-zA-Z0-9_-]{12,64}$/.test(sessionId) || token.length < 32) {
    return null;
  }

  const record = getSession(sessionId);
  if (!record) return null;

  const providedHash = hashToken(token);
  return safeEqualHex(providedHash, record.tokenHash) ? record.sessionId : null;
}

export function verifySessionRequest(req: Request): string | null {
  const candidates = extractSessionCandidates(req);
  for (const cred of candidates) {
    const record = getSession(cred.sessionId);
    if (!record) continue;

    const providedHash = hashToken(cred.token);
    if (safeEqualHex(providedHash, record.tokenHash)) {
      return record.sessionId;
    }
  }

  return null;
}

export interface AuthenticatedRequest extends Request {
  sessionId?: string;
  newSessionToken?: string;
}

/**
 * Resilient session middleware: validates existing session if present,
 * and automatically issues a fresh valid session when missing or stale
 * (e.g., after Cloud Run cold starts or container restarts) so user requests never fail with 401.
 */
export async function ensureOrIssueSessionMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const existingId = verifySessionRequest(req);
    if (existingId) {
      req.sessionId = existingId;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        await touchSession(existingId);
      }
      next();
      return;
    }

    const issued = await issueNewSession(req, res);
    req.sessionId = issued.sessionId;
    req.newSessionToken = issued.compositeToken;
    next();
  } catch (err) {
    console.error('[Al-Nisab Session Auto-Issue Error]:', err);
    res.status(500).json({
      error: 'تعذر تهيئة جلسة العمل على الخادم.',
    });
  }
}

// Bounded sliding-window rate limiter + burst protection per session for AI endpoints
const chatRateBuckets = new Map<string, number[]>();
const MAX_RATE_BUCKETS = 5000;

export function checkAiBurstAndRateLimit(
  bucketKey: string,
  opts: { maxPerMinute?: number; maxPer10Seconds?: number } = {}
): { allowed: boolean; retryAfterSeconds?: number } {
  const { maxPerMinute = 60, maxPer10Seconds = 8 } = opts;
  const now = Date.now();
  const minuteStart = now - 60_000;
  const burstStart = now - 10_000;

  if (chatRateBuckets.size > MAX_RATE_BUCKETS) {
    for (const [key, times] of chatRateBuckets.entries()) {
      const fresh = times.filter((t) => t > minuteStart);
      if (fresh.length === 0) {
        chatRateBuckets.delete(key);
      } else {
        chatRateBuckets.set(key, fresh);
      }
    }
  }

  const timestamps = (chatRateBuckets.get(bucketKey) ?? []).filter((t) => t > minuteStart);
  const recentBurstCount = timestamps.filter((t) => t > burstStart).length;

  if (recentBurstCount >= maxPer10Seconds) {
    chatRateBuckets.set(bucketKey, timestamps);
    return { allowed: false, retryAfterSeconds: 10 };
  }

  if (timestamps.length >= maxPerMinute) {
    chatRateBuckets.set(bucketKey, timestamps);
    return { allowed: false, retryAfterSeconds: 15 };
  }

  timestamps.push(now);
  chatRateBuckets.set(bucketKey, timestamps);
  return { allowed: true };
}

export function checkChatRateLimit(sessionId: string, maxPerMinute = 60): boolean {
  return checkAiBurstAndRateLimit(sessionId, {
    maxPerMinute,
    maxPer10Seconds: Math.min(Math.max(Math.ceil(maxPerMinute / 6), 4), 10),
  }).allowed;
}

/**
 * Extracts normalized client IP using Express trust proxy configuration.
 */
export function extractClientIp(req: Request): string {
  const rawIp = (req.ip || req.socket?.remoteAddress || 'unknown').trim();
  if (rawIp.startsWith('::ffff:')) {
    return rawIp.slice(7);
  }
  return rawIp || 'unknown';
}

/**
 * Enforces IP-level sliding-window limits on AI endpoints so clearing cookies/localStorage
 * cannot bypass free-tier abuse protection.
 */
export function checkIpAiRateLimit(
  req: Request,
  scope: string,
  opts: { maxPerMinute?: number; maxPer10Seconds?: number } = {}
): { allowed: boolean; retryAfterSeconds?: number; ip: string } {
  const ip = extractClientIp(req);
  const res = checkAiBurstAndRateLimit(`ip:${scope}:${ip}`, {
    maxPerMinute: opts.maxPerMinute ?? 30,
    maxPer10Seconds: opts.maxPer10Seconds ?? 8,
  });
  return { ...res, ip };
}

// Per-session serialization queue so concurrent or rapid AI requests never collide or corrupt state
const sessionTaskLocks = new Map<string, Promise<void>>();

export async function withSessionTaskLock<T>(
  namespace: string,
  sessionId: string,
  task: () => Promise<T>
): Promise<T> {
  const lockKey = `${namespace}:${sessionId}`;
  const prior = sessionTaskLocks.get(lockKey) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const currentDone = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = prior.catch(() => undefined).then(() => currentDone);
  sessionTaskLocks.set(lockKey, chained);

  await prior.catch(() => undefined);
  try {
    return await task();
  } finally {
    releaseCurrent();
    if (sessionTaskLocks.get(lockKey) === chained) {
      sessionTaskLocks.delete(lockKey);
    }
  }
}

export async function withSessionChatLock<T>(
  sessionId: string,
  task: () => Promise<T>
): Promise<T> {
  return withSessionTaskLock('chat', sessionId, task);
}
