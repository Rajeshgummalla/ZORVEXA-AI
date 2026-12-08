import { Conversation } from './conversation.model.js';
import { Message } from '../messages/message.model.js';
import { Attachment } from '../attachments/attachment.model.js';
import { Repository } from '../repositories/repository.model.js';
import { assertOrgMembership, ensureDefaultOrganization } from '../organizations/organizations.service.js';
import { AppError } from '../../utils/appError.js';

export function deriveConversationTitle(text) {
  const cleaned = String(text || '')
    .replace(/[`*_#\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'New ZORVEXA Chat';
  return cleaned.length > 56 ? `${cleaned.slice(0, 53)}...` : cleaned;
}

export async function createConversation(user, input = {}) {
  let organizationId = null;
  let repositoryId = null;

  if (input.repositoryId) {
    const repo = await Repository.findById(input.repositoryId);
    if (!repo) {
      throw new AppError('Repository not found', 404, 'REPO_NOT_FOUND');
    }
    await assertOrgMembership(repo.organizationId, user);
    organizationId = repo.organizationId;
    repositoryId = repo._id;
  } else {
    const org = await ensureDefaultOrganization(user);
    organizationId = org._id;
  }

  const doc = await Conversation.create({
    userId: user.id,
    organizationId,
    repositoryId,
    title: input.title || 'New ZORVEXA Chat',
    mode: input.mode || 'text',
    preferredLanguage: input.preferredLanguage || 'auto',
    preferredVoice: input.preferredVoice || 'alloy',
  });

  return doc.toJSON();
}

export async function listUserConversations(userId, query = {}) {
  const { q = '', mode, limit = 30 } = query;
  const filter = { userId };
  if (mode) {
    filter.mode = mode;
  }
  if (q && q.trim()) {
    const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.title = { $regex: escaped, $options: 'i' };
  }

  const docs = await Conversation.find(filter)
    .populate('repositoryId', 'name fullName defaultBranch')
    .sort({ updatedAt: -1 })
    .limit(limit);

  return docs.map((d) => d.toJSON());
}

export async function getUserConversationOrThrow(userId, conversationId) {
  const doc = await Conversation.findOne({ _id: conversationId, userId }).populate(
    'repositoryId',
    'name fullName defaultBranch organizationId encryptedToken'
  );
  if (!doc) {
    throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
  }
  return doc;
}

export async function updateUserConversation(user, conversationId, patch = {}) {
  const doc = await Conversation.findOne({ _id: conversationId, userId: user.id });
  if (!doc) {
    throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
  }

  if (patch.title !== undefined) {
    doc.title = patch.title;
  }
  if (patch.mode !== undefined) {
    doc.mode = patch.mode;
  }
  if (patch.preferredLanguage !== undefined) {
    doc.preferredLanguage = patch.preferredLanguage;
  }
  if (patch.preferredVoice !== undefined) {
    doc.preferredVoice = patch.preferredVoice;
  }
  if (patch.repositoryId !== undefined) {
    if (patch.repositoryId === null) {
      doc.repositoryId = null;
    } else {
      const repo = await Repository.findById(patch.repositoryId);
      if (!repo) {
        throw new AppError('Repository not found', 404, 'REPO_NOT_FOUND');
      }
      await assertOrgMembership(repo.organizationId, user);
      doc.repositoryId = repo._id;
      doc.organizationId = repo.organizationId;
    }
  }

  await doc.save();
  const populated = await getUserConversationOrThrow(user.id, doc._id);
  return populated.toJSON();
}

export async function deleteUserConversation(userId, conversationId) {
  const doc = await Conversation.findOne({ _id: conversationId, userId });
  if (!doc) {
    throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
  }

  await Promise.all([
    Message.deleteMany({ conversationId: doc._id, userId }),
    Attachment.deleteMany({ conversationId: doc._id, userId }),
    Conversation.deleteOne({ _id: doc._id, userId }),
  ]);

  return { deletedId: String(doc._id) };
}
