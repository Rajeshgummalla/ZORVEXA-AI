import crypto from 'node:crypto';
import { VOICE_STATES } from '@devcrew/shared-types';
import { getRedisClient } from '../../config/redis.js';
import { AppError } from '../../utils/appError.js';

const VOICE_SESSION_TTL_SECONDS = 3600;
const VALID_VOICE_STATES = new Set(Object.values(VOICE_STATES));

// In-memory fallback for tests or environments without Redis
const localVoiceStore = new Map();

function sessionKey(sessionId) {
  return `zorvexa:voice:session:${sessionId}`;
}

async function saveSession(session) {
  const redis = getRedisClient();
  if (redis) {
    await redis.set(sessionKey(session.sessionId), JSON.stringify(session), 'EX', VOICE_SESSION_TTL_SECONDS);
    return;
  }
  localVoiceStore.set(session.sessionId, session);
}

async function loadSession(sessionId) {
  const redis = getRedisClient();
  if (redis) {
    const raw = await redis.get(sessionKey(sessionId));
    return raw ? JSON.parse(raw) : null;
  }
  return localVoiceStore.get(sessionId) || null;
}

export async function startVoiceSession(userId, { conversationId = null, language = 'en', voice = 'alloy' } = {}) {
  const session = {
    sessionId: crypto.randomUUID(),
    userId: String(userId),
    conversationId: conversationId ? String(conversationId) : null,
    state: VOICE_STATES.LISTENING,
    language,
    voice,
    muted: false,
    interruptedCount: 0,
    turnCount: 0,
    activeTurnId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await saveSession(session);
  return session;
}

export async function updateVoiceSession(
  userId,
  sessionId,
  { action, state, muted, turnId } = {}
) {
  const existing = await loadSession(sessionId);
  if (!existing || existing.userId !== String(userId)) {
    throw new AppError('Voice session not found', 404, 'VOICE_SESSION_NOT_FOUND');
  }

  if (state && VALID_VOICE_STATES.has(state)) {
    existing.state = state;
  }
  if (typeof muted === 'boolean') {
    existing.muted = muted;
  }

  if (action === 'interrupt') {
    existing.interruptedCount += 1;
    existing.state = VOICE_STATES.LISTENING;
    existing.activeTurnId = null;
  } else if (action === 'start_turn') {
    existing.turnCount += 1;
    existing.activeTurnId = turnId || crypto.randomUUID();
    existing.state = VOICE_STATES.THINKING;
  } else if (action === 'complete_turn') {
    existing.activeTurnId = null;
    existing.state = VOICE_STATES.IDLE;
  } else if (action === 'end') {
    existing.state = VOICE_STATES.IDLE;
    existing.activeTurnId = null;
    existing.endedAt = new Date().toISOString();
  }

  existing.updatedAt = new Date().toISOString();
  await saveSession(existing);
  return existing;
}

export async function getVoiceSession(userId, sessionId) {
  const existing = await loadSession(sessionId);
  if (!existing || existing.userId !== String(userId)) {
    throw new AppError('Voice session not found', 404, 'VOICE_SESSION_NOT_FOUND');
  }
  return existing;
}
