import mongoose from 'mongoose';
import { z } from 'zod';

export const projectIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid project ID'),
});

export const createProjectBodySchema = z.object({
  organizationId: z
    .string()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid organization ID')
    .optional(),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().default(''),
  defaultBranch: z.string().trim().min(1).max(100).optional().default('main'),
});

export const updateProjectBodySchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().max(500).optional(),
    defaultBranch: z.string().trim().min(1).max(100).optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'At least one update field is required');

export const listProjectsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  organizationId: z
    .string()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid organization ID')
    .optional(),
  status: z.enum(['active', 'archived']).optional(),
  search: z.string().trim().max(80).optional(),
});
