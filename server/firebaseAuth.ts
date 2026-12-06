/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { VerifiedSupabaseUser } from './supabaseRepository';

interface FirebaseAppletConfig {
  projectId?: string;
  apiKey?: string;
}

interface CachedFirebaseVerification {
  user: VerifiedSupabaseUser;
  expiresAtMs: number;
}

const verifiedTokenCache = new Map<string, CachedFirebaseVerification>();
const MAX_FIREBASE_TOKEN_CACHE = 500;

let cachedConfigLoaded = false;
let cachedConfig: FirebaseAppletConfig | null = null;

function loadFirebaseAppletConfig(): FirebaseAppletConfig | null {
  if (cachedConfigLoaded) return cachedConfig;
  cachedConfigLoaded = true;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      cachedConfig = null;
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;
    const projectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
    const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
    if (!projectId || !apiKey || projectId === 'remixed-project-id') {
      cachedConfig = null;
      return null;
    }
    cachedConfig = { projectId, apiKey };
    return cachedConfig;
  } catch {
    cachedConfig = null;
    return null;
  }
}

export function isFirebaseAuthConfigured(): boolean {
  return loadFirebaseAppletConfig() !== null;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = Buffer.from(padded, 'base64').toString('utf-8');
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function pruneTokenCache(now = Date.now()): void {
  if (verifiedTokenCache.size <= MAX_FIREBASE_TOKEN_CACHE) return;
  for (const [k, entry] of verifiedTokenCache.entries()) {
    if (now >= entry.expiresAtMs || verifiedTokenCache.size > MAX_FIREBASE_TOKEN_CACHE) {
      verifiedTokenCache.delete(k);
    }
  }
}

export async function verifyFirebaseBearerUser(
  authorizationHeader: string | undefined
): Promise<VerifiedSupabaseUser | null> {
  const cfg = loadFirebaseAppletConfig();
  if (!cfg?.projectId || !cfg?.apiKey || !authorizationHeader) return null;

  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) return null;
  const idToken = match[1].trim();
  if (!idToken || idToken.startsWith('nisab_acct.')) return null;

  const payload = decodeJwtPayload(idToken);
  if (!payload) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const iss = typeof payload.iss === 'string' ? payload.iss : '';
  const sub = typeof payload.sub === 'string' ? payload.sub : '';

  if (
    exp <= nowSec + 5 ||
    aud !== cfg.projectId ||
    iss !== `https://securetoken.google.com/${cfg.projectId}` ||
    !sub ||
    sub.length > 128
  ) {
    return null;
  }

  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const nowMs = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && nowMs < cached.expiresAtMs) {
    return cached.user;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: controller.signal,
        }
      );
      if (!res.ok) return null;

      const data = (await res.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          emailVerified?: boolean;
          displayName?: string;
          disabled?: boolean;
          providerUserInfo?: Array<{ providerId?: string }>;
        }>;
      };

      const fbUser = data.users?.[0];
      if (!fbUser || fbUser.disabled || !fbUser.localId || fbUser.localId !== sub) {
        return null;
      }

      const email = fbUser.email?.trim().toLowerCase() ?? '';
      if (!email) return null;

      const isGoogle = Boolean(
        fbUser.providerUserInfo?.some((p) => p.providerId === 'google.com')
      );

      const verifiedUser: VerifiedSupabaseUser = {
        userId: fbUser.localId,
        email,
        emailConfirmed: Boolean(fbUser.emailVerified),
        provider: isGoogle ? 'google' : 'email',
        ...(fbUser.displayName?.trim()
          ? { storeName: fbUser.displayName.trim().slice(0, 80) }
          : {}),
      };

      const cacheUntilMs = Math.min(nowMs + 5 * 60_000, exp * 1000 - 5000);
      if (cacheUntilMs > nowMs) {
        verifiedTokenCache.set(tokenHash, {
          user: verifiedUser,
          expiresAtMs: cacheUntilMs,
        });
        pruneTokenCache(nowMs);
      }

      return verifiedUser;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}
