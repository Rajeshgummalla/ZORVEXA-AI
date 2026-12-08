import crypto from 'node:crypto';
import { extname } from 'node:path';
import { PLAN_TIERS, USAGE_FEATURES } from '@devcrew/shared-types';
import { fetchRepoSnapshotFiles } from '../../integrations/github.client.js';
import {
  createAiRealtimeSession,
  executeAiAssistantToolCall,
  openAiAssistantStream,
  orchestrateAiAssistant,
} from '../../integrations/aiEngine.client.js';
import { getRedisClient } from '../../config/redis.js';
import { User } from '../users/user.model.js';
import { Project } from '../projects/project.model.js';
import { Review } from '../reviews/review.model.js';
import { Repository } from '../repositories/repository.model.js';
import { assertOrgMembership } from '../organizations/organizations.service.js';
import { createReview } from '../reviews/reviews.service.js';
import {
  createConversation,
  deriveConversationTitle,
  getUserConversationOrThrow,
} from '../conversations/conversations.service.js';
import {
  buildBoundedConversationMemory,
  createMessageRecord,
} from '../messages/messages.service.js';
import { Message } from '../messages/message.model.js';
import {
  getUserAttachmentsByIds,
  inferLanguageFromExtension,
} from '../attachments/attachments.service.js';
import { Attachment } from '../attachments/attachment.model.js';
import {
  assertFeatureAccess,
  releaseUsageQuota,
  reserveUsageQuota,
} from '../subscriptions/usage.service.js';
import { decryptSecret } from '../../utils/crypto.js';
import { AppError } from '../../utils/appError.js';
import { logger } from '../../utils/logger.js';

const REPO_SNAPSHOT_CACHE_TTL_SECONDS = 300;

async function resolveRepositoryFiles(user, repository, requestedBranch) {
  if (!repository) {
    return { repositoryName: '', branch: 'main', files: [] };
  }

  await assertOrgMembership(repository.organizationId, user);
  const branch = requestedBranch || repository.defaultBranch || 'main';
  const cacheKey = `zorvexa:repo_ctx:${repository._id}:${branch}`;
  const redis = getRedisClient();

  if (redis) {
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        return {
          repositoryName: repository.fullName,
          branch,
          files: JSON.parse(cached),
        };
      }
    } catch {
      // Cache miss or parse issue is non-fatal
    }
  }

  let token = repository.encryptedToken ? decryptSecret(repository.encryptedToken) : '';
  if (!token) {
    const userDoc = await User.findById(user.id).select('+githubConnection.encryptedAccessToken');
    if (userDoc?.githubConnection?.encryptedAccessToken) {
      token = decryptSecret(userDoc.githubConnection.encryptedAccessToken);
    }
  }

  let snapshot = [];
  try {
    snapshot = await fetchRepoSnapshotFiles(repository.fullName, branch, token, 20);
  } catch (err) {
    logger.warn({ repo: repository.fullName, err: err.message }, 'Unable to fetch live GitHub snapshot for assistant');
  }

  const files = snapshot.map((f) => ({
    path: f.path,
    content: f.content,
    language: inferLanguageFromExtension(extname(f.path)),
    source: 'repository',
  }));

  if (redis && files.length > 0) {
    try {
      await redis.set(cacheKey, JSON.stringify(files), 'EX', REPO_SNAPSHOT_CACHE_TTL_SECONDS);
    } catch {
      // Non-fatal
    }
  }

  return { repositoryName: repository.fullName, branch, files };
}

