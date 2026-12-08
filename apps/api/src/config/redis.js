import Redis from 'ioredis';
import { SERVICE_STATUS } from '@devcrew/shared-types';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let redisClient = null;

export function getRedisClient() {
  if (!redisClient || redisClient.status !== 'ready') {
    return null;
  }
  return redisClient;
}

export function buildRedisConnectionOptions(redisUrl, overrides = {}) {
  const useTls = typeof redisUrl === 'string' && redisUrl.trim().toLowerCase().startsWith('rediss://');
  return {
    connectTimeout: 10000,
    keepAlive: 30000,
    retryStrategy: (times) => {
      // Never return null; recover indefinitely with capped exponential backoff on Redis outages
      return Math.min(Math.max(times, 1) * 500, 15000);
    },
    ...(useTls ? { tls: {}, family: 4 } : {}),
    ...overrides,
  };
}

/**
 * Initialize a lazy Redis client using REDIS_URL.
 */
export async function connectRedis() {
  if (!env.REDIS_URL) {
    logger.warn('REDIS_URL is not configured; skipping Redis connection');
    return false;
  }

  if (redisClient) {
    return redisClient.status === 'ready';
  }

  redisClient = new Redis(
    env.REDIS_URL,
    buildRedisConnectionOptions(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
    })
  );

  redisClient.on('connect', () => {
    logger.info('Redis socket connecting');
  });

  redisClient.on('ready', () => {
    logger.info('Redis client ready');
  });

  redisClient.on('reconnecting', (delayMs) => {
    logger.warn({ delayMs }, 'Redis client reconnecting');
  });

  redisClient.on('end', () => {
    logger.warn('Redis client connection closed');
  });

  redisClient.on('error', (error) => {
    logger.warn({ err: error.message }, 'Redis client error');
  });

  try {
    await redisClient.connect();
    await redisClient.ping();
    logger.info('Connected to Redis');
    return true;
  } catch (error) {
    logger.error({ err: error.message }, 'Failed to connect to Redis');
    return false;
  }
}

export async function disconnectRedis() {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    } finally {
      redisClient = null;
      logger.info('Disconnected from Redis');
    }
  }
}

export async function getRedisHealth() {
  if (!env.REDIS_URL) {
    return {
      status: SERVICE_STATUS.NOT_CONFIGURED,
      state: 'not_configured',
    };
  }

  if (!redisClient) {
    return {
      status: SERVICE_STATUS.UNAVAILABLE,
      state: 'not_initialized',
    };
  }

  const startedAt = Date.now();
  try {
    const response = await redisClient.ping();
    return {
      status: response === 'PONG' ? SERVICE_STATUS.HEALTHY : SERVICE_STATUS.DEGRADED,
      state: redisClient.status,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      status: SERVICE_STATUS.UNAVAILABLE,
      state: redisClient.status,
      error: error.message,
    };
  }
}
