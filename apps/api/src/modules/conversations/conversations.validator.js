import mongoose from 'mongoose';
import { z } from 'zod';

const objectIdString = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid identifier');

export const conversationIdParamSchema = z.object({
  id: objectIdString,
});

export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(160).optional().default('New ZORVEXA Chat'),
  mode: z.enum(['text', 'voice', 'realtime', 'hybrid']).optional().default('text'),
  preferredLanguage: z.enum(['auto', 'en', 'te', 'hi']).optional().default('auto'),
  preferredVoice: z.enum(['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer']).optional().default('alloy'),
  repositoryId: objectIdString.nullable().optional(),
});

export const listConversationsQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(''),
  mode: z.enum(['text', 'voice', 'realtime', 'hybrid']).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(30),
});

export const updateConversationSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  mode: z.enum(['text', 'voice', 'realtime', 'hybrid']).optional(),
  preferredLanguage: z.enum(['auto', 'en', 'te', 'hi']).optional(),
  preferredVoice: z.enum(['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer']).optional(),
  repositoryId: objectIdString.nullable().optional(),
});
