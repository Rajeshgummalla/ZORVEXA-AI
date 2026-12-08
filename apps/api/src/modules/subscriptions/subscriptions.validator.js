import mongoose from 'mongoose';
import { z } from 'zod';
import { BILLING_INTERVALS } from '@devcrew/shared-types';

const objectIdOptional = z
  .string()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid organization ID')
  .nullable()
  .optional();

export const listPlansQuerySchema = z.object({
  billingInterval: z.enum([BILLING_INTERVALS.MONTH, BILLING_INTERVALS.YEAR]).optional(),
});

export const checkoutBodySchema = z.object({
  planSlug: z.string().trim().min(2).max(80),
  organizationId: objectIdOptional,
});

export const verifyPaymentBodySchema = z
  .object({
    razorpayPaymentId: z.string().trim().min(4).max(120),
    razorpaySubscriptionId: z.string().trim().min(4).max(120).optional().default(''),
    razorpayOrderId: z.string().trim().min(4).max(120).optional().default(''),
    razorpaySignature: z.string().trim().min(16).max(256),
  })
  .refine(
    (data) => Boolean(data.razorpaySubscriptionId || data.razorpayOrderId),
    { message: 'Either razorpaySubscriptionId or razorpayOrderId is required' }
  );

export const cancelSubscriptionBodySchema = z.object({
  cancelAtPeriodEnd: z.boolean().optional().default(true),
  reason: z.string().trim().max(300).optional().default(''),
});

export const changePlanBodySchema = z.object({
  targetPlanSlug: z.string().trim().min(2).max(80),
  applyImmediately: z.boolean().nullable().optional().default(null),
});

export const paymentHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const upiQrSubmitBodySchema = z.object({
  planSlug: z.string().trim().min(2).max(80),
  utrNumber: z
    .string()
    .trim()
    .min(8, 'Enter a valid UPI UTR / reference number (at least 8 characters)')
    .max(32, 'UTR reference number is too long')
    .regex(/^[A-Za-z0-9_-]+$/, 'UTR reference must contain only letters and numbers'),
});

export const paymentIdParamSchema = z.object({
  paymentId: z
    .string()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), 'Invalid payment ID'),
});

export const rejectUpiBodySchema = z.object({
  reason: z.string().trim().max(300).optional().default(''),
});
