import axios from 'axios';
import { SERVICE_STATUS } from '@devcrew/shared-types';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';

const aiEngineHttp = axios.create({
  baseURL: env.AI_ENGINE_URL,
  timeout: env.AI_ENGINE_TIMEOUT_MS,
  proxy: false,
});

aiEngineHttp.interceptors.response.use(
  (res) => res,
  (error) => {
    if (error.name === 'CanceledError' || error.code === 'ERR_CANCELED') {
      return Promise.reject(error);
    }
    const status = error.response?.status;
    const rawDetail = error.response?.data?.detail || error.response?.data?.message;
    if (status && [429, 502, 503, 504].includes(status)) {
      return Promise.reject(
        new AppError(
          rawDetail || `AI provider unavailable (HTTP ${status}). Please retry.`,
          status,
          'LLM_PROVIDER_UNAVAILABLE'
        )
      );
    }
    if (error.code === 'ECONNABORTED') {
      return Promise.reject(
        new AppError('AI Engine request timed out. Please retry.', 504, 'AI_ENGINE_TIMEOUT')
      );
    }
    if (rawDetail && status >= 400) {
      return Promise.reject(new AppError(String(rawDetail), status, 'AI_ENGINE_ERROR'));
    }
    return Promise.reject(error);
  }
);

function buildInternalHeaders() {
  const headers = {};
  if (env.INTERNAL_SERVICE_SECRET) {
    headers['X-Internal-Service-Token'] = env.INTERNAL_SERVICE_SECRET;
  }
  return headers;
}

/**
 * Probe the internal Python FastAPI AI Engine health endpoint.
 * Internal endpoints are never exposed directly to the browser.
 */
export async function checkAiEngineHealth() {
  const startedAt = Date.now();
  try {
    const response = await aiEngineHttp.get('/internal/health', {
      headers: buildInternalHeaders(),
    });
    return {
      status: response.data?.status === 'healthy' ? SERVICE_STATUS.HEALTHY : SERVICE_STATUS.DEGRADED,
      latencyMs: Date.now() - startedAt,
      version: response.data?.version || null,
      details: response.data?.details || null,
    };
  } catch (error) {
    const statusCode = error.response?.status;
    return {
      status: SERVICE_STATUS.UNAVAILABLE,
      latencyMs: Date.now() - startedAt,
      ...(statusCode ? { httpStatus: statusCode } : {}),
      error:
        statusCode === 401 || statusCode === 403
          ? 'Internal service authentication rejected by AI engine'
          : error.code || error.message,
    };
  }
}

export async function executeAiReview(payload) {
  const response = await aiEngineHttp.post('/internal/reviews/execute', payload, {
    headers: buildInternalHeaders(),
    timeout: 15000,
  });
  return response.data;
}

export async function getAiReviewStatus(reviewId) {
  const response = await aiEngineHttp.get(`/internal/reviews/${encodeURIComponent(reviewId)}/status`, {
    headers: buildInternalHeaders(),
    timeout: 10000,
  });
  return response.data;
}

export async function cancelAiReview(reviewId) {
  const response = await aiEngineHttp.post(
    `/internal/reviews/${encodeURIComponent(reviewId)}/cancel`,
    {},
    {
      headers: buildInternalHeaders(),
      timeout: 10000,
    }
  );
  return response.data;
}

export async function generateAiProject(payload) {
  const response = await aiEngineHttp.post('/internal/builder/generate', payload, {
    headers: buildInternalHeaders(),
    timeout: 85000,
  });
  return response.data;
}

export async function iterateAiProject(payload) {
  const response = await aiEngineHttp.post('/internal/builder/iterate', payload, {
    headers: buildInternalHeaders(),
    timeout: 85000,
  });
  return response.data;
}

export async function verifyAiProject(payload) {
  const response = await aiEngineHttp.post('/internal/builder/verify', payload, {
    headers: buildInternalHeaders(),
    timeout: 45000,
  });
  return response.data;
}

export async function converseAiBuilder(payload, { signal } = {}) {
  const response = await aiEngineHttp.post('/internal/builder/converse', payload, {
    headers: buildInternalHeaders(),
    timeout: 85000,
    signal,
  });
  return response.data;
}

export async function openAiBuilderStream(payload, { signal } = {}) {
  const response = await aiEngineHttp.post('/internal/builder/stream', payload, {
    headers: {
      ...buildInternalHeaders(),
      Accept: 'text/event-stream',
    },
    responseType: 'stream',
    timeout: 90000,
    signal,
  });
  return response.data;
}

export async function orchestrateAiAssistant(payload, { signal } = {}) {
  const response = await aiEngineHttp.post('/internal/assistant/chat', payload, {
    headers: buildInternalHeaders(),
    timeout: 55000,
    signal,
  });
  return response.data;
}

export async function openAiAssistantStream(payload, { signal } = {}) {
  const response = await aiEngineHttp.post('/internal/assistant/stream', payload, {
    headers: {
      ...buildInternalHeaders(),
      Accept: 'text/event-stream',
    },
    responseType: 'stream',
    timeout: 65000,
    signal,
  });
  return response.data;
}

export async function transcribeAiAudio(payload) {
  const response = await aiEngineHttp.post('/internal/assistant/transcribe', payload, {
    headers: buildInternalHeaders(),
    timeout: 45000,
  });
  return response.data;
}

export async function synthesizeAiSpeech(payload) {
  const response = await aiEngineHttp.post('/internal/assistant/speech', payload, {
    headers: buildInternalHeaders(),
    responseType: 'arraybuffer',
    timeout: 40000,
  });
  const contentType = String(response.headers['content-type'] || 'application/json');
  const ttsMode = String(response.headers['x-tts-mode'] || 'browser_synthesis');
  return {
    contentType,
    ttsMode,
    buffer: Buffer.from(response.data),
  };
}

export async function summarizeAiHistory(payload) {
  const response = await aiEngineHttp.post('/internal/assistant/summarize', payload, {
    headers: buildInternalHeaders(),
    timeout: 25000,
  });
  return response.data;
}

export async function createAiRealtimeSession(payload) {
  const response = await aiEngineHttp.post('/internal/assistant/realtime-session', payload, {
    headers: buildInternalHeaders(),
    timeout: 25000,
  });
  return response.data;
}

export async function executeAiAssistantToolCall(payload) {
  const response = await aiEngineHttp.post('/internal/assistant/tool-call', payload, {
    headers: buildInternalHeaders(),
    timeout: 55000,
  });
  return response.data;
}
