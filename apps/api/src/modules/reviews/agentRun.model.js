import mongoose from 'mongoose';
import { AGENT_RUN_STATUS } from '@devcrew/shared-types';

const agentRunSchema = new mongoose.Schema(
  {
    reviewId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Review',
      required: true,
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    agentName: { type: String, required: true },
    status: {
      type: String,
      enum: Object.values(AGENT_RUN_STATUS),
      default: AGENT_RUN_STATUS.PENDING,
    },
    currentTask: { type: String, default: '' },
    durationMs: { type: Number, default: 0 },
    tokenUsage: {
      promptTokens: { type: Number, default: 0 },
      completionTokens: { type: Number, default: 0 },
      totalTokens: { type: Number, default: 0 },
    },
    findingsCount: { type: Number, default: 0 },
    error: { type: String, default: null },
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

agentRunSchema.index({ reviewId: 1, agentName: 1 });

export const AgentRun = mongoose.models.AgentRun || mongoose.model('AgentRun', agentRunSchema);
