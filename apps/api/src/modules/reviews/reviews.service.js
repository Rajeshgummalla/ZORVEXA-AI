import {
  AUDIT_ACTIONS,
  PLAN_TIERS,
  REVIEW_STATUS,
  REVIEW_TYPES,
  USAGE_FEATURES,
  USER_ROLES,
} from '@devcrew/shared-types';
import { Review } from './review.model.js';
import { Finding } from './finding.model.js';
import { AgentRun } from './agentRun.model.js';
import { AgentMessage } from './agentMessage.model.js';
import { Artifact } from './artifact.model.js';
import { Repository } from '../repositories/repository.model.js';
import {
  assertOrgMembership,
  getUserOrganizationIds,
} from '../organizations/organizations.service.js';
import { enqueueReviewJob } from '../../queues/review.queue.js';
import { processReviewJobById } from '../../workers/review.worker.js';
import { cancelAiReview } from '../../integrations/aiEngine.client.js';
import { emitReviewUpdate } from '../../sockets/index.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  assertFeatureAccess,
  releaseUsageQuota,
  reserveUsageQuota,
} from '../subscriptions/usage.service.js';
import { generateReviewReportPdf } from './report.pdf.js';
import { AppError } from '../../utils/appError.js';

const REVIEW_TYPE_FEATURE_MAP = {
  [REVIEW_TYPES.FULL]: { flag: 'allSixAgents', label: 'Six-agent code review' },
  [REVIEW_TYPES.SECURITY]: { flag: 'securityAnalysis', label: 'Security analysis' },
  [REVIEW_TYPES.PERFORMANCE]: { flag: 'performanceAnalysis', label: 'Performance analysis' },
  [REVIEW_TYPES.CODE_QUALITY]: { flag: 'advancedCodeReview', label: 'Advanced code review' },
};

export async function createReview(user, input, reqContext = {}) {
  const repository = await Repository.findById(input.repositoryId);
  if (!repository) {
    throw new AppError('Repository not found', 404, 'REPO_NOT_FOUND');
  }

  const { membershipRole } = await assertOrgMembership(repository.organizationId, user);
  if (membershipRole === USER_ROLES.VIEWER && user.role !== USER_ROLES.ADMIN) {
    throw new AppError('Viewers cannot trigger code reviews', 403, 'FORBIDDEN');
  }

  const requiredFeature = REVIEW_TYPE_FEATURE_MAP[input.reviewType];
  let entitlements = null;
  if (requiredFeature) {
    entitlements = await assertFeatureAccess(user.id, requiredFeature.flag, {
      featureLabel: requiredFeature.label,
      requiredPlan: PLAN_TIERS.PRO,
    });
  }

  const reservation = await reserveUsageQuota(user.id, USAGE_FEATURES.AGENT_AUDITS, {
    idempotencyKey: reqContext.idempotencyKey || null,
    requiredPlan: PLAN_TIERS.PRO,
  });

  const filesSnapshot = (input.files || []).map((f) => ({
    path: f.path,
    content: f.content,
    size: f.content.length,
  }));

  let review;
  try {
    const now = new Date();
    review = await Review.create({
      organizationId: repository.organizationId,
      projectId: repository.projectId,
      repositoryId: repository._id,
      requestedBy: user.id,
      reviewType: input.reviewType,
      branch: input.branch || repository.defaultBranch || 'main',
      commitSha: input.commitSha || '',
      customInstructions: input.customInstructions || '',
      status: REVIEW_STATUS.QUEUED,
      progress: 5,
      currentStage: 'queued',
      lastHeartbeatAt: now,
      filesSnapshot,
      quotaReservation: reservation?.reserved ? { ...reservation, released: false } : null,
    });
    review.jobId = `review-${String(review._id)}`;
    await review.save();
  } catch (err) {
    await releaseUsageQuota(reservation);
    throw err;
  }

  await recordAuditLog({
    actorId: user.id,
    action: AUDIT_ACTIONS.REVIEW_CREATED,
    resourceType: 'review',
    resourceId: review._id,
    status: 'success',
    ...reqContext,
    metadata: {
      repositoryId: String(repository._id),
      reviewType: review.reviewType,
      branch: review.branch,
    },
  });

  const priority = entitlements?.features?.priorityProcessing ? 1 : 5;
  const queued = await enqueueReviewJob(review._id, { priority });
  if (!queued) {
    setImmediate(() => {
      processReviewJobById(review._id, { throwOnError: false }).catch(() => {});
    });
  }

  return review.toJSON();
}

