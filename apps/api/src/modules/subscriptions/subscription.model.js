import mongoose from 'mongoose';
import { PAYMENT_PROVIDERS, SUBSCRIPTION_STATUS } from '@devcrew/shared-types';

const LIVE_SUBSCRIPTION_STATUSES = [
  SUBSCRIPTION_STATUS.AUTHENTICATED,
  SUBSCRIPTION_STATUS.ACTIVE,
  SUBSCRIPTION_STATUS.PENDING,
  SUBSCRIPTION_STATUS.HALTED,
  SUBSCRIPTION_STATUS.PAST_DUE,
];

const trialSchema = new mongoose.Schema(
  {
    isTrial: { type: Boolean, default: false },
    trialStart: { type: Date, default: null },
    trialEnd: { type: Date, default: null },
  },
  { _id: false }
);

const subscriptionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
      index: true,
    },
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubscriptionPlan',
      required: true,
    },
    pendingPlanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SubscriptionPlan',
      default: null,
    },
    provider: {
      type: String,
      enum: Object.values(PAYMENT_PROVIDERS),
      default: PAYMENT_PROVIDERS.INTERNAL,
    },
    providerSubscriptionId: {
      type: String,
      trim: true,
      default: '',
    },
    providerCustomerId: {
      type: String,
      trim: true,
      default: '',
    },
    // Optional AES-256-GCM encrypted provider credentials for enterprise/custom billing
    encryptedProviderCredentials: {
      type: String,
      default: '',
      select: false,
    },
    status: {
      type: String,
      enum: Object.values(SUBSCRIPTION_STATUS),
      default: SUBSCRIPTION_STATUS.ACTIVE,
      index: true,
    },
    currentPeriodStart: {
      type: Date,
      required: true,
      default: Date.now,
    },
    currentPeriodEnd: {
      type: Date,
      default: null,
    },
    cancelAtPeriodEnd: {
      type: Boolean,
      default: false,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    trial: {
      type: trialSchema,
      default: () => ({}),
    },
    lastEventAt: {
      type: Date,
      default: null,
    },
    lastReconciledAt: {
      type: Date,
      default: null,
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
        delete ret.encryptedProviderCredentials;
        return ret;
      },
    },
  }
);

subscriptionSchema.index({ userId: 1, status: 1, createdAt: -1 });
subscriptionSchema.index({ status: 1, currentPeriodEnd: 1 });
subscriptionSchema.index(
  { userId: 1 },
  {
    unique: true,
    name: 'uniq_live_subscription_per_user',
    partialFilterExpression: {
      status: { $in: LIVE_SUBSCRIPTION_STATUSES },
    },
  }
);
subscriptionSchema.index(
  { providerSubscriptionId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerSubscriptionId: { $type: 'string', $gt: '' } },
  }
);

export const Subscription =
  mongoose.models.Subscription || mongoose.model('Subscription', subscriptionSchema);
export { LIVE_SUBSCRIPTION_STATUSES };
