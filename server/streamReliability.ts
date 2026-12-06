/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { GenerateContentResponse, GoogleGenAI } from '@google/genai';
import type { Request, Response } from 'express';

export const DEFAULT_STREAM_TTFT_TIMEOUT_MS =
  Number(process.env.GEMINI_STREAM_TTFT_TIMEOUT_MS) || 18_000;
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS =
  Number(process.env.GEMINI_STREAM_IDLE_TIMEOUT_MS) || 15_000;
export const DEFAULT_STREAM_TOTAL_TIMEOUT_MS =
  Number(process.env.GEMINI_STREAM_TOTAL_TIMEOUT_MS) || 50_000;
export const DEFAULT_SSE_HEARTBEAT_INTERVAL_MS = 5_000;

function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(
      signal.reason instanceof Error ? signal.reason : new Error('GEMINI_REQUEST_TIMEOUT')
    );
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason instanceof Error ? signal.reason : new Error('GEMINI_REQUEST_TIMEOUT'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export interface StreamTurnParams {
  ai: Pick<GoogleGenAI, 'models'> | {
    models: {
      generateContentStream: GoogleGenAI['models']['generateContentStream'];
    };
  };
  request: Parameters<GoogleGenAI['models']['generateContentStream']>[0];
  ttftTimeoutMs?: number;
  chunkIdleTimeoutMs?: number;
  totalTimeoutMs?: number;
  externalAbortSignal?: AbortSignal;
  onDelta: (chunkText: string) => void;
}

export async function generateStreamTurnWithTimeout(params: StreamTurnParams): Promise<{
  text: string;
  functionCalls: GenerateContentResponse['functionCalls'];
  lastChunk: GenerateContentResponse | null;
  streamedAnyText: boolean;
}> {
  const {
    ai,
    request,
    ttftTimeoutMs = DEFAULT_STREAM_TTFT_TIMEOUT_MS,
    chunkIdleTimeoutMs = DEFAULT_STREAM_IDLE_TIMEOUT_MS,
    totalTimeoutMs = DEFAULT_STREAM_TOTAL_TIMEOUT_MS,
    externalAbortSignal,
    onDelta,
  } = params;

  const controller = new AbortController();
  let ttftTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let totalTimer: ReturnType<typeof setTimeout> | null = null;
  let firstChunkReceived = false;

  const onExternalAbort = () => {
    controller.abort(new Error('CLIENT_REQUEST_ABORTED'));
  };

  if (externalAbortSignal) {
    if (externalAbortSignal.aborted) {
      throw new Error('CLIENT_REQUEST_ABORTED');
    }
    externalAbortSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const clearAllTimers = () => {
    if (ttftTimer !== null) {
      clearTimeout(ttftTimer);
      ttftTimer = null;
    }
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    if (totalTimer !== null) {
      clearTimeout(totalTimer);
      totalTimer = null;
    }
  };

  const resetIdleTimer = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
    }
    idleTimer = setTimeout(() => {
      if (!controller.signal.aborted) {
        controller.abort(new Error('GEMINI_STREAM_IDLE_TIMEOUT'));
      }
    }, chunkIdleTimeoutMs);
  };

  totalTimer = setTimeout(() => {
    if (!controller.signal.aborted) {
      controller.abort(new Error('GEMINI_STREAM_TOTAL_TIMEOUT'));
    }
  }, totalTimeoutMs);

  ttftTimer = setTimeout(() => {
    if (!firstChunkReceived && !controller.signal.aborted) {
      controller.abort(new Error('GEMINI_STREAM_TTFT_TIMEOUT'));
    }
  }, ttftTimeoutMs);

  let accumulatedText = '';
  let lastChunk: GenerateContentResponse | null = null;
  let collectedFunctionCalls: NonNullable<GenerateContentResponse['functionCalls']> = [];
  let streamedAnyText = false;
  let iterator: AsyncIterator<GenerateContentResponse> | null = null;

  try {
    const stream = await raceWithAbort(
      ai.models.generateContentStream({
        ...request,
        config: {
          ...request.config,
          abortSignal: controller.signal,
        },
      }),
      controller.signal
    );

    iterator = stream[Symbol.asyncIterator]();

    while (true) {
      const step = await raceWithAbort(iterator.next(), controller.signal);
      if (step.done) break;

      const chunk = step.value;
      if (!firstChunkReceived) {
        firstChunkReceived = true;
        if (ttftTimer !== null) {
          clearTimeout(ttftTimer);
          ttftTimer = null;
        }
      }
      resetIdleTimer();

      if (controller.signal.aborted) {
        throw controller.signal.reason instanceof Error
          ? controller.signal.reason
          : new Error('GEMINI_REQUEST_TIMEOUT');
      }

      lastChunk = chunk;
      if (chunk.functionCalls && chunk.functionCalls.length > 0) {
        collectedFunctionCalls = collectedFunctionCalls.concat(chunk.functionCalls);
      }
      const delta = chunk.text;
      if (typeof delta === 'string' && delta.length > 0) {
        accumulatedText += delta;
        streamedAnyText = true;
        onDelta(delta);
      }
    }

    return {
      text: accumulatedText,
      functionCalls: collectedFunctionCalls.length > 0 ? collectedFunctionCalls : undefined,
      lastChunk,
      streamedAnyText,
    };
  } finally {
    clearAllTimers();
    if (externalAbortSignal) {
      externalAbortSignal.removeEventListener('abort', onExternalAbort);
    }
    if (iterator && typeof iterator.return === 'function') {
      void Promise.resolve(iterator.return()).catch(() => undefined);
    }
  }
}

