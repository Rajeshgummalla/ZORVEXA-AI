import { Router } from 'express';
import { PERMISSIONS } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  conversationIdParamSchema,
  createConversationSchema,
  listConversationsQuerySchema,
  updateConversationSchema,
} from './conversations.validator.js';
import {
  createConversationController,
  deleteConversationController,
  getConversationController,
  listConversationsController,
  updateConversationController,
} from './conversations.controller.js';
import messagesRoutes from '../messages/messages.routes.js';

const router = Router();

router.use(authenticate);

router.post(
  '/',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ body: createConversationSchema }),
  createConversationController
);

router.get(
  '/',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ query: listConversationsQuerySchema }),
  listConversationsController
);

router.get(
  '/:id',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ params: conversationIdParamSchema }),
  getConversationController
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ params: conversationIdParamSchema, body: updateConversationSchema }),
  updateConversationController
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ params: conversationIdParamSchema }),
  deleteConversationController
);

router.use('/:id/messages', messagesRoutes);

export default router;
