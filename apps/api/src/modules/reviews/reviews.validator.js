import mongoose from 'mongoose';
import { z } from 'zod';
import { FINDING_STATUS, REVIEW_TYPES, SEVERITY_LEVELS } from '@devcrew/shared-types';

export const reviewIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid review ID'),
});

export const findingIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid review ID'),
  findingId: z
    .string()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid finding ID'),
});

export const createReviewBodySchema = z.object({
  repositoryId: z
    .string()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid repository ID'),
  reviewType: z.enum(Object.values(REVIEW_TYPES)).default(REVIEW_TYPES.FULL),
  branch: z.string().trim().min(1).max(120).optional(),
  commitSha: z.string().trim().max(64).optional().default(''),
  customInstructions: z.string().trim().max(2000).optional().default(''),
  files: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(400),
        content: z.string().max(150000),
      })
    )
    .max(25)
    .optional()
    .default([]),
});

export const listReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  projectId: z
    .string()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid project ID')
    .optional(),
  repositoryId: z
    .string()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid repository ID')
    .optional(),
  status: z.string().trim().optional(),
});

export const findingsQuerySchema = z.object({
  severity: z.enum(Object.values(SEVERITY_LEVELS)).optional(),
  category: z.enum(['bug', 'security', 'performance', 'code_quality']).optional(),
  agentName: z.string().trim().optional(),
  status: z.enum(Object.values(FINDING_STATUS)).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const updateFindingStatusBodySchema = z.object({
  status: z.enum(Object.values(FINDING_STATUS)),
});

export const reportQuerySchema = z.object({
  format: z.enum(['json', 'pdf']).default('json'),
});
