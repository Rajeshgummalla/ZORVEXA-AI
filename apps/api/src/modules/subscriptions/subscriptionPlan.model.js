import mongoose from 'mongoose';
import { BILLING_INTERVALS, PLAN_TIERS } from '@devcrew/shared-types';

const planFeaturesSchema = new mongoose.Schema(
  {
    basicAssistant: { type: Boolean, default: true },
    allSixAgents: { type: Boolean, default: false },
    advancedCodeReview: { type: Boolean, default: false },
    securityAnalysis: { type: Boolean, default: false },
    performanceAnalysis: { type: Boolean, default: false },
    voiceAi: { type: Boolean, default: false },
    priorityProcessing: { type: Boolean, default: false },
    extendedHistory: { type: Boolean, default: false },
    teamSupport: { type: Boolean, default: false },
    sharedProjects: { type: Boolean, default: false },
    advancedWorkflows: { type: Boolean, default: false },
    orgAdmin: { type: Boolean, default: false },
    customBilling: { type: Boolean, default: false },
    prioritySupport: { type: Boolean, default: false },
  },
  { _id: false }
);

const usageLimitsSchema = new mongoose.Schema(
  {
    aiMessagesPerMonth: { type: Number, default: 30, min: -1 },
    codeGenerationsPerMonth: { type: Number, default: 5, min: -1 },
    maxProjects: { type: Number, default: 1, min: -1 },
    agentAuditsPerMonth: { type: Number, default: 0, min: -1 },
    voiceAiPerMonth: { type: Number, default: 0, min: -1 },
    conversationHistoryLimit: { type: Number, default: 12, min: -1 },
  },
  { _id: false }
);

const subscriptionPlanSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 80,
    },
    tier: {
      type: String,
      enum: Object.values(PLAN_TIERS),
      required: true,
      index: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    // Stored in smallest currency unit (e.g. paise for INR, cents for USD)
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
      default: 'INR',
    },
    billingInterval: {
      type: String,
      enum: Object.values(BILLING_INTERVALS),
      required: true,
    },
    features: {
      type: planFeaturesSchema,
      default: () => ({}),
    },
    featureHighlights: {
      type: [String],
      default: [],
    },
    usageLimits: {
      type: usageLimitsSchema,
      default: () => ({}),
    },
    razorpayPlanId: {
      type: String,
      trim: true,
      default: '',
    },
    stripePriceId: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    highlighted: {
      type: Boolean,
      default: false,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

subscriptionPlanSchema.index({ tier: 1, billingInterval: 1 }, { unique: true });
subscriptionPlanSchema.index({ isActive: 1, sortOrder: 1 });
subscriptionPlanSchema.index(
  { razorpayPlanId: 1 },
  {
    unique: true,
    partialFilterExpression: { razorpayPlanId: { $type: 'string', $gt: '' } },
  }
);

export const SubscriptionPlan =
  mongoose.models.SubscriptionPlan || mongoose.model('SubscriptionPlan', subscriptionPlanSchema);
