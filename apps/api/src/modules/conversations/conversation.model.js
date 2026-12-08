import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema(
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
    },
    repositoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Repository',
      default: null,
    },
    title: {
      type: String,
      trim: true,
      maxlength: 160,
      default: 'New ZORVEXA Chat',
    },
    mode: {
      type: String,
      enum: ['text', 'voice', 'realtime', 'hybrid'],
      default: 'text',
    },
    preferredLanguage: {
      type: String,
      enum: ['auto', 'en', 'te', 'hi'],
      default: 'auto',
    },
    preferredVoice: {
      type: String,
      enum: ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'],
      default: 'alloy',
    },
    summary: {
      type: String,
      default: '',
      maxlength: 4000,
    },
    summarizedUpToCount: {
      type: Number,
      default: 0,
    },
    lastIntent: {
      type: String,
      default: 'general_explanation',
    },
    messageCount: {
      type: Number,
      default: 0,
    },
    tokenUsage: {
      promptTokens: { type: Number, default: 0 },
      completionTokens: { type: Number, default: 0 },
      totalTokens: { type: Number, default: 0 },
    },
  },
  {
    timestamps: true,
  }
);

conversationSchema.index({ userId: 1, updatedAt: -1 });
conversationSchema.index({ userId: 1, title: 'text' });

conversationSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    return ret;
  },
});

export const Conversation = mongoose.model('Conversation', conversationSchema);
