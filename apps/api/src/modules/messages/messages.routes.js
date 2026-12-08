import { Router } from 'express';
import { PERMISSIONS } from '@devcrew/shared-types';
import { requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import { conversationIdParamSchema } from '../conversations/conversations.validator.js';
import { listMessagesQuerySchema, postMessageSchema } from './messages.validator.js';
import { getConversationMessages } from './messages.service.js';
import { runAssistantTurn } from '../assistant/assistant.service.js';
import { successResponse } from '../../utils/apiResponse.js';

const router = Router({ mergeParams: true });

router.get(
  '/',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ params: conversationIdParamSchema, query: listMessagesQuerySchema }),
  async (req, res, next) => {
    try {
      const messages = await getConversationMessages(req.user.id, req.params.id, req.query);
      return successResponse(res, {
        statusCode: 200,
        message: 'Conversation messages retrieved',
        data: { messages },
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ params: conversationIdParamSchema, body: postMessageSchema }),
  async (req, res, next) => {
    try {
      const controller = new AbortController();
      req.on('close', () => controller.abort());
      const result = await runAssistantTurn(
        req.user,
        {
          conversationId: req.params.id,
          message: req.body.content,
          inputType: req.body.inputType,
          attachmentIds: req.body.attachmentIds,
          repositoryId: req.body.repositoryId,
          confirmAction: req.body.confirmAction,
          voiceMode: req.body.voiceMode,
        },
        { signal: controller.signal }
      );
      return successResponse(res, {
        statusCode: 201,
        message: 'Message processed by ZORVEXA AI',
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