export interface SseStreamController {
  readonly signal: AbortSignal;
  readonly started: boolean;
  readonly clientDisconnected: boolean;
  readonly terminalEventSent: boolean;
  start: () => void;
  sendEvent: (eventPayload: Record<string, unknown>) => boolean;
  finishWithDone: (payload: unknown) => boolean;
  finishWithError: (errorPayload: Record<string, unknown>) => boolean;
  cleanup: () => void;
}

export function createSseStreamController(params: {
  req: Pick<Request, 'on' | 'off' | 'destroyed'>;
  res: Pick<
    Response,
    'status' | 'setHeader' | 'flushHeaders' | 'write' | 'end' | 'on' | 'off' | 'writableEnded' | 'writableFinished' | 'destroyed'
  >;
  requestId: string;
  heartbeatIntervalMs?: number;
}): SseStreamController {
  const {
    req,
    res,
    requestId,
    heartbeatIntervalMs = DEFAULT_SSE_HEARTBEAT_INTERVAL_MS,
  } = params;

  const abortController = new AbortController();
  let started = false;
  let clientDisconnected = false;
  let terminalEventSent = false;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let cleanedUp = false;

  const isWritable = () => !res.writableEnded && !res.destroyed && !clientDisconnected;

  const stopHeartbeat = () => {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const safeWriteRaw = (rawText: string): boolean => {
    if (!isWritable()) return false;
    try {
      res.write(rawText);
      return true;
    } catch {
      return false;
    }
  };

  const safeEnd = () => {
    stopHeartbeat();
    if (!res.writableEnded && !res.destroyed) {
      try {
        res.end();
      } catch {
        // Ignore socket write-after-close errors
      }
    }
  };

  const markDisconnected = (reason: string) => {
    if (clientDisconnected || res.writableFinished || res.writableEnded) return;
    clientDisconnected = true;
    stopHeartbeat();
    if (!abortController.signal.aborted) {
      abortController.abort(new Error(reason));
    }
    console.info(`[Al-Nisab Chat Stream Aborted][${requestId}] reason=${reason}`);
  };

  const onResClose = () => {
    if (!res.writableFinished && !res.writableEnded) {
      markDisconnected('CLIENT_SOCKET_CLOSED');
    } else {
      stopHeartbeat();
    }
  };

  const onReqAborted = () => {
    markDisconnected('CLIENT_REQUEST_ABORTED');
  };

  res.on('close', onResClose);
  req.on('aborted', onReqAborted);

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    stopHeartbeat();
    res.off('close', onResClose);
    req.off('aborted', onReqAborted);
  };

  const start = () => {
    if (started || !isWritable()) return;
    started = true;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    safeWriteRaw(': connected\n\n');

    heartbeatTimer = setInterval(() => {
      if (!isWritable()) {
        stopHeartbeat();
        return;
      }
      safeWriteRaw(': ping\n\n');
    }, heartbeatIntervalMs);
  };

  const sendEvent = (eventPayload: Record<string, unknown>): boolean => {
    if (!started) start();
    if (!isWritable()) return false;
    return safeWriteRaw(`data: ${JSON.stringify(eventPayload)}\n\n`);
  };

  const finishWithDone = (payload: unknown): boolean => {
    if (terminalEventSent) return false;
    stopHeartbeat();
    if (!isWritable()) {
      safeEnd();
      return false;
    }
    const wrote = sendEvent({ type: 'done', payload });
    terminalEventSent = wrote;
    safeEnd();
    return wrote;
  };

  const finishWithError = (errorPayload: Record<string, unknown>): boolean => {
    if (terminalEventSent) return false;
    stopHeartbeat();
    if (!isWritable()) {
      safeEnd();
      return false;
    }
    const wrote = sendEvent({ type: 'error', ...errorPayload });
    terminalEventSent = wrote;
    safeEnd();
    return wrote;
  };

  return {
    get signal() {
      return abortController.signal;
    },
    get started() {
      return started;
    },
    get clientDisconnected() {
      return clientDisconnected;
    },
    get terminalEventSent() {
      return terminalEventSent;
    },
    start,
    sendEvent,
    finishWithDone,
    finishWithError,
    cleanup,
  };
}
