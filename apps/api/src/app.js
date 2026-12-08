import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import mongoSanitize from 'express-mongo-sanitize';
import { API_BASE_PATH } from '@devcrew/shared-types';
import { env } from './config/env.js';
import { requestLogger } from './middleware/requestLogger.js';
import { notFoundHandler } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import healthRoutes from './modules/health/health.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import usersRoutes from './modules/users/users.routes.js';
import organizationsRoutes from './modules/organizations/organizations.routes.js';
import projectsRoutes from './modules/projects/projects.routes.js';
import repositoriesRoutes from './modules/repositories/repositories.routes.js';
import githubRoutes from './modules/github/github.routes.js';
import reviewsRoutes from './modules/reviews/reviews.routes.js';
import agentsRoutes from './modules/agents/agents.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import webhookRoutes from './modules/webhooks/github.webhook.routes.js';
import razorpayWebhookRoutes from './modules/webhooks/razorpay.webhook.routes.js';
import builderRoutes from './modules/builder/builder.routes.js';
import conversationsRoutes from './modules/conversations/conversations.routes.js';
import assistantRoutes from './modules/assistant/assistant.routes.js';
import subscriptionsRoutes from './modules/subscriptions/subscriptions.routes.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(mongoSanitize());

  if (!env.isTest) {
    app.use(requestLogger);
    app.use(
      '/api',
      rateLimit({
        windowMs: env.RATE_LIMIT_WINDOW_MS,
        max: env.RATE_LIMIT_MAX_REQUESTS,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  app.get('/health', (req, res) => {
    res.status(200).json({
      success: true,
      service: 'devcrew-api',
      status: 'healthy',
      timestamp: new Date().toISOString(),
    });
  });

  app.use(`${API_BASE_PATH}/health`, healthRoutes);
  app.use(`${API_BASE_PATH}/auth`, authRoutes);
  app.use(`${API_BASE_PATH}/users`, usersRoutes);
  app.use(`${API_BASE_PATH}/organizations`, organizationsRoutes);
  app.use(`${API_BASE_PATH}/projects`, projectsRoutes);
  app.use(`${API_BASE_PATH}/repositories`, repositoriesRoutes);
  app.use(`${API_BASE_PATH}/github`, githubRoutes);
  app.use(`${API_BASE_PATH}/reviews`, reviewsRoutes);
  app.use(`${API_BASE_PATH}/agents`, agentsRoutes);
  app.use(`${API_BASE_PATH}/dashboard`, dashboardRoutes);
  app.use(`${API_BASE_PATH}/webhooks`, webhookRoutes);
  app.use(`${API_BASE_PATH}/webhooks`, razorpayWebhookRoutes);
  app.use(`${API_BASE_PATH}/builder`, builderRoutes);
  app.use(`${API_BASE_PATH}/conversations`, conversationsRoutes);
  app.use(`${API_BASE_PATH}/assistant`, assistantRoutes);
  app.use(`${API_BASE_PATH}/subscriptions`, subscriptionsRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
