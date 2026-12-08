import mongoose from 'mongoose';

const agentMessageSchema = new mongoose.Schema(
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
    fromAgent: { type: String, required: true },
    toAgent: { type: String, required: true },
    messageType: { type: String, default: 'dispatch' },
    content: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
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

agentMessageSchema.index({ reviewId: 1, timestamp: 1 });

export const AgentMessage =
  mongoose.models.AgentMessage || mongoose.model('AgentMessage', agentMessageSchema);
