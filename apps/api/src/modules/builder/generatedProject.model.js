import mongoose from 'mongoose';

const generatedFileSchema = new mongoose.Schema(
  {
    path: { type: String, required: true },
    language: { type: String, default: 'text' },
    content: { type: String, default: '' },
    summary: { type: String, default: '' },
  },
  { _id: false }
);

const chatMessageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    intent: { type: String, default: '' },
    action: { type: String, default: '' },
    filesModified: { type: Boolean, default: false },
    steps: { type: [String], default: [] },
    changedFiles: { type: [String], default: [] },
    suggestions: { type: [String], default: [] },
    agentActivities: { type: [mongoose.Schema.Types.Mixed], default: [] },
    auditFindings: { type: [mongoose.Schema.Types.Mixed], default: [] },
    auditSummary: { type: mongoose.Schema.Types.Mixed, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const generatedProjectSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    title: { type: String, required: true, trim: true },
    prompt: { type: String, required: true },
    stack: { type: String, default: 'auto' },
    generationMode: {
      type: String,
      enum: ['llm_project_architect', 'deterministic_template_scaffold', 'conversational'],
      default: 'conversational',
    },
    architectureSummary: { type: String, default: '' },
    setupCommands: { type: [String], default: [] },
    files: { type: [generatedFileSchema], default: [] },
    messages: { type: [chatMessageSchema], default: [] },
    tokenUsage: {
      promptTokens: { type: Number, default: 0 },
      completionTokens: { type: Number, default: 0 },
      totalTokens: { type: Number, default: 0 },
    },
    warnings: { type: [String], default: [] },
    validation: {
      valid: { type: Boolean, default: true },
      errorsCount: { type: Number, default: 0 },
      warningsCount: { type: Number, default: 0 },
      issues: {
        type: [
          {
            severity: { type: String, default: 'warning' },
            filePath: { type: String, default: '' },
            line: { type: Number, default: null },
            code: { type: String, default: '' },
            message: { type: String, default: '' },
          },
        ],
        default: [],
      },
    },
    lastVerification: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    linkedProjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      default: null,
    },
    linkedReviewId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Review',
      default: null,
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

generatedProjectSchema.index({ organizationId: 1, createdAt: -1 });
generatedProjectSchema.index({ createdBy: 1, createdAt: -1 });

export const GeneratedProject =
  mongoose.models.GeneratedProject || mongoose.model('GeneratedProject', generatedProjectSchema);
