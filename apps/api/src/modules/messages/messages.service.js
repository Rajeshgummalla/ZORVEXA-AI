import { Message } from './message.model.js';
import { Conversation } from '../conversations/conversation.model.js';
import { summarizeAiHistory } from '../../integrations/aiEngine.client.js';
import { getEffectiveEntitlements } from '../subscriptions/usage.service.js';
import { AppError } from '../../utils/appError.js';

const MAX_RECENT_HISTORY = 12;

export async function getConversationMessages(userId, conversationId, { limit = 50, before } = {}) {
  const conv = await Conversation.findOne({ _id: conversationId, userId });
  if (!conv) {
    throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
  }

  let effectiveLimit = limit;
  try {
    const entitlements = await getEffectiveEntitlements(userId);
    const planLimit = Number(entitlements.usageLimits?.conversationHistoryLimit ?? -1);
    if (planLimit > 0) {
      effectiveLimit = Math.min(limit, planLimit);
    }
  } catch {
    // Non-fatal fallback
  }

  const filter = { conversationId, userId };
  if (before) {
    filter.createdAt = { $lt: new Date(before) };
  }

  const docs = await Message.find(filter)
    .sort({ createdAt: -1 })
    .limit(effectiveLimit);

  return docs.reverse().map((m) => m.toJSON());
}

/**
 * Retrieve a bounded conversation window plus rolling summary so unlimited history
 * is never sent to the LLM. Automatically compacts older turns every 12 messages.
 */
export async function buildBoundedConversationMemory(userId, conversation) {
  const allRecent = await Message.find({ conversationId: conversation._id, userId })
    .sort({ createdAt: -1 })
    .limit(MAX_RECENT_HISTORY + 12);

  const chronological = allRecent.reverse();
  let summary = conversation.summary || '';

  if (chronological.length > MAX_RECENT_HISTORY) {
    const olderSlice = chronological.slice(0, chronological.length - MAX_RECENT_HISTORY);
    try {
      const sumRes = await summarizeAiHistory({
        previous_summary: summary,
        messages: olderSlice.map((m) => ({
          role: m.role,
          content: m.content.slice(0, 1200),
          input_type: m.inputType || 'text',
        })),
      });
      if (sumRes?.summary) {
        summary = sumRes.summary;
        conversation.summary = summary;
        conversation.summarizedUpToCount = conversation.messageCount || chronological.length;
        await conversation.save();
      }
    } catch {
      // Non-fatal fallback: retain previous summary if summarizer is briefly unavailable
    }
  }

  const recentWindow = chronological.slice(-MAX_RECENT_HISTORY).map((m) => ({
    role: m.role,
    content: m.content,
    input_type: m.inputType || 'text',
  }));

  return { summary, recentWindow };
}

export async function createMessageRecord({
  conversationId,
  userId,
  role,
  content,
  attachments = [],
  inputType = 'text',
  intent = '',
  agentsInvolved = [],
  agentExecutionId = null,
  structuredOutput = null,
  tokenUsage = null,
  latencyMs = 0,
}) {
  const doc = await Message.create({
    conversationId,
    userId,
    role,
    content,
    attachments,
    inputType,
    intent,
    agentsInvolved,
    agentExecutionId,
    structuredOutput,
    tokenUsage: {
      promptTokens: tokenUsage?.prompt_tokens || tokenUsage?.promptTokens || 0,
      completionTokens: tokenUsage?.completion_tokens || tokenUsage?.completionTokens || 0,
      totalTokens: tokenUsage?.total_tokens || tokenUsage?.totalTokens || 0,
    },
    latencyMs,
  });
  return doc.toJSON();
}
