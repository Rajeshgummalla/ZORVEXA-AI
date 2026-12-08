import mongoose from 'mongoose';

const repositorySchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    provider: {
      type: String,
      enum: ['github', 'snapshot'],
      default: 'github',
    },
    repoUrl: {
      type: String,
      trim: true,
      default: '',
    },
    defaultBranch: {
      type: String,
      trim: true,
      default: 'main',
    },
    isPrivate: {
      type: Boolean,
      default: false,
    },
    encryptedToken: {
      type: String,
      default: '',
      select: false,
    },
    metadata: {
      language: { type: String, default: 'Unknown' },
      stars: { type: Number, default: 0 },
      description: { type: String, default: '' },
    },
    lastSyncedAt: {
      type: Date,
      default: null,
    },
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
        delete ret.encryptedToken;
        return ret;
      },
    },
  }
);

repositorySchema.index({ projectId: 1, fullName: 1 }, { unique: true });
repositorySchema.index({ organizationId: 1, createdAt: -1 });
repositorySchema.index({ projectId: 1, createdAt: -1 });

export const Repository =
  mongoose.models.Repository || mongoose.model('Repository', repositorySchema);
