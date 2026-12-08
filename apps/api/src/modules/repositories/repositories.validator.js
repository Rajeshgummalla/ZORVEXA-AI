import mongoose from 'mongoose';
import { z } from 'zod';

export const repoIdParamSchema = z.object({
  id: z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid repository ID'),
});

export const connectRepoBodySchema = z.object({
  projectId: z
    .string()
    .refine((val) => val === '' || mongoose.Types.ObjectId.isValid(val), 'Invalid project ID')
    .optional(),
  repoInput: z.string().trim().min(3, 'Repository URL or owner/repo is required').max(300),
  accessToken: z.string().trim().max(300).optional().default(''),
  verifyWithGitHub: z.boolean().optional().default(true),
  defaultBranch: z.string().trim().max(100).optional(),
});

export const listReposQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  projectId: z
    .string()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid project ID')
    .optional(),
});

export const commitsQuerySchema = z.object({
  branch: z.string().trim().max(100).optional(),
});
