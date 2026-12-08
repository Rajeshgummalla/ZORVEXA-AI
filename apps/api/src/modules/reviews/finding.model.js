import mongoose from 'mongoose';
import { FINDING_STATUS, SEVERITY_LEVELS } from '@devcrew/shared-types';

const findingSchema = new mongoose.Schema(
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
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true },
    category: {
      type: String,
      enum: ['bug', 'security', 'performance', 'code_quality'],
      required: true,
    },
    severity: {
      type: String,
      enum: Object.values(SEVERITY_LEVELS),
      required: true,
    },
    filePath: { type: String, required: true },
    startLine: { type: Number, required: true, min: 1 },
    endLine: { type: Number, required: true, min: 1 },
    codeEvidence: { type: String, default: '' },
    explanation: { type: String, default: '' },
    suggestedFix: { type: String, default: '' },
    confidence: { type: Number, min: 0, max: 1, default: 0.8 },
    agentName: { type: String, required: true },
    verificationSource: {
      type: String,
      enum: ['static_analysis', 'llm_verified'],
      default: 'static_analysis',
    },
    status: {
      type: String,
      enum: Object.values(FINDING_STATUS),
      default: FINDING_STATUS.OPEN,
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

findingSchema.index({ reviewId: 1, severity: 1 });
findingSchema.index({ organizationId: 1, severity: 1, status: 1 });

export const Finding = mongoose.models.Finding || mongoose.model('Finding', findingSchema);
