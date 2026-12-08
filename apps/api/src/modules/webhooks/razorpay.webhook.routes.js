import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../../config/env.js';
import { successResponse, errorResponse } from '../../utils/apiResponse.js';
import { subscriptionsService } from '../subscriptions/subscriptions.service.js';

const router = Router();

const webhookLimiter = env.isTest
  ? (_req, _res, next) => next()
  : rateLimit({
      windowMs: 60 * 1000,
      max: 120,
      standardHeaders: true,
      legacyHeaders: false,
    });

router.post('/razorpay', webhookLimiter, async (req, res, next) => {
  try {
    const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return errorResponse(res, {
        statusCode: 503,
        code: 'WEBHOOK_NOT_CONFIGURED',
        message: 'Razorpay webhook verification secret is not configured',
      });
    }

    const signature = req.get('x-razorpay-signature') || '';
    const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');

    const result = await subscriptionsService.processRazorpayWebhook(
      {
        rawBody,
        signature,
        headers: req.headers,
        payload: req.body,
      },
      {
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
      }
    );

    return successResponse(res, {
      statusCode: 200,
      message: result.duplicate ? 'Duplicate webhook already processed' : 'Webhook processed',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
