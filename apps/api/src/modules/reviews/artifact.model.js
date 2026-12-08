import mongoose from 'mongoose';

const artifactSchema = new mongoose.Schema(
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
    type: {
      type: String,
      enum: ['json_report', 'pdf_report'],
      required: true,
    },
    storageKey: { type: String, required: true },
    sizeBytes: { type: Number, default: 0 },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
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

artifactSchema.index({ reviewId: 1, type: 1 });

export const Artifact = mongoose.models.Artifact || mongoose.model('Artifact', artifactSchema);