async function prepareAssistantContext(user, input, { idempotencyKey = null } = {}) {
  if (input.voiceMode || input.inputType === 'voice') {
    await assertFeatureAccess(user.id, 'voiceAi', {
      featureLabel: 'Voice AI Assistant',
      requiredPlan: PLAN_TIERS.PRO,
    });
  }

  const reservation = await reserveUsageQuota(user.id, USAGE_FEATURES.AI_MESSAGES, {
    idempotencyKey,
    requiredPlan: PLAN_TIERS.PRO,
  });

  try {
    let conversation;
    if (input.conversationId) {
      conversation = await getUserConversationOrThrow(user.id, input.conversationId);
    } else {
      const created = await createConversation(user, {
        title: deriveConversationTitle(input.message),
        mode: input.voiceMode ? 'voice' : 'text',
        repositoryId: input.repositoryId || null,
      });
      conversation = await getUserConversationOrThrow(user.id, created.id);
    }

    let activeRepo = null;
    if (input.repositoryId) {
      activeRepo = await Repository.findById(input.repositoryId).select('+encryptedToken');
      if (!activeRepo) {
        throw new AppError('Repository not found', 404, 'REPO_NOT_FOUND');
      }
      if (String(conversation.repositoryId?._id || '') !== String(activeRepo._id)) {
        conversation.repositoryId = activeRepo._id;
      }
    } else if (conversation.repositoryId) {
      activeRepo = await Repository.findById(conversation.repositoryId._id || conversation.repositoryId).select(
        '+encryptedToken'
      );
    }

    const [repoCtx, attachmentDocs, memory] = await Promise.all([
      resolveRepositoryFiles(user, activeRepo, input.branch),
      getUserAttachmentsByIds(user.id, input.attachmentIds),
      buildBoundedConversationMemory(user.id, conversation),
    ]);

    if (attachmentDocs.length > 0) {
      await Attachment.updateMany(
        { _id: { $in: attachmentDocs.map((a) => a.id) }, userId: user.id },
        { $set: { conversationId: conversation._id } }
      );
    }

    const attachmentFiles = attachmentDocs.flatMap((att) =>
      (att.extractedFiles || []).map((ef) => ({
        path: ef.path,
        content: ef.content,
        language: ef.language || 'text',
        source: 'attachment',
      }))
    );

    const messageAttachments = attachmentDocs.map((att) => ({
      attachmentId: att.id,
      filename: att.filename,
      mimeType: att.mimeType,
      size: att.size,
      fileCount: att.extractedFiles?.length || 1,
    }));

    const combinedFiles = [...attachmentFiles, ...repoCtx.files].slice(0, 50);

    let projectStatus = {};
    try {
      const orgFilter = conversation.organizationId ? { organizationId: conversation.organizationId } : {};
      const [projectCount, repositoryCount, reviewCount] = await Promise.all([
        Project.countDocuments(orgFilter),
        Repository.countDocuments(orgFilter),
        Review.countDocuments(orgFilter),
      ]);
      projectStatus = {
        projectCount,
        repositoryCount,
        reviewCount,
        activeRepository: repoCtx.repositoryName || '',
        activeBranch: repoCtx.branch || 'main',
      };
    } catch {
      // Non-fatal in test mode without DB connection
    }

    return {
      reservation,
      conversation,
      activeRepo,
      repositoryName: repoCtx.repositoryName,
      branch: repoCtx.branch,
      combinedFiles,
      messageAttachments,
      memory,
      projectStatus,
    };
  } catch (err) {
    await releaseUsageQuota(reservation);
    throw err;
  }
}

async function persistAssistantCompletion({
  user,
  conversation,
  activeRepo,
  userMessageDoc,
  aiResult,
  inputType,
  confirmAction,
  triggerFormalReview,
}) {
  const execId = crypto.randomUUID();
  let linkedReview = null;

  if (
    activeRepo &&
    confirmAction &&
    triggerFormalReview &&
    ['security_analysis', 'code_review', 'performance_optimization', 'multi_agent_execution'].includes(
      aiResult.intent
    )
  ) {
    try {
      linkedReview = await createReview(user, {
        repositoryId: String(activeRepo._id),
        reviewType: aiResult.recommended_review_type || 'full',
        branch: activeRepo.defaultBranch || 'main',
        customInstructions: userMessageDoc.content.slice(0, 1500),
      });
    } catch (err) {
      logger.warn({ err: err.message }, 'Formal review trigger skipped');
    }
  }

  const assistantMsg = await createMessageRecord({
    conversationId: conversation._id,
    userId: user.id,
    role: 'assistant',
    content: aiResult.assistant_reply,
    inputType: inputType === 'voice' ? 'voice' : 'text',
    intent: aiResult.intent,
    agentsInvolved: aiResult.agents_involved || [],
    agentExecutionId: execId,
    structuredOutput: {
      requiresConfirmation: Boolean(aiResult.requires_confirmation),
      confirmationPrompt: aiResult.confirmation_prompt || '',
      recommendedReviewType: aiResult.recommended_review_type || 'full',
      detectedLanguage: aiResult.detected_language || conversation.preferredLanguage || 'en',
      toolsExecuted: aiResult.tools_executed || [],
      agentActivities: aiResult.agent_activities || [],
      findings: aiResult.findings || [],
      summaryStats: aiResult.summary_stats || {},
      providerMode: aiResult.provider_mode || 'deterministic',
      linkedReviewId: linkedReview?.id || null,
    },
    tokenUsage: aiResult.token_usage,
    latencyMs: aiResult.latency_ms || 0,
  });

  if (!conversation.title || conversation.title === 'New ZORVEXA Chat') {
    conversation.title = deriveConversationTitle(userMessageDoc.content);
  }
  if (aiResult.updated_summary) {
    conversation.summary = aiResult.updated_summary.slice(0, 3800);
  }
  conversation.lastIntent = aiResult.intent || conversation.lastIntent;
  conversation.messageCount = (conversation.messageCount || 0) + 2;
  conversation.tokenUsage = {
    promptTokens: (conversation.tokenUsage?.promptTokens || 0) + (aiResult.token_usage?.prompt_tokens || 0),
    completionTokens:
      (conversation.tokenUsage?.completionTokens || 0) + (aiResult.token_usage?.completion_tokens || 0),
    totalTokens: (conversation.tokenUsage?.totalTokens || 0) + (aiResult.token_usage?.total_tokens || 0),
  };
  await conversation.save();

  return {
    conversation: conversation.toJSON(),
    userMessage: userMessageDoc,
    assistantMessage: assistantMsg,
    linkedReview,
  };
}

