import http from 'node:http';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { initSocketServer } from './sockets/index.js';
import {
  startReviewReconciliationJob,
  startReviewWorker,
  stopReviewReconciliationJob,
  stopReviewWorker,
} from './workers/review.worker.js';
import { closeReviewQueue } from './queues/review.queue.js';
import { ensureDefaultSubscriptionPlans } from './modules/subscriptions/plans.seed.js';
import {
  startSubscriptionReconciliationJob,
  stopSubscriptionReconciliationJob,
} from './modules/subscriptions/reconciliation.service.js';
import { createApp } from './app.js';

async function bootstrap() {
  const app = createApp();
  const server = http.createServer(app);

  initSocketServer(server);

  const [dbResult] = await Promise.allSettled([connectDatabase(), connectRedis()]);
  if (dbResult.status === 'fulfilled' && dbResult.value) {
    await ensureDefaultSubscriptionPlans().catch((err) => {
      logger.warn({ err: err.message }, 'Failed to seed default subscription plans');
    });
  }
  startReviewWorker();
  startReviewReconciliationJob();
  startSubscriptionReconciliationJob();

  server.listen(env.API_PORT, env.API_HOST, () => {
    logger.info(
      {
        host: env.API_HOST,
        port: env.API_PORT,
        environment: env.NODE_ENV,
      },
      'DevCrew API server listening'
    );
  });

  const shutdown = async (signal) => {
    logger.info({ signal }, 'Shutting down API server');
    server.close(async () => {
      await Promise.allSettled([
        stopReviewWorker(),
        stopReviewReconciliationJob(),
        stopSubscriptionReconciliationJob(),
        closeReviewQueue(),
        disconnectDatabase(),
        disconnectRedis(),
      ]);
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  logger.fatal({ err: error.message }, 'Fatal error during API bootstrap');
  process.exit(1);
});
