import multer from 'multer';
import { PLAN_TIERS, USAGE_FEATURES } from '@devcrew/shared-types';
import {
  synthesizeAiSpeech,
  transcribeAiAudio,
} from '../../integrations/aiEngine.client.js';
import { getRedisClient } from '../../config/redis.js';
import {
  assertFeatureAccess,
  releaseUsageQuota,
  reserveUsageQuota,
} from '../subscriptions/usage.service.js';
import { AppError } from '../../utils/appError.js';
import { logger } from '../../utils/logger.js';

export const MAX_AUDIO_UPLOAD_BYTES = 12 * 1024 * 1024;
export const DAILY_USER_ASSISTANT_REQUEST_LIMIT = 300;
export const DAILY_USER_SPEECH_CHAR_LIMIT = 150000;

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mp4',
  'audio/m4a',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'video/webm',
]);

const localQuotaStore = new Map();

export async function enforceAndTrackUserUsage(userId, { requests = 1, tokens = 0, speechChars = 0 } = {}) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `zorvexa:usage:${userId}:${day}`;
  const redis = getRedisClient();

  if (redis) {
    const reqCount = await redis.hincrby(key, 'requests', requests);
    const tokCount = tokens ? await redis.hincrby(key, 'tokens', tokens) : Number((await redis.hget(key, 'tokens')) || 0);
    const spCount = speechChars
      ? await redis.hincrby(key, 'speechChars', speechChars)
      : Number((await redis.hget(key, 'speechChars')) || 0);
    await redis.expire(key, 86400 * 2);

    if (reqCount > DAILY_USER_ASSISTANT_REQUEST_LIMIT) {
      throw new AppError('Daily assistant request quota reached for your account', 429, 'USAGE_LIMIT_EXCEEDED');
    }
    if (spCount > DAILY_USER_SPEECH_CHAR_LIMIT) {
      throw new AppError('Daily voice synthesis limit reached for your account', 429, 'SPEECH_QUOTA_EXCEEDED');
    }
    return { reqCount, tokCount, spCount };
  }

  const prev = localQuotaStore.get(key) || { requests: 0, tokens: 0, speechChars: 0 };
  const next = {
    requests: prev.requests + requests,
    tokens: prev.tokens + tokens,
    speechChars: prev.speechChars + speechChars,
  };
  localQuotaStore.set(key, next);
  if (next.requests > DAILY_USER_ASSISTANT_REQUEST_LIMIT) {
    throw new AppError('Daily assistant request quota reached for your account', 429, 'USAGE_LIMIT_EXCEEDED');
  }
  return next;
}

export async function transcribeUploadedAudio(
  userId,
  file,
  { language = '', idempotencyKey = null } = {}
) {
  if (!file || !file.buffer || file.buffer.length < 64) {
    throw new AppError('Audio recording is empty or missing', 400, 'EMPTY_AUDIO');
  }

  const normalizedMime = String(file.mimetype || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
    throw new AppError(
      `Unsupported audio MIME type '${normalizedMime}'`,
      415,
      'UNSUPPORTED_AUDIO_FORMAT'
    );
  }

  await assertFeatureAccess(userId, 'voiceAi', {
    featureLabel: 'Voice AI transcription',
    requiredPlan: PLAN_TIERS.PRO,
  });
  const reservation = await reserveUsageQuota(userId, USAGE_FEATURES.VOICE_AI, {
    idempotencyKey,
    requiredPlan: PLAN_TIERS.PRO,
  });

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await transcribeAiAudio({
        audio_base64: file.buffer.toString('base64'),
        filename: file.originalname || 'recording.webm',
        mime_type: normalizedMime,
        language,
      });
    } catch (err) {
      lastErr = err;
      const statusCode = err.response?.status;
      if (statusCode && statusCode < 500 && statusCode !== 429) {
        await releaseUsageQuota(reservation);
        const detail = err.response?.data?.detail || err.message;
        throw new AppError(detail, statusCode, 'TRANSCRIPTION_FAILED');
      }
      logger.warn({ attempt, err: err.message }, 'STT provider attempt failed');
    }
  }

  await releaseUsageQuota(reservation);
  const detail = lastErr?.response?.data?.detail || 'Speech transcription provider unavailable';
  throw new AppError(detail, 502, 'TRANSCRIPTION_PROVIDER_ERROR');
}

export async function generateSpeechFromText(
  userId,
  { text, voice = 'alloy', speed = 1.0, language = 'auto', idempotencyKey = null }
) {
  const cleaned = String(text || '').trim();
  if (!cleaned) {
    throw new AppError('Text is required for speech synthesis', 400, 'EMPTY_SPEECH_TEXT');
  }

  await assertFeatureAccess(userId, 'voiceAi', {
    featureLabel: 'Voice AI speech synthesis',
    requiredPlan: PLAN_TIERS.PRO,
  });
  const reservation = await reserveUsageQuota(userId, USAGE_FEATURES.VOICE_AI, {
    idempotencyKey,
    requiredPlan: PLAN_TIERS.PRO,
  });

  try {
    return await synthesizeAiSpeech({ text: cleaned, voice, speed, language });
  } catch (err) {
    await releaseUsageQuota(reservation);
    const statusCode = err.response?.status || 502;
    const detail = err.response?.data?.detail || 'Speech synthesis failed';
    throw new AppError(detail, statusCode, 'SPEECH_SYNTHESIS_ERROR');
  }
}

export const audioUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AUDIO_UPLOAD_BYTES,
    files: 1,
  },
}).single('audio');
