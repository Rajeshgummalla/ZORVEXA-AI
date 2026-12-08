import mongoose from 'mongoose';
import { z } from 'zod';
import { USER_ROLES } from '@devcrew/shared-types';

export const userIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid user ID'),
});

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: z.enum(Object.values(USER_ROLES)).optional(),
  search: z.string().trim().max(80).optional(),
});

export const updateUserAccessBodySchema = z
  .object({
    role: z.enum(Object.values(USER_ROLES)).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) => data.role !== undefined || data.isActive !== undefined,
    'At least one field (role or isActive) must be provided'
  );
