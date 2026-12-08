import mongoose from 'mongoose';
import { USAGE_FEATURES } from '@devcrew/shared-types';

const usageRecordSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subscription',
      required: true,
      index: true,
    },
    feature: {
      type: String,
      enum: Object.values(USAGE_FEATURES),
      required: true,
    },
    usageCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    billingPeriod: {
      type: String,
      required: true,
      trim: true,
    },
    periodStart: {
      type: Date,
      required: true,
    },
    periodEnd: {
      type: Date,
      required: true,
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

usageRecordSchema.index(
  { userId: 1, subscriptionId: 1, feature: 1, billingPeriod: 1 },
  { unique: true }
);
usageRecordSchema.index({ userId: 1, billingPeriod: 1 });

export const UsageRecord =
  mongoose.models.UsageRecord || mongoose.model('UsageRecord', usageRecordSchema);
