import mongoose from 'mongoose';
import { UnrecoverableError, Worker } from 'bullmq';
import Redis from 'ioredis';
import { AUDIT_ACTIONS, REVIEW_STATUS } from '@devcrew/shared-types';
import { env } from '../config/env.js';
import { buildRedisConnectionOptions } from '../config/redis.js';
import { logger } from '../utils/logger.js';
import {
  enqueueDeadLetterReview,
  enqueueReviewJob,
  REVIEW_JOB_MAX_ATTEMPTS,
  REVIEW_QUEUE_NAME,
} from '../queues/review.queue.js';
import { Review } from '../modules/reviews/review.model.js';
import { Finding } from '../modules/reviews/finding.model.js';
import { AgentRun } from '../modules/reviews/agentRun.model.js';
import { AgentMessage } from '../modules/reviews/agentMessage.model.js';
import { Repository } from '../modules/repositories/repository.model.js';
import { User } from '../modules/users/user.model.js';
import { fetchRepoSnapshotFiles } from '../integrations/github.client.js';
import { executeAiReview, getAiReviewStatus } from '../integrations/aiEngine.client.js';
import { decryptSecret } from '../utils/crypto.js';
import { emitReviewUpdate } from '../sockets/index.js';
import { recordAuditLog } from '../modules/audit/audit.service.js';
import { releaseUsageQuota } from '../modules/subscriptions/usage.service.js';

let workerConnection = null;
let reviewWorker = null;
let reconciliationTimer = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapAgentRun(review, run) {
  return {
    reviewId: review._id,
    organizationId: review.organizationId,
    agentName: run.agent_name,
    status: run.status,
    currentTask: run.current_task || '',
    durationMs: run.duration_ms || 0,
    tokenUsage: {
      promptTokens: run.token_usage?.prompt_tokens || 0,
      completionTokens: run.token_usage?.completion_tokens || 0,
      totalTokens: run.token_usage?.total_tokens || 0,
    },
    findingsCount: run.findings_count || 0,
    error: run.error || null,
  };
}

function mapAgentMessage(review, msg) {
  return {
    reviewId: review._id,
    organizationId: review.organizationId,
    fromAgent: msg.from_agent,
    toAgent: msg.to_agent,
    messageType: msg.message_type || 'dispatch',
    content: msg.content,
    timestamp: msg.timestamp ? new Date(msg.timestamp) : new Date(),
  };
}

function mapFinding(review, finding) {
  return {
    reviewId: review._id,
    organizationId: review.organizationId,
    projectId: review.projectId,
    repositoryId: review.repositoryId,
    title: finding.title,
    description: finding.description,
    category: finding.category,
    severity: finding.severity,
    filePath: finding.file_path,
    startLine: finding.start_line,
    endLine: finding.end_line,
    codeEvidence: finding.code_evidence || '',
    explanation: finding.explanation || '',
    suggestedFix: finding.suggested_fix || '',
    confidence: finding.confidence ?? 0.8,
    agentName: finding.agent_name,
    verificationSource: finding.verification_source || 'static_analysis',
    status: 'open',
  };
}

export function isPermanentReviewError(error) {
  if (!error) return false;
  if (error.permanent === true) return true;
  if (['REPO_NOT_FOUND', 'EMPTY_REPOSITORY_SNAPSHOT', 'VALIDATION_ERROR'].includes(error.code)) {
    return true;
  }
  const status = error.statusCode || error.response?.status;
  if (typeof status === 'number' && [400, 401, 403, 422].includes(status)) {
    return true;
  }
  const msg = String(error.message || '').toLowerCase();
  return msg.includes('no inspectable source files') || msg.includes('repository no longer exists');
}

