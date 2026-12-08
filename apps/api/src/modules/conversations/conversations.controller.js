import {
  createConversation,
  deleteUserConversation,
  getUserConversationOrThrow,
  listUserConversations,
  updateUserConversation,
} from './conversations.service.js';
import { getConversationMessages } from '../messages/messages.service.js';
import { successResponse } from '../../utils/apiResponse.js';

export async function createConversationController(req, res, next) {
  try {
    const conversation = await createConversation(req.user, req.body);
    return successResponse(res, {
      statusCode: 201,
      message: 'Conversation created',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
}

export async function listConversationsController(req, res, next) {
  try {
    const conversations = await listUserConversations(req.user.id, req.query);
    return successResponse(res, {
      statusCode: 200,
      message: 'Conversations retrieved',
      data: { conversations },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getConversationController(req, res, next) {
  try {
    const doc = await getUserConversationOrThrow(req.user.id, req.params.id);
    const messages = await getConversationMessages(req.user.id, doc._id, { limit: 60 });
    return successResponse(res, {
      statusCode: 200,
      message: 'Conversation retrieved',
      data: { conversation: doc.toJSON(), messages },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateConversationController(req, res, next) {
  try {
    const conversation = await updateUserConversation(req.user, req.params.id, req.body);
    return successResponse(res, {
      statusCode: 200,
      message: 'Conversation updated',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteConversationController(req, res, next) {
  try {
    const result = await deleteUserConversation(req.user.id, req.params.id);
    return successResponse(res, {
      statusCode: 200,
      message: 'Conversation deleted',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
