import { Router } from 'express';
import { env } from '../../config/env.js';
import { verifyGitHubWebhookSignature } from '../../utils/crypto.js';
import { successResponse, errorResponse } from '../../utils/apiResponse.js';
import { logger } from '../../utils/logger.js';

const router = Router();

router.post('/github', (req, res) => {
  if (!env.GITHUB_WEBHOOK_SECRET) {
    return errorResponse(res, {
      statusCode: 503,
      code: 'WEBHOOK_NOT_CONFIGURED',
      message: 'GitHub webhook verification secret is not configured',
    });
  }

  const signature = req.get('x-hub-signature-256');
  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const valid = verifyGitHubWebhookSignature(rawBody, signature, env.GITHUB_WEBHOOK_SECRET);

  if (!valid) {
    return errorResponse(res, {
      statusCode: 401,
      code: 'INVALID_WEBHOOK_SIGNATURE',
      message: 'GitHub webhook signature verification failed',
    });
  }

  const eventType = req.get('x-github-event') || 'unknown';
  const deliveryId = req.get('x-github-delivery') || '';
  logger.info({ eventType, deliveryId }, 'Verified GitHub webhook received');

  return successResponse(res, {
    statusCode: 202,
    message: 'Webhook verified',
    data: { received: true, eventType, deliveryId },
  });
});

export default router;
