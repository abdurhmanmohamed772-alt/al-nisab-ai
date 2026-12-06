/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// In-memory store for server-issued Bearer tokens (never written to localStorage/sessionStorage)
let inMemoryAccountBearerToken: string | null = null;

export function setInMemoryAccountBearerToken(token: string | null): void {
  inMemoryAccountBearerToken = token && token.trim() ? token.trim() : null;
}

export function getInMemoryAccountBearerToken(): string | null {
  return inMemoryAccountBearerToken;
}

export function clearInMemoryAccountBearerToken(): void {
  inMemoryAccountBearerToken = null;
}