export async function listReviews(user, query) {
  const { page = 1, limit = 20, projectId, repositoryId, status } = query;
  const filter = {};

  if (user.role !== USER_ROLES.ADMIN) {
    const orgIds = await getUserOrganizationIds(user.id);
    filter.organizationId = { $in: orgIds };
  }
  if (projectId) filter.projectId = projectId;
  if (repositoryId) filter.repositoryId = repositoryId;
  if (status) filter.status = status;

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Review.find(filter)
      .populate('projectId', 'name slug')
      .populate('repositoryId', 'name fullName defaultBranch')
      .populate('requestedBy', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Review.countDocuments(filter),
  ]);

  return {
    items: items.map((r) => r.toJSON()),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getReviewById(reviewId, user) {
  const review = await Review.findById(reviewId)
    .select('+filesSnapshot')
    .populate('projectId', 'name slug')
    .populate('repositoryId', 'name fullName defaultBranch repoUrl')
    .populate('requestedBy', 'name email');

  if (!review) {
    throw new AppError('Review not found', 404, 'REVIEW_NOT_FOUND');
  }

  await assertOrgMembership(review.organizationId, user);

  const [agentRuns, agentMessages] = await Promise.all([
    AgentRun.find({ reviewId: review._id }).sort({ createdAt: 1 }),
    AgentMessage.find({ reviewId: review._id }).sort({ timestamp: 1 }),
  ]);

  const json = review.toJSON();
  return {
    review: json,
    agentRuns: agentRuns.map((r) => r.toJSON()),
    agentMessages: agentMessages.map((m) => m.toJSON()),
  };
}

export async function cancelReviewById(reviewId, user, reqContext = {}) {
  const review = await Review.findById(reviewId);
  if (!review) {
    throw new AppError('Review not found', 404, 'REVIEW_NOT_FOUND');
  }

  const { membershipRole } = await assertOrgMembership(review.organizationId, user);
  if (membershipRole === USER_ROLES.VIEWER && user.role !== USER_ROLES.ADMIN) {
    throw new AppError('Viewers cannot cancel reviews', 403, 'FORBIDDEN');
  }

  if ([REVIEW_STATUS.COMPLETED, REVIEW_STATUS.FAILED, REVIEW_STATUS.CANCELLED].includes(review.status)) {
    return review.toJSON();
  }

  const wasQueued = review.status === REVIEW_STATUS.QUEUED;
  review.status = REVIEW_STATUS.CANCELLED;
  review.progress = 100;
  review.currentStage = 'cancelled';
  review.cancelledAt = new Date();
  review.cancellationReason = 'user_requested';
  review.completedAt = new Date();
  await review.save();

  if (wasQueued) {
    const withRes = await Review.findOneAndUpdate(
      {
        _id: review._id,
        'quotaReservation.reserved': true,
        'quotaReservation.released': { $ne: true },
      },
      { $set: { 'quotaReservation.released': true } },
      { new: false }
    ).select('+quotaReservation');
    if (withRes?.quotaReservation?.reserved && !withRes.quotaReservation.released) {
      await releaseUsageQuota(withRes.quotaReservation).catch(() => {});
    }
  }

  await cancelAiReview(String(review._id)).catch(() => {});
  emitReviewUpdate(review._id, 'review:cancelled', {
    reviewId: String(review._id),
    status: review.status,
  });

  await recordAuditLog({
    actorId: user.id,
    action: AUDIT_ACTIONS.REVIEW_CANCELLED,
    resourceType: 'review',
    resourceId: review._id,
    status: 'success',
    ...reqContext,
  });

  return review.toJSON();
}

export async function listReviewFindings(reviewId, user, query) {
  const review = await Review.findById(reviewId);
  if (!review) {
    throw new AppError('Review not found', 404, 'REVIEW_NOT_FOUND');
  }
  await assertOrgMembership(review.organizationId, user);

  const filter = { reviewId: review._id };
  if (query.severity) filter.severity = query.severity;
  if (query.category) filter.category = query.category;
  if (query.agentName) filter.agentName = query.agentName;
  if (query.status) filter.status = query.status;

  const { page = 1, limit = 50 } = query;
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    Finding.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit),
    Finding.countDocuments(filter),
  ]);

  return {
    items: items.map((f) => f.toJSON()),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function updateFindingStatus(reviewId, findingId, user, status) {
  const review = await Review.findById(reviewId);
  if (!review) {
    throw new AppError('Review not found', 404, 'REVIEW_NOT_FOUND');
  }
  const { membershipRole } = await assertOrgMembership(review.organizationId, user);
  if (membershipRole === USER_ROLES.VIEWER && user.role !== USER_ROLES.ADMIN) {
    throw new AppError('Viewers cannot update finding statuses', 403, 'FORBIDDEN');
  }

  const finding = await Finding.findOneAndUpdate(
    { _id: findingId, reviewId: review._id },
    { $set: { status } },
    { new: true }
  );
  if (!finding) {
    throw new AppError('Finding not found', 404, 'FINDING_NOT_FOUND');
  }

  return finding.toJSON();
}

export async function listReviewAgents(reviewId, user) {
  const review = await Review.findById(reviewId);
  if (!review) {
    throw new AppError('Review not found', 404, 'REVIEW_NOT_FOUND');
  }
  await assertOrgMembership(review.organizationId, user);
  const runs = await AgentRun.find({ reviewId: review._id }).sort({ createdAt: 1 });
  return runs.map((r) => r.toJSON());
}

export async function listReviewMessages(reviewId, user) {
  const review = await Review.findById(reviewId);
  if (!review) {
    throw new AppError('Review not found', 404, 'REVIEW_NOT_FOUND');
  }
  await assertOrgMembership(review.organizationId, user);
  const messages = await AgentMessage.find({ reviewId: review._id }).sort({ timestamp: 1 });
  return messages.map((m) => m.toJSON());
}

export async function buildReviewReport(reviewId, user, format = 'json') {
  const review = await Review.findById(reviewId)
    .populate('projectId', 'name slug')
    .populate('repositoryId', 'name fullName defaultBranch');

  if (!review) {
    throw new AppError('Review not found', 404, 'REVIEW_NOT_FOUND');
  }
  await assertOrgMembership(review.organizationId, user);

  const findings = await Finding.find({ reviewId: review._id }).sort({ startLine: 1 });
  const agentRuns = await AgentRun.find({ reviewId: review._id }).sort({ createdAt: 1 });

  const reportPayload = {
    reviewId: String(review._id),
    project: review.projectId?.name || 'Project',
    repository: review.repositoryId?.fullName || 'Repository',
    branch: review.branch,
    commitSha: review.commitSha || null,
    reviewType: review.reviewType,
    status: review.status,
    analysisMode: review.analysisMode,
    executiveSummary: review.executiveSummary,
    repositoryOverview: review.repositoryOverview,
    recommendations: review.recommendations,
    stats: review.stats,
    tokenUsage: review.tokenUsage,
    agentRuns: agentRuns.map((r) => r.toJSON()),
    findings: findings.map((f) => f.toJSON()),
    generatedAt: new Date().toISOString(),
  };

  if (format === 'pdf') {
    const buffer = await generateReviewReportPdf(reportPayload);
    await Artifact.create({
      reviewId: review._id,
      organizationId: review.organizationId,
      type: 'pdf_report',
      storageKey: `inline://reviews/${review._id}/report.pdf`,
      sizeBytes: buffer.length,
      createdBy: user.id,
    });
    return { format: 'pdf', buffer, filename: `devcrew-review-${review._id}.pdf` };
  }

  const jsonString = JSON.stringify(reportPayload, null, 2);
  await Artifact.create({
    reviewId: review._id,
    organizationId: review.organizationId,
    type: 'json_report',
    storageKey: `inline://reviews/${review._id}/report.json`,
    sizeBytes: Buffer.byteLength(jsonString, 'utf8'),
    createdBy: user.id,
  });

  return {
    format: 'json',
    report: reportPayload,
    filename: `devcrew-review-${review._id}.json`,
  };
}