export async function runAssistantTurn(
  user,
  input,
  { signal, skipUserInsert = false, existingUserMessage = null, idempotencyKey = null } = {}
) {
  const ctx = await prepareAssistantContext(user, input, { idempotencyKey });

  try {
    const userMessageDoc =
      skipUserInsert && existingUserMessage
        ? existingUserMessage
        : await createMessageRecord({
            conversationId: ctx.conversation._id,
            userId: user.id,
            role: 'user',
            content: input.message,
            attachments: ctx.messageAttachments,
            inputType:
              ctx.messageAttachments.length > 0 && input.inputType === 'text'
                ? 'attachment'
                : input.inputType,
          });

    const aiResult = await orchestrateAiAssistant(
      {
        conversation_id: String(ctx.conversation._id),
        message: input.message,
        history: ctx.memory.recentWindow,
        conversation_summary: ctx.memory.summary,
        repository_name: ctx.repositoryName,
        branch: ctx.branch,
        files: ctx.combinedFiles,
        confirm_action: Boolean(input.confirmAction),
        voice_mode: Boolean(input.voiceMode),
        language: input.language || ctx.conversation.preferredLanguage || 'auto',
        project_status: ctx.projectStatus || {},
      },
      { signal }
    );

    return persistAssistantCompletion({
      user,
      conversation: ctx.conversation,
      activeRepo: ctx.activeRepo,
      userMessageDoc,
      aiResult,
      inputType: input.inputType,
      confirmAction: input.confirmAction,
      triggerFormalReview: input.triggerFormalReview,
    });
  } catch (err) {
    await releaseUsageQuota(ctx.reservation);
    throw err;
  }
}

