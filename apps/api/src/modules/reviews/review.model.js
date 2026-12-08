import mongoose from 'mongoose';
import { REVIEW_STATUS, REVIEW_TYPES } from '@devcrew/shared-types';

const snapshotFileSchema = new mongoose.Schema(
  {
    path: { type: String, required: true },
    content: { type: String, default: '' },
    size: { type: Number, default: 0 },
  },
  { _id: false }
);

const reviewSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
    },
    repositoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Repository',
      required: true,
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reviewType: {
      type: String,
      enum: Object.values(REVIEW_TYPES),
      default: REVIEW_TYPES.FULL,
    },
    branch: {
      type: String,
      required: true,
      trim: true,
      default: 'main',
    },
    commitSha: {
      type: String,
      trim: true,
      default: '',
    },
    customInstructions: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    status: {
      type: String,
      enum: Object.values(REVIEW_STATUS),
      default: REVIEW_STATUS.QUEUED,
    },
    progress: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    currentStage: {
      type: String,
      default: 'queued',
    },
    analysisMode: {
      type: String,
      default: 'deterministic_static_analysis',
    },
    executiveSummary: {
      type: String,
      default: '',
    },
    repositoryOverview: {
      type: String,
      default: '',
    },
    recommendations: {
      type: [String],
      default: [],
    },
    stats: {
      filesAnalyzed: { type: Number, default: 0 },
      totalLines: { type: Number, default: 0 },
      totalFindings: { type: Number, default: 0 },
      critical: { type: Number, default: 0 },
      high: { type: Number, default: 0 },
      medium: { type: Number, default: 0 },
      low: { type: Number, default: 0 },
      informational: { type: Number, default: 0 },
    },
    tokenUsage: {
      promptTokens: { type: Number, default: 0 },
      completionTokens: { type: Number, default: 0 },
      totalTokens: { type: Number, default: 0 },
    },
    filesSnapshot: {
      type: [snapshotFileSchema],
      default: [],
      select: false,
    },
    jobId: { type: String, default: '' },
    retryCount: { type: Number, default: 0, min: 0 },
    agentProgress: { type: [mongoose.Schema.Types.Mixed], default: [] },
    lastHeartbeatAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancellationReason: { type: String, default: '' },
    resultRef: { type: String, default: '' },
    errorMessage: { type: String, default: '' },
    failureDetails: {
      code: { type: String, default: '' },
      message: { type: String, default: '' },
      attemptsMade: { type: Number, default: 0 },
      permanent: { type: Boolean, default: false },
      failedAt: { type: Date, default: null },
    },
    quotaReservation: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
      select: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.__v;
        delete ret.quotaReservation;
        return ret;
      },
    },
  }
);

reviewSchema.index({ organizationId: 1, createdAt: -1 });
reviewSchema.index({ projectId: 1, createdAt: -1 });
reviewSchema.index({ repositoryId: 1, createdAt: -1 });
reviewSchema.index({ status: 1, createdAt: -1 });
reviewSchema.index({ status: 1, lastHeartbeatAt: 1, updatedAt: 1 });

export const Review = mongoose.models.Review || mongoose.model('Review', reviewSchema);