export function createReviewProcessor({
  reviewModel = Review,
  repositoryModel = Repository,
  userModel = User,
  findingModel = Finding,
  agentRunModel = AgentRun,
  agentMessageModel = AgentMessage,
  fetchSnapshot = fetchRepoSnapshotFiles,
  executeReviewFn = executeAiReview,
  getStatusFn = getAiReviewStatus,
  emitUpdateFn = emitReviewUpdate,
  auditFn = recordAuditLog,
  releaseQuotaFn = releaseUsageQuota,
  dlqEnqueueFn = enqueueDeadLetterReview,
  pollIntervalMs = 750,
  maxPollAttempts = 200,
} = {}) {
  async function releaseQuotaOnce(reviewId) {
    try {
      const updated = await reviewModel
        .findOneAndUpdate(
          {
            _id: reviewId,
            'quotaReservation.reserved': true,
            'quotaReservation.released': { $ne: true },
          },
          { $set: { 'quotaReservation.released': true } },
          { new: false }
        )
        .select('+quotaReservation');

      if (updated?.quotaReservation?.reserved && !updated.quotaReservation.released) {
        await releaseQuotaFn(updated.quotaReservation);
      }
    } catch (err) {
      logger.warn({ reviewId: String(reviewId), err: err.message }, 'Review quota release failed');
    }
  }

  return async function processReview(
    reviewId,
    { attempt = 1, maxAttempts = REVIEW_JOB_MAX_ATTEMPTS, throwOnError = true, jobId = '' } = {}
  ) {
    const existing = await reviewModel.findById(reviewId).select('+filesSnapshot');
    if (!existing) {
      logger.warn({ reviewId }, 'Review not found for worker processing');
      return { skipped: true, reason: 'not_found' };
    }

    if ([REVIEW_STATUS.COMPLETED, REVIEW_STATUS.CANCELLED].includes(existing.status)) {
      logger.info({ reviewId: String(existing._id), status: existing.status }, 'Skipping terminal review job');
      return { skipped: true, reason: 'already_terminal', status: existing.status };
    }

    const repository = await repositoryModel.findById(existing.repositoryId).select('+encryptedToken');
    if (!repository) {
      const repoErr = new Error('Connected repository no longer exists');
      repoErr.code = 'REPO_NOT_FOUND';
      repoErr.permanent = true;

      await reviewModel.findOneAndUpdate(
        { _id: existing._id, status: { $nin: [REVIEW_STATUS.COMPLETED, REVIEW_STATUS.CANCELLED] } },
        {
          $set: {
            status: REVIEW_STATUS.FAILED,
            progress: 100,
            currentStage: 'failed',
            completedAt: new Date(),
            errorMessage: repoErr.message,
            failureDetails: {
              code: 'REPO_NOT_FOUND',
              message: repoErr.message,
              attemptsMade: attempt,
              permanent: true,
              failedAt: new Date(),
            },
          },
        }
      );
      await releaseQuotaOnce(existing._id);
      await dlqEnqueueFn({ reviewId: String(existing._id), jobId, reason: repoErr.message, permanent: true });
      emitUpdateFn(existing._id, 'review:failed', {
        reviewId: String(existing._id),
        status: REVIEW_STATUS.FAILED,
        error: repoErr.message,
      });
      if (throwOnError) {
        throw new UnrecoverableError(repoErr.message);
      }
      return { failed: true, permanent: true };
    }

    const now = new Date();
    const review = await reviewModel
      .findOneAndUpdate(
        {
          _id: existing._id,
          status: { $nin: [REVIEW_STATUS.COMPLETED, REVIEW_STATUS.CANCELLED] },
        },
        {
          $set: {
            status: REVIEW_STATUS.RUNNING,
            progress: 10,
            currentStage: 'fetching_repository_snapshot',
            jobId: jobId || existing.jobId || `review-${String(existing._id)}`,
            retryCount: Math.max(0, attempt - 1),
            startedAt: existing.startedAt || now,
            lastHeartbeatAt: now,
          },
        },
        { new: true }
      )
      .select('+filesSnapshot');

    if (!review) {
      return { skipped: true, reason: 'already_terminal' };
    }

    try {
      emitUpdateFn(review._id, 'review:progress', {
        reviewId: String(review._id),
        status: review.status,
        progress: review.progress,
        currentStage: review.currentStage,
      });

      let files = review.filesSnapshot || [];
      if (files.length === 0) {
        let token = repository.encryptedToken ? decryptSecret(repository.encryptedToken) : '';
        if (!token && review.requestedBy) {
          const requester = await userModel
            .findById(review.requestedBy)
            .select('+githubConnection.encryptedAccessToken');
          if (requester?.githubConnection?.encryptedAccessToken) {
            token = decryptSecret(requester.githubConnection.encryptedAccessToken);
          }
        }
        const ref = review.commitSha || review.branch || repository.defaultBranch || 'main';
        files = await fetchSnapshot(repository.fullName, ref, token);
        review.filesSnapshot = files;
      }

      if (files.length === 0) {
        const emptyErr = new Error('No inspectable source files found in repository snapshot');
        emptyErr.code = 'EMPTY_REPOSITORY_SNAPSHOT';
        emptyErr.permanent = true;
        throw emptyErr;
      }

      await reviewModel.updateOne(
        { _id: review._id },
        {
          $set: {
            filesSnapshot: files,
            progress: 25,
            currentStage: 'dispatching_ai_agents',
            lastHeartbeatAt: new Date(),
          },
        }
      );

      emitUpdateFn(review._id, 'review:progress', {
        reviewId: String(review._id),
        status: REVIEW_STATUS.RUNNING,
        progress: 25,
        currentStage: 'dispatching_ai_agents',
      });

      const aiPayload = {
        review_id: String(review._id),
        repository_name: repository.fullName,
        branch: review.branch,
        commit_sha: review.commitSha || null,
        review_type: review.reviewType,
        custom_instructions: review.customInstructions || '',
        files: files.map((f) => ({ path: f.path, content: f.content })),
      };

      await executeReviewFn(aiPayload);

      let aiStatus = null;
      let reDispatchedAfterRestart = false;
      for (let poll = 0; poll < maxPollAttempts; poll += 1) {
        const latestDb = await reviewModel.findById(review._id).select('status');
        if (latestDb?.status === REVIEW_STATUS.CANCELLED) {
          return { cancelled: true };
        }
        if (latestDb?.status === REVIEW_STATUS.COMPLETED) {
          return { skipped: true, reason: 'completed_concurrently' };
        }

        try {
          aiStatus = await getStatusFn(String(review._id));
        } catch (pollErr) {
          const pollHttp = pollErr.statusCode || pollErr.response?.status;
          // If AI engine restarted mid-execution and lost RAM state (404), re-dispatch once using Mongo filesSnapshot
          if (pollHttp === 404 && !reDispatchedAfterRestart) {
            reDispatchedAfterRestart = true;
            logger.warn({ reviewId: String(review._id) }, 'AI engine lost in-flight review state; re-dispatching from Mongo snapshot');
            await executeReviewFn(aiPayload);
            await sleep(pollIntervalMs);
            continue;
          }
          throw pollErr;
        }

        const nextProgress = Math.max(25, Math.min(95, aiStatus.progress || 50));
        await reviewModel.updateOne(
          { _id: review._id, status: REVIEW_STATUS.RUNNING },
          {
            $set: {
              progress: nextProgress,
              currentStage: aiStatus.current_stage || 'running',
              agentProgress: aiStatus.agent_runs || [],
              lastHeartbeatAt: new Date(),
            },
          }
        );

        emitUpdateFn(review._id, 'review:progress', {
          reviewId: String(review._id),
          status: aiStatus.status,
          progress: nextProgress,
          currentStage: aiStatus.current_stage,
          agentRuns: aiStatus.agent_runs || [],
        });

        if (['completed', 'failed', 'cancelled'].includes(aiStatus.status)) {
          break;
        }
        await sleep(pollIntervalMs);
      }

      if (!aiStatus || !['completed', 'cancelled'].includes(aiStatus.status)) {
        const execErr = new Error(aiStatus?.error || 'AI engine execution failed or timed out');
        execErr.statusCode = 503;
        throw execErr;
      }

      if (aiStatus.status === 'cancelled') {
        await reviewModel.findOneAndUpdate(
          { _id: review._id, status: { $ne: REVIEW_STATUS.COMPLETED } },
          {
            $set: {
              status: REVIEW_STATUS.CANCELLED,
              progress: 100,
              currentStage: 'cancelled',
              cancelledAt: new Date(),
              completedAt: new Date(),
            },
          }
        );
        return { cancelled: true };
      }

      const report = aiStatus.report;
      const completionStats = {
        filesAnalyzed: report?.stats?.files_analyzed || files.length,
        totalLines: report?.stats?.total_lines || 0,
        totalFindings: report?.stats?.total_findings || 0,
        critical: report?.stats?.critical || 0,
        high: report?.stats?.high || 0,
        medium: report?.stats?.medium || 0,
        low: report?.stats?.low || 0,
        informational: report?.stats?.informational || 0,
      };
      const completionTokens = {
        promptTokens: report?.token_usage?.prompt_tokens || 0,
        completionTokens: report?.token_usage?.completion_tokens || 0,
        totalTokens: report?.token_usage?.total_tokens || 0,
      };

      // Atomic idempotent transition to COMPLETED so duplicate job delivery cannot double-insert artifacts
      const completedDoc = await reviewModel.findOneAndUpdate(
        {
          _id: review._id,
          status: { $nin: [REVIEW_STATUS.COMPLETED, REVIEW_STATUS.CANCELLED] },
        },
        {
          $set: {
            status: REVIEW_STATUS.COMPLETED,
            progress: 100,
            currentStage: 'completed',
            analysisMode: report?.analysis_mode || 'deterministic_static_analysis',
            executiveSummary: report?.executive_summary || '',
            repositoryOverview: report?.repository_overview || '',
            recommendations: report?.recommendations || [],
            agentProgress: aiStatus.agent_runs || [],
            stats: completionStats,
            tokenUsage: completionTokens,
            resultRef: `review-report:${String(review._id)}`,
            lastHeartbeatAt: new Date(),
            completedAt: new Date(),
            errorMessage: '',
          },
        },
        { new: true }
      );

      if (!completedDoc) {
        return { skipped: true, reason: 'already_completed_or_cancelled' };
      }

      await Promise.all([
        agentRunModel.deleteMany({ reviewId: review._id }),
        agentMessageModel.deleteMany({ reviewId: review._id }),
        findingModel.deleteMany({ reviewId: review._id }),
      ]);

      if (aiStatus.agent_runs?.length) {
        await agentRunModel.insertMany(aiStatus.agent_runs.map((r) => mapAgentRun(review, r)));
      }
      if (aiStatus.agent_messages?.length) {
        await agentMessageModel.insertMany(aiStatus.agent_messages.map((m) => mapAgentMessage(review, m)));
      }
      if (report?.findings?.length) {
        await findingModel.insertMany(report.findings.map((f) => mapFinding(review, f)));
      }

      await auditFn({
        actorId: review.requestedBy,
        action: AUDIT_ACTIONS.REVIEW_COMPLETED,
        resourceType: 'review',
        resourceId: review._id,
        status: 'success',
        metadata: {
          totalFindings: completionStats.totalFindings,
          analysisMode: completedDoc.analysisMode,
        },
      });

      emitUpdateFn(review._id, 'review:completed', {
        reviewId: String(review._id),
        status: REVIEW_STATUS.COMPLETED,
        progress: 100,
        stats: completionStats,
      });

      return { completed: true, totalFindings: completionStats.totalFindings };
    } catch (error) {
      const permanent = isPermanentReviewError(error);
      const exhausted = permanent || attempt >= maxAttempts;

      logger.error(
        {
          reviewId: String(review._id),
          attempt,
          maxAttempts,
          permanent,
          exhausted,
          err: error.message,
        },
        exhausted ? 'Review job failed permanently or exhausted retries' : 'Review job failed transiently; scheduling BullMQ retry'
      );

      if (!exhausted) {
        await reviewModel.updateOne(
          { _id: review._id, status: { $nin: [REVIEW_STATUS.COMPLETED, REVIEW_STATUS.CANCELLED] } },
          {
            $set: {
              status: REVIEW_STATUS.QUEUED,
              currentStage: `retrying_attempt_${attempt + 1}`,
              retryCount: attempt,
              lastHeartbeatAt: new Date(),
              errorMessage: error.message,
              failureDetails: {
                code: error.code || 'TRANSIENT_ERROR',
                message: error.message,
                attemptsMade: attempt,
                permanent: false,
                failedAt: new Date(),
              },
            },
          }
        );
        emitUpdateFn(review._id, 'review:progress', {
          reviewId: String(review._id),
          status: REVIEW_STATUS.QUEUED,
          progress: 15,
          currentStage: `retrying_attempt_${attempt + 1}`,
        });
        if (throwOnError) {
          throw error;
        }
        return { retrying: true };
      }

      await reviewModel.findOneAndUpdate(
        { _id: review._id, status: { $nin: [REVIEW_STATUS.COMPLETED, REVIEW_STATUS.CANCELLED] } },
        {
          $set: {
            status: REVIEW_STATUS.FAILED,
            progress: 100,
            currentStage: 'failed',
            retryCount: attempt,
            errorMessage: error.message,
            completedAt: new Date(),
            lastHeartbeatAt: new Date(),
            failureDetails: {
              code: error.code || 'REVIEW_EXECUTION_FAILED',
              message: error.message,
              attemptsMade: attempt,
              permanent,
              failedAt: new Date(),
            },
          },
        }
      );

      await releaseQuotaOnce(review._id);
      await dlqEnqueueFn({
        reviewId: String(review._id),
        jobId: jobId || review.jobId || `review-${String(review._id)}`,
        attemptsMade: attempt,
        permanent,
        error: error.message,
      });

      emitUpdateFn(review._id, 'review:failed', {
        reviewId: String(review._id),
        status: REVIEW_STATUS.FAILED,
        error: error.message,
      });

      if (throwOnError) {
        if (permanent) {
          throw new UnrecoverableError(error.message);
        }
        throw error;
      }
      return { failed: true, permanent };
    }
  };
}

