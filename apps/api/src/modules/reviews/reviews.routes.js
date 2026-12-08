import { Router } from 'express';
import { PERMISSIONS } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  agents,
  cancel,
  create,
  findings,
  getById,
  list,
  messages,
  report,
  updateFinding,
} from './reviews.controller.js';
import {
  createReviewBodySchema,
  findingIdParamSchema,
  findingsQuerySchema,
  listReviewsQuerySchema,
  reportQuerySchema,
  reviewIdParamSchema,
  updateFindingStatusBodySchema,
} from './reviews.validator.js';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  requirePermission(PERMISSIONS.REVIEWS_READ),
  validateRequest({ query: listReviewsQuerySchema }),
  list
);
router.post(
  '/',
  requirePermission(PERMISSIONS.REVIEWS_EXECUTE),
  validateRequest({ body: createReviewBodySchema }),
  create
);
router.get(
  '/:id',
  requirePermission(PERMISSIONS.REVIEWS_READ),
  validateRequest({ params: reviewIdParamSchema }),
  getById
);
router.post(
  '/:id/cancel',
  requirePermission(PERMISSIONS.REVIEWS_EXECUTE),
  validateRequest({ params: reviewIdParamSchema }),
  cancel
);
router.get(
  '/:id/findings',
  requirePermission(PERMISSIONS.REVIEWS_READ),
  validateRequest({ params: reviewIdParamSchema, query: findingsQuerySchema }),
  findings
);
router.patch(
  '/:id/findings/:findingId',
  requirePermission(PERMISSIONS.REVIEWS_EXECUTE),
  validateRequest({ params: findingIdParamSchema, body: updateFindingStatusBodySchema }),
  updateFinding
);
router.get(
  '/:id/agents',
  requirePermission(PERMISSIONS.REVIEWS_READ),
  validateRequest({ params: reviewIdParamSchema }),
  agents
);
router.get(
  '/:id/messages',
  requirePermission(PERMISSIONS.REVIEWS_READ),
  validateRequest({ params: reviewIdParamSchema }),
  messages
);
router.get(
  '/:id/report',
  requirePermission(PERMISSIONS.REPORTS_READ),
  validateRequest({ params: reviewIdParamSchema, query: reportQuerySchema }),
  report
);

export default router;
