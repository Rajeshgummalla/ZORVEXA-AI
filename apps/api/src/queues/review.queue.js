import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { env } from '../config/env.js';
import { buildRedisConnectionOptions } from '../config/redis.js';
import { logger } from '../utils/logger.js';

export const REVIEW_QUEUE_NAME = 'devcrew-reviews';
export const REVIEW_DLQ_NAME = 'devcrew-reviews-dlq';
export const REVIEW_JOB_MAX_ATTEMPTS = 3;

let queueConnection = null;
let reviewQueue = null;
let reviewDlq = null;

function getBullConnection() {
  if (!env.REDIS_URL) {
    return null;
  }
  if (!queueConnection) {
    queueConnection = new Redis(
      env.REDIS_URL,
      buildRedisConnectionOptions(env.REDIS_URL, {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      })
    );
    queueConnection.on('error', (error) => {
      logger.warn({ err: error.message }, 'BullMQ queue Redis connection error');
    });
    queueConnection.on('reconnecting', (delayMs) => {
      logger.warn({ delayMs }, 'BullMQ queue Redis reconnecting');
    });
  }
  return queueConnection;
}

export function getReviewQueue() {
  const connection = getBullConnection();
  if (!connection) {
    return null;
  }
  if (!reviewQueue) {
    reviewQueue = new Queue(REVIEW_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: REVIEW_JOB_MAX_ATTEMPTS,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
    reviewQueue.on('error', (error) => {
      logger.warn({ err: error.message }, 'BullMQ reviewQueue error');
    });
  }
  return reviewQueue;
}

export function getReviewDeadLetterQueue() {
  const connection = getBullConnection();
  if (!connection) {
    return null;
  }
  if (!reviewDlq) {
    reviewDlq = new Queue(REVIEW_DLQ_NAME, {
      connection,
      defaultJobOptions: {
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    });
    reviewDlq.on('error', (error) => {
      logger.warn({ err: error.message }, 'BullMQ review DLQ error');
    });
  }
  return reviewDlq;
}

export async function enqueueDeadLetterReview(payload) {
  const dlq = getReviewDeadLetterQueue();
  if (!dlq) {
    return false;
  }
  try {
    await dlq.add(
      'dead-letter-review',
      {
        ...payload,
        deadLetteredAt: new Date().toISOString(),
      },
      {
        jobId: `dlq-${String(payload.reviewId)}-${Date.now()}`,
      }
    );
    return true;
  } catch (error) {
    logger.warn({ reviewId: payload.reviewId, err: error.message }, 'Failed to write review to DLQ');
    return false;
  }
}

export async function enqueueReviewJob(reviewId, { priority = 5 } = {}) {
  const queue = getReviewQueue();
  if (!queue) {
    return false;
  }
  const jobId = `review-${String(reviewId)}`;
  await queue.add(
    'execute-review',
    { reviewId: String(reviewId) },
    {
      jobId,
      priority,
      attempts: REVIEW_JOB_MAX_ATTEMPTS,
      backoff: { type: 'exponential', delay: 2000 },
    }
  );
  logger.info({ reviewId: String(reviewId), jobId, priority }, 'Enqueued review job to BullMQ');
  return true;
}

export async function closeReviewQueue() {
  if (reviewDlq) {
    await reviewDlq.close();
    reviewDlq = null;
  }
  if (reviewQueue) {
    await reviewQueue.close();
    reviewQueue = null;
  }
  if (queueConnection) {
    await queueConnection.quit().catch(() => queueConnection.disconnect());
    queueConnection = null;
  }
}
