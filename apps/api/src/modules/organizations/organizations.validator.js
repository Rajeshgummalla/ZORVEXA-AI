import mongoose from 'mongoose';
import { z } from 'zod';
import { USER_ROLES } from '@devcrew/shared-types';

export const orgIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid organization ID'),
});

export const createOrgBodySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400).optional().default(''),
});

export const addMemberBodySchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  role: z.enum(Object.values(USER_ROLES)).default(USER_ROLES.DEVELOPER),
});