export async function streamAssistantTurn(user, input, req, res) {
  const controller = new AbortController();
  let clientClosed = false;

  req.on('close', () => {
    clientClosed = true;
    controller.abort();
  });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const writeEvent = (event, data) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  let reservation = null;
  let completed = false;
  try {
    const idempotencyKey = req.get('x-idempotency-key') || null;
    const ctx = await prepareAssistantContext(user, input, { idempotencyKey });
    reservation = ctx.reservation;

    const userMessageDoc = await createMessageRecord({
      conversationId: ctx.conversation._id,
      userId: user.id,
      role: 'user',
      content: input.message,
      attachments: ctx.messageAttachments,
      inputType: ctx.messageAttachments.length > 0 && input.inputType === 'text' ? 'attachment' : input.inputType,
    });

    writeEvent('session', {
      conversation: ctx.conversation.toJSON(),
      userMessage: userMessageDoc,
    });

    const stream = await openAiAssistantStream(
      {
        conversation_id: String(ctx.conversation._id),
        message: input.message,
        history: ctx.memory.recentWindow,
        conversation_summary: ctx.memory.summary,
        repository_name: ctx.repositoryName,
        branch: ctx.branch,
        files: ctx.combinedFiles,
        confirm_action: Boolean(input.confirmAction),
        voice_mode: Boolean(input.voiceMode),
        language: input.language || ctx.conversation.preferredLanguage || 'auto',
        project_status: ctx.projectStatus || {},
      },
      { signal: controller.signal }
    );

    let buffer = '';
    let finalPayload = null;

    await new Promise((resolve, reject) => {
      stream.on('data', (chunk) => {
        if (clientClosed) return;
        buffer += chunk.toString('utf8');
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          const dataLines = [];
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) continue;
          const rawJson = dataLines.join('\n');
          try {
            const parsed = JSON.parse(rawJson);
            if (eventName === 'done') {
              finalPayload = parsed;
            } else {
              writeEvent(eventName, parsed);
            }
          } catch {
            // Skip malformed SSE frame
          }
        }
      });

      stream.on('end', resolve);
      stream.on('error', reject);
    });

    if (clientClosed) {
      await releaseUsageQuota(reservation);
      return;
    }

    if (finalPayload) {
      const saved = await persistAssistantCompletion({
        user,
        conversation: ctx.conversation,
        activeRepo: ctx.activeRepo,
        userMessageDoc,
        aiResult: finalPayload,
        inputType: input.inputType,
        confirmAction: input.confirmAction,
        triggerFormalReview: input.triggerFormalReview,
      });
      completed = true;
      writeEvent('done', saved);
    } else {
      await releaseUsageQuota(reservation);
      writeEvent('error', { message: 'Assistant stream ended unexpectedly without final result' });
    }
  } catch (error) {
    if (!completed) {
      await releaseUsageQuota(reservation);
    }
    if (!clientClosed) {
      const message = error.response?.data?.detail || error.message || 'Assistant stream failed';
      writeEvent('error', {
        statusCode: error.statusCode || 500,
        code: error.code || 'STREAM_ERROR',
        message,
        details: error.details || null,
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}

export async function editMessageAndRegenerate(user, messageId, newContent) {
  const userMsg = await Message.findOne({ _id: messageId, userId: user.id, role: 'user' });
  if (!userMsg) {
    throw new AppError('User message not found or cannot be edited', 404, 'MESSAGE_NOT_FOUND');
  }

  userMsg.content = newContent;
  userMsg.editedAt = new Date();
  await userMsg.save();

  await Message.deleteMany({
    conversationId: userMsg.conversationId,
    userId: user.id,
    createdAt: { $gt: userMsg.createdAt },
  });

  return runAssistantTurn(
    user,
    {
      conversationId: String(userMsg.conversationId),
      message: newContent,
      inputType: userMsg.inputType || 'text',
      attachmentIds: (userMsg.attachments || []).map((a) => String(a.attachmentId)).filter(Boolean),
    },
    {
      skipUserInsert: true,
      existingUserMessage: userMsg.toJSON(),
    }
  );
}

export async function regenerateConversationLastResponse(user, conversationId) {
  const conversation = await getUserConversationOrThrow(user.id, conversationId);
  const lastUserMsg = await Message.findOne({
    conversationId: conversation._id,
    userId: user.id,
    role: 'user',
  }).sort({ createdAt: -1 });

  if (!lastUserMsg) {
    throw new AppError('No user message found to regenerate response for', 400, 'NOTHING_TO_REGENERATE');
  }

  await Message.deleteMany({
    conversationId: conversation._id,
    userId: user.id,
    createdAt: { $gt: lastUserMsg.createdAt },
  });

  return runAssistantTurn(
    user,
    {
      conversationId: String(conversation._id),
      message: lastUserMsg.content,
      inputType: lastUserMsg.inputType || 'text',
      attachmentIds: (lastUserMsg.attachments || []).map((a) => String(a.attachmentId)).filter(Boolean),
    },
    {
      skipUserInsert: true,
      existingUserMessage: lastUserMsg.toJSON(),
    }
  );
}

export async function initiateRealtimeVoiceSession(user, input = {}, { idempotencyKey = null } = {}) {
  await assertFeatureAccess(user.id, 'voiceAi', {
    featureLabel: 'Realtime Voice AI',
    requiredPlan: PLAN_TIERS.PRO,
  });
  const reservation = await reserveUsageQuota(user.id, USAGE_FEATURES.VOICE_AI, {
    idempotencyKey,
    requiredPlan: PLAN_TIERS.PRO,
  });

  try {
    let repositoryName = '';

    if (input.repositoryId) {
      const repo = await Repository.findById(input.repositoryId);
      if (!repo) {
        throw new AppError('Repository not found', 404, 'REPO_NOT_FOUND');
      }
      await assertOrgMembership(repo.organizationId, user);
      repositoryName = repo.fullName;
    } else if (input.conversationId) {
      const conv = await getUserConversationOrThrow(user.id, input.conversationId);
      repositoryName = conv.repositoryId?.fullName || '';
    }

    return await createAiRealtimeSession({
      conversation_id: input.conversationId ? String(input.conversationId) : '',
      voice: input.voice || 'alloy',
      language: input.language || 'auto',
      repository_name: repositoryName,
    });
  } catch (err) {
    await releaseUsageQuota(reservation);
    throw err;
  }
}

export async function executeBackendToolCall(user, input, { idempotencyKey = null } = {}) {
  const ctx = await prepareAssistantContext(
    user,
    {
      conversationId: input.conversationId || undefined,
      message: `Tool ${input.toolName}`,
      repositoryId: input.repositoryId || null,
      attachmentIds: input.attachmentIds || [],
      voiceMode: true,
      language: input.language || 'auto',
    },
    { idempotencyKey }
  );

  try {
    return await executeAiAssistantToolCall({
      tool_name: input.toolName,
      arguments: input.arguments || {},
      conversation_id: String(ctx.conversation._id),
      repository_name: ctx.repositoryName,
      branch: ctx.branch,
      files: ctx.combinedFiles,
      project_status: ctx.projectStatus || {},
      language: input.language || ctx.conversation.preferredLanguage || 'auto',
    });
  } catch (err) {
    await releaseUsageQuota(ctx.reservation);
    throw err;
  }
}
