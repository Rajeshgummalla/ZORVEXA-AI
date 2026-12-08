import { z } from 'zod';

const passwordRule = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must not exceed 128 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

export const registerBodySchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Valid email address is required').max(254).toLowerCase(),
  password: passwordRule,
  jobTitle: z.string().trim().max(80).optional().default(''),
});

export const loginBodySchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(254).toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});

export const refreshBodySchema = z.object({
  refreshToken: z.string().min(1).optional(),
});

export const forgotPasswordBodySchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(254).toLowerCase(),
});

export const resetPasswordBodySchema = z.object({
  token: z.string().trim().min(16, 'Reset token is invalid'),
  newPassword: passwordRule,
});

export const updateProfileBodySchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  jobTitle: z.string().trim().max(80).optional(),
  avatarUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => val === '' || /^https?:\/\/.+$/i.test(val),
      'Avatar URL must start with http:// or https://'
    )
    .optional(),
});
