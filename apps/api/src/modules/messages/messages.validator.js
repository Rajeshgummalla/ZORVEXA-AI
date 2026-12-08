import mongoose from 'mongoose';
import { z } from 'zod';

const objectIdString = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid identifier');

export const listMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  before: z.string().datetime().optional(),
});

export const postMessageSchema = z.object({
  content: z.string().trim().min(1, 'Message content cannot be empty').max(8000),
  inputType: z.enum(['text', 'voice', 'attachment']).optional().default('text'),
  attachmentIds: z.array(objectIdString).max(5).optional().default([]),
  repositoryId: objectIdString.nullable().optional(),
  confirmAction: z.boolean().optional().default(false),
  voiceMode: z.boolean().optional().default(false),
});
