import { Router } from 'express';
import { PERMISSIONS, PLAN_TIERS } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import { assertFeatureAccess } from '../subscriptions/usage.service.js';
import {
  assistantChatSchema,
  editMessageSchema,
  messageIdParamSchema,
  realtimeSessionSchema,
  regenerateParamSchema,
  speechRequestSchema,
  toolCallSchema,
  voiceSessionSchema,
} from './assistant.validator.js';
import {
  editMessageAndRegenerate,
  executeBackendToolCall,
  initiateRealtimeVoiceSession,
  regenerateConversationLastResponse,
  runAssistantTurn,
  streamAssistantTurn,
} from './assistant.service.js';
import {
  audioUploadMiddleware,
  generateSpeechFromText,
  transcribeUploadedAudio,
} from '../speech/speech.service.js';
import {
  attachmentUploadMiddleware,
  parseAndStoreAttachment,
} from '../attachments/attachments.service.js';
import {
  startVoiceSession,
  updateVoiceSession,
} from '../voice/voice.service.js';
import { successResponse } from '../../utils/apiResponse.js';
import { AppError } from '../../utils/appError.js';

const router = Router();

router.use(authenticate);

router.post(
  '/chat',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ body: assistantChatSchema }),
  async (req, res, next) => {
    try {
      const controller = new AbortController();
      req.on('close', () => controller.abort());
      const result = await runAssistantTurn(req.user, req.body, {
        signal: controller.signal,
        idempotencyKey: req.get('x-idempotency-key') || null,
      });
      return successResponse(res, {
        statusCode: 200,
        message: 'Assistant response generated',
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/stream',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ body: assistantChatSchema }),
  async (req, res) => {
    await streamAssistantTurn(req.user, req.body, req, res);
  }
);

router.post(
  '/transcribe',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  (req, res, next) => {
    audioUploadMiddleware(req, res, (err) => {
      if (err) {
        return next(new AppError(err.message || 'Audio upload failed', 400, 'AUDIO_UPLOAD_ERROR'));
      }
      return next();
    });
  },
  async (req, res, next) => {
    try {
      const result = await transcribeUploadedAudio(req.user.id, req.file, {
        language: req.body?.language || '',
        idempotencyKey: req.get('x-idempotency-key') || null,
      });
      return successResponse(res, {
        statusCode: 200,
        message: 'Audio transcribed successfully',
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/speech',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ body: speechRequestSchema }),
  async (req, res, next) => {
    try {
      const result = await generateSpeechFromText(req.user.id, {
        ...req.body,
        idempotencyKey: req.get('x-idempotency-key') || null,
      });
      res.setHeader('X-TTS-Mode', result.ttsMode);

      if (result.contentType.includes('audio/mpeg')) {
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(result.buffer);
      }

      const jsonPayload = JSON.parse(result.buffer.toString('utf8'));
      return successResponse(res, {
        statusCode: 200,
        message: 'Speech synthesis prepared',
        data: jsonPayload,
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/voice-session',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ body: voiceSessionSchema }),
  async (req, res, next) => {
    try {
      const { action, sessionId, conversationId, language, voice, state, muted, turnId } = req.body;
      let session;
      if (action === 'start') {
        await assertFeatureAccess(req.user.id, 'voiceAi', {
          featureLabel: 'Voice AI sessions',
          requiredPlan: PLAN_TIERS.PRO,
        });
        session = await startVoiceSession(req.user.id, { conversationId, language, voice });
      } else {
        if (!sessionId) {
          throw new AppError('sessionId is required for session updates', 400, 'SESSION_ID_REQUIRED');
        }
        session = await updateVoiceSession(req.user.id, sessionId, { action, state, muted, turnId });
      }
      return successResponse(res, {
        statusCode: action === 'start' ? 201 : 200,
        message: 'Voice session updated',
        data: { session },
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/realtime-session',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ body: realtimeSessionSchema }),
  async (req, res, next) => {
    try {
      const session = await initiateRealtimeVoiceSession(req.user, req.body, {
        idempotencyKey: req.get('x-idempotency-key') || null,
      });
      return successResponse(res, {
        statusCode: 201,
        message: 'Realtime voice session initialized',
        data: { realtime: session },
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/tool-call',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ body: toolCallSchema }),
  async (req, res, next) => {
    try {
      const result = await executeBackendToolCall(req.user, req.body, {
        idempotencyKey: req.get('x-idempotency-key') || null,
      });
      return successResponse(res, {
        statusCode: 200,
        message: `Tool ${req.body.toolName} executed`,
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/attachments',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  (req, res, next) => {
    attachmentUploadMiddleware(req, res, (err) => {
      if (err) {
        return next(new AppError(err.message || 'File upload failed', 400, 'ATTACHMENT_UPLOAD_ERROR'));
      }
      return next();
    });
  },
  async (req, res, next) => {
    try {
      const uploaded = Array.isArray(req.files) ? req.files : [];
      if (uploaded.length === 0) {
        throw new AppError('Attach at least one supported file (.js, .ts, .py, .json, .md, .pdf, .zip)', 400, 'NO_FILES_UPLOADED');
      }
      const conversationId = req.body?.conversationId || null;
      const attachments = [];
      for (const file of uploaded) {
        const stored = await parseAndStoreAttachment(req.user.id, file, conversationId);
        attachments.push(stored);
      }
      return successResponse(res, {
        statusCode: 201,
        message: 'Attachments processed and ready for analysis',
        data: { attachments },
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.patch(
  '/messages/:messageId',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ params: messageIdParamSchema, body: editMessageSchema }),
  async (req, res, next) => {
    try {
      const result = await editMessageAndRegenerate(req.user, req.params.messageId, req.body.content);
      return successResponse(res, {
        statusCode: 200,
        message: 'Message edited and response regenerated',
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/conversations/:id/regenerate',
  requirePermission(PERMISSIONS.ASSISTANT_USE),
  validateRequest({ params: regenerateParamSchema }),
  async (req, res, next) => {
    try {
      const result = await regenerateConversationLastResponse(req.user, req.params.id);
      return successResponse(res, {
        statusCode: 200,
        message: 'Response regenerated',
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
