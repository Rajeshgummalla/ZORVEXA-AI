import mongoose from 'mongoose';

const extractedFileSchema = new mongoose.Schema(
  {
    path: { type: String, required: true },
    language: { type: String, default: 'text' },
    content: { type: String, default: '' },
    lineCount: { type: Number, default: 0 },
    truncated: { type: Boolean, default: false },
  },
  { _id: false }
);

const attachmentSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      default: null,
      index: true,
    },
    filename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    extension: {
      type: String,
      required: true,
      trim: true,
    },
    mimeType: {
      type: String,
      default: 'text/plain',
    },
    size: {
      type: Number,
      required: true,
    },
    sha256: {
      type: String,
      required: true,
    },
    extractedFiles: {
      type: [extractedFileSchema],
      default: [],
    },
    charCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

attachmentSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    return ret;
  },
});

export const Attachment = mongoose.model('Attachment', attachmentSchema);
