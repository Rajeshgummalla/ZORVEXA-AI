import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { PERMISSIONS, USER_ROLES } from '@devcrew/shared-types';
import { env } from '../../config/env.js';
import {
  authenticate,
  authorize,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  approveUpiRequest,
  cancel,
  changePlan,
  checkout,
  getCurrent,
  listPlans,
  listUpiRequests,
  paymentHistory,
  reconcile,
  rejectUpiRequest,
  submitUpiQr,
  syncRazorpayPlansController,
  usage,
  verifyPayment,
} from './subscriptions.controller.js';
import {
  cancelSubscriptionBodySchema,
  changePlanBodySchema,
  checkoutBodySchema,
  listPlansQuerySchema,
  paymentHistoryQuerySchema,
  paymentIdParamSchema,
  rejectUpiBodySchema,
  upiQrSubmitBodySchema,
  verifyPaymentBodySchema,
} from './subscriptions.validator.js';

const router = Router();

const billingMutationLimiter = env.isTest
  ? (_req, _res, next) => next()
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many billing requests. Please try again shortly.',
        },
      },
    });

// Public endpoint so landing/pricing pages render plans directly from DB
router.get('/plans', validateRequest({ query: listPlansQuerySchema }), listPlans);

router.use(authenticate);

router.get('/current', requirePermission(PERMISSIONS.BILLING_READ), getCurrent);
router.get('/usage', requirePermission(PERMISSIONS.BILLING_READ), usage);
router.get(
  '/payment-history',
  requirePermission(PERMISSIONS.BILLING_READ),
  validateRequest({ query: paymentHistoryQuerySchema }),
  paymentHistory
);

router.post(
  '/checkout',
  billingMutationLimiter,
  requirePermission(PERMISSIONS.BILLING_MANAGE),
  validateRequest({ body: checkoutBodySchema }),
  checkout
);
router.post(
  '/verify-payment',
  billingMutationLimiter,
  requirePermission(PERMISSIONS.BILLING_MANAGE),
  validateRequest({ body: verifyPaymentBodySchema }),
  verifyPayment
);
router.post(
  '/cancel',
  billingMutationLimiter,
  requirePermission(PERMISSIONS.BILLING_MANAGE),
  validateRequest({ body: cancelSubscriptionBodySchema }),
  cancel
);
router.post(
  '/change-plan',
  billingMutationLimiter,
  requirePermission(PERMISSIONS.BILLING_MANAGE),
  validateRequest({ body: changePlanBodySchema }),
  changePlan
);
router.post(
  '/reconcile',
  billingMutationLimiter,
  requirePermission(PERMISSIONS.BILLING_READ),
  reconcile
);
router.post(
  '/upi-qr/submit',
  billingMutationLimiter,
  requirePermission(PERMISSIONS.BILLING_MANAGE),
  validateRequest({ body: upiQrSubmitBodySchema }),
  submitUpiQr
);

router.get('/admin/upi-requests', authorize(USER_ROLES.ADMIN), listUpiRequests);
router.post(
  '/admin/upi-requests/:paymentId/approve',
  authorize(USER_ROLES.ADMIN),
  validateRequest({ params: paymentIdParamSchema }),
  approveUpiRequest
);
router.post(
  '/admin/upi-requests/:paymentId/reject',
  authorize(USER_ROLES.ADMIN),
  validateRequest({ params: paymentIdParamSchema, body: rejectUpiBodySchema }),
  rejectUpiRequest
);
router.post(
  '/admin/razorpay/sync-plans',
  authorize(USER_ROLES.ADMIN),
  syncRazorpayPlansController
);

export default router;