export const processReviewJobById = createReviewProcessor();

export async function reconcileStaleReviews({
  reviewModel = Review,
  enqueueFn = enqueueReviewJob,
  releaseQuotaFn = releaseUsageQuota,
  dlqFn = enqueueDeadLetterReview,
  staleAfterMs = 3 * 60 * 1000,
  limit = 20,
} = {}) {
  if (reviewModel === Review && mongoose.connection.readyState !== 1) {
    return { scanned: 0, recovered: 0, failed: 0 };
  }

  const cutoff = new Date(Date.now() - staleAfterMs);
  const staleReviews = await reviewModel
    .find({
      status: { $in: [REVIEW_STATUS.RUNNING, REVIEW_STATUS.QUEUED] },
      $or: [
        { lastHeartbeatAt: { $lte: cutoff } },
        { lastHeartbeatAt: null, updatedAt: { $lte: cutoff } },
      ],
    })
    .select('+quotaReservation')
    .sort({ updatedAt: 1 })
    .limit(limit);

  let recovered = 0;
  let failed = 0;

  for (const rev of staleReviews) {
    const nextRetry = Number(rev.retryCount || 0) + 1;
    if (nextRetry < REVIEW_JOB_MAX_ATTEMPTS) {
      const reQueued = await reviewModel.findOneAndUpdate(
        { _id: rev._id, status: { $in: [REVIEW_STATUS.RUNNING, REVIEW_STATUS.QUEUED] } },
        {
          $set: {
            status: REVIEW_STATUS.QUEUED,
            currentStage: 'recovered_after_stale_lock',
            retryCount: nextRetry,
            lastHeartbeatAt: new Date(),
          },
        },
        { new: true }
      );
      if (reQueued) {
        const queued = await enqueueFn(reQueued._id, { priority: 2 }).catch(() => false);
        if (queued) {
          recovered += 1;
          continue;
        }
      }
    }

    const markedFailed = await reviewModel.findOneAndUpdate(
      { _id: rev._id, status: { $in: [REVIEW_STATUS.RUNNING, REVIEW_STATUS.QUEUED] } },
      {
        $set: {
          status: REVIEW_STATUS.FAILED,
          progress: 100,
          currentStage: 'failed',
          errorMessage: 'Review stalled or worker restarted before completion',
          completedAt: new Date(),
          lastHeartbeatAt: new Date(),
          failureDetails: {
            code: 'STALE_EXECUTION_RECOVERY',
            message: 'Review stalled or worker restarted before completion',
            attemptsMade: nextRetry,
            permanent: false,
            failedAt: new Date(),
          },
        },
      },
      { new: true }
    );

    if (markedFailed) {
      if (rev.quotaReservation?.reserved && !rev.quotaReservation?.released) {
        const claimRelease = await reviewModel.findOneAndUpdate(
          {
            _id: rev._id,
            'quotaReservation.reserved': true,
            'quotaReservation.released': { $ne: true },
          },
          { $set: { 'quotaReservation.released': true } }
        );
        if (claimRelease) {
          await releaseQuotaFn(rev.quotaReservation).catch(() => {});
        }
      }
      await dlqFn({
        reviewId: String(rev._id),
        reason: 'STALE_EXECUTION_RECOVERY',
        attemptsMade: nextRetry,
      }).catch(() => {});
      failed += 1;
    }
  }

  return { scanned: staleReviews.length, recovered, failed };
}

