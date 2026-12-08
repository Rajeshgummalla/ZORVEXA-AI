import mongoose from 'mongoose';

const messageAttachmentSchema = new mongoose.Schema(
  {
    attachmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Attachment',
      default: null,
    },
    filename: { type: String, required: true },
    mimeType: { type: String, default: 'text/plain' },
    size: { type: Number, default: 0 },
    fileCount: { type: Number, default: 1 },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ['user', 'assistant', 'system'],
      required: true,
    },
    content: {
      type: String,
      required: true,
      maxlength: 60000,
    },
    attachments: {
      type: [messageAttachmentSchema],
      default: [],
    },
    inputType: {
      type: String,
      enum: ['text', 'voice', 'attachment'],
      default: 'text',
    },
    intent: {
      type: String,
      default: '',
    },
    agentsInvolved: {
      type: [String],
      default: [],
    },
    agentExecutionId: {
      type: String,
      default: null,
    },
    structuredOutput: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    tokenUsage: {
      promptTokens: { type: Number, default: 0 },
      completionTokens: { type: Number, default: 0 },
      totalTokens: { type: Number, default: 0 },
    },
    latencyMs: {
      type: Number,
      default: 0,
    },
    editedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });

messageSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    return ret;
  },
});

export const Message = mongoose.model('Message', messageSchema);
