import mongoose from 'mongoose';
import { z } from 'zod';
import { VOICE_STATES } from '@devcrew/shared-types';

const objectIdString = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid identifier');

export const assistantChatSchema = z.object({
  conversationId: objectIdString.optional(),
  message: z.string().trim().min(1, 'Message cannot be empty').max(8000),
  inputType: z.enum(['text', 'voice', 'attachment']).optional().default('text'),
  attachmentIds: z.array(objectIdString).max(5).optional().default([]),
  repositoryId: objectIdString.nullable().optional(),
  branch: z.string().trim().max(120).optional(),
  confirmAction: z.boolean().optional().default(false),
  voiceMode: z.boolean().optional().default(false),
  triggerFormalReview: z.boolean().optional().default(false),
  language: z.enum(['auto', 'en', 'te', 'hi']).optional().default('auto'),
});

export const speechRequestSchema = z.object({
  text: z.string().trim().min(1, 'Text is required for speech generation').max(4000),
  voice: z.enum(['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer']).optional().default('alloy'),
  speed: z.coerce.number().min(0.5).max(2.0).optional().default(1.0),
  language: z.enum(['auto', 'en', 'te', 'hi']).optional().default('auto'),
});

export const realtimeSessionSchema = z.object({
  conversationId: objectIdString.nullable().optional(),
  repositoryId: objectIdString.nullable().optional(),
  voice: z.enum(['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer']).optional().default('alloy'),
  language: z.enum(['auto', 'en', 'te', 'hi']).optional().default('auto'),
});

export const toolCallSchema = z.object({
  toolName: z.enum([
    'analyze_repository',
    'review_code',
    'find_security_issues',
    'debug_code',
    'optimize_code',
    'generate_documentation',
    'get_project_status',
  ]),
  arguments: z.record(z.any()).optional().default({}),
  conversationId: objectIdString.nullable().optional(),
  repositoryId: objectIdString.nullable().optional(),
  attachmentIds: z.array(objectIdString).max(5).optional().default([]),
  language: z.enum(['auto', 'en', 'te', 'hi']).optional().default('auto'),
});

export const voiceSessionSchema = z.object({
  action: z.enum(['start', 'update', 'interrupt', 'start_turn', 'complete_turn', 'end']),
  sessionId: z.string().trim().min(4).max(120).optional(),
  conversationId: objectIdString.nullable().optional(),
  language: z.string().trim().max(24).optional().default('en'),
  voice: z.enum(['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer']).optional().default('alloy'),
  state: z.enum(Object.values(VOICE_STATES)).optional(),
  muted: z.boolean().optional(),
  turnId: z.string().trim().max(120).optional(),
});

export const messageIdParamSchema = z.object({
  messageId: objectIdString,
});

export const editMessageSchema = z.object({
  content: z.string().trim().min(1, 'Updated message cannot be empty').max(8000),
});

export const regenerateParamSchema = z.object({
  id: objectIdString,
});