export function startReviewReconciliationJob() {
  if (env.isTest || reconciliationTimer) {
    return null;
  }
  // Run short recovery check shortly after boot to recover any jobs orphaned by restart
  setTimeout(() => {
    reconcileStaleReviews().catch((err) => {
      logger.warn({ err: err.message }, 'Startup stale review reconciliation failed');
    });
  }, 5000).unref?.();

  reconciliationTimer = setInterval(() => {
    reconcileStaleReviews().catch((err) => {
      logger.warn({ err: err.message }, 'Periodic stale review reconciliation failed');
    });
  }, 120 * 1000);
  reconciliationTimer.unref?.();
  return reconciliationTimer;
}

export function stopReviewReconciliationJob() {
  if (reconciliationTimer) {
    clearInterval(reconciliationTimer);
    reconciliationTimer = null;
  }
}

export function startReviewWorker() {
  if (!env.REDIS_URL || env.isTest) {
    return null;
  }
  if (reviewWorker) {
    return reviewWorker;
  }

  workerConnection = new Redis(
    env.REDIS_URL,
    buildRedisConnectionOptions(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    })
  );
  workerConnection.on('error', (error) => {
    logger.warn({ err: error.message }, 'BullMQ review worker Redis error');
  });
  workerConnection.on('reconnecting', (delayMs) => {
    logger.warn({ delayMs }, 'BullMQ review worker Redis reconnecting');
  });

  reviewWorker = new Worker(
    REVIEW_QUEUE_NAME,
    async (job) => {
      const attempt = Number(job.attemptsMade || 0) + 1;
      const maxAttempts = Number(job.opts?.attempts || REVIEW_JOB_MAX_ATTEMPTS);
      return processReviewJobById(job.data.reviewId, {
        attempt,
        maxAttempts,
        throwOnError: true,
        jobId: String(job.id || ''),
      });
    },
    {
      connection: workerConnection,
      concurrency: 2,
    }
  );

  reviewWorker.on('error', (error) => {
    logger.warn({ err: error.message }, 'BullMQ reviewWorker runtime error');
  });

  reviewWorker.on('failed', (job, error) => {
    logger.error(
      {
        jobId: job?.id,
        reviewId: job?.data?.reviewId,
        attemptsMade: job?.attemptsMade,
        err: error.message,
      },
      'BullMQ review worker job attempt failed'
    );
  });

  logger.info('BullMQ review worker started');
  return reviewWorker;
}

export async function stopReviewWorker() {
  if (reviewWorker) {
    await reviewWorker.close();
    reviewWorker = null;
  }
  if (workerConnection) {
    await workerConnection.quit().catch(() => workerConnection.disconnect());
    workerConnection = null;
  }
}
