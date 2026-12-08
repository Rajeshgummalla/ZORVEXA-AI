import { jest } from '@jest/globals';
import JSZip from 'jszip';
import request from 'supertest';
import { USER_ROLES, VOICE_STATES } from '@devcrew/shared-types';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/utils/authTokens.js';
import { User } from '../src/modules/users/user.model.js';
import { Conversation } from '../src/modules/conversations/conversation.model.js';
import { Message } from '../src/modules/messages/message.model.js';
import { Attachment } from '../src/modules/attachments/attachment.model.js';
import {
  DAILY_USER_ASSISTANT_REQUEST_LIMIT,
  enforceAndTrackUserUsage,
  transcribeUploadedAudio,
} from '../src/modules/speech/speech.service.js';
import { parseAndStoreAttachment } from '../src/modules/attachments/attachments.service.js';
import {
  getVoiceSession,
  startVoiceSession,
  updateVoiceSession,
} from '../src/modules/voice/voice.service.js';
import { deleteUserConversation } from '../src/modules/conversations/conversations.service.js';

describe('ZORVEXA AI Assistant Routes, Auth Isolation, Voice & Attachments', () => {
  const app = createApp();
  const userAId = '507f1f77bcf86cd799439011';
  const userBId = '507f1f77bcf86cd799439022';
  const convId = '507f1f77bcf86cd799439099';
  const tokenA = signAccessToken({ sub: userAId, role: USER_ROLES.DEVELOPER });
  const tokenB = signAccessToken({ sub: userBId, role: USER_ROLES.DEVELOPER });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('assistant and conversation endpoints reject unauthenticated requests with 401', async () => {
    const endpoints = [
      ['get', '/api/v1/conversations'],
      ['post', '/api/v1/conversations'],
      ['post', '/api/v1/assistant/chat'],
      ['post', '/api/v1/assistant/stream'],
      ['post', '/api/v1/assistant/transcribe'],
      ['post', '/api/v1/assistant/speech'],
      ['post', '/api/v1/assistant/voice-session'],
      ['post', '/api/v1/assistant/realtime-session'],
      ['post', '/api/v1/assistant/tool-call'],
      ['post', '/api/v1/assistant/attachments'],
    ];

    for (const [method, path] of endpoints) {
      const res = await request(app)[method](path);
      expect(res.status).toBe(401);
    }
  });

  test('conversation lookup enforces user-level authorization and cascades deletion cleanly', async () => {
    jest.spyOn(User, 'findById').mockImplementation(async (id) => ({
      _id: id,
      email: 'dev@zorvexa.ai',
      name: 'Dev User',
      role: USER_ROLES.DEVELOPER,
      isActive: true,
    }));

    const findOneSpy = jest.spyOn(Conversation, 'findOne').mockImplementation(async (query) => {
      if (String(query._id) === convId && String(query.userId) === userAId) {
        return { _id: convId, userId: userAId, title: 'Auth Audit' };
      }
      return null;
    });

    const msgDelSpy = jest.spyOn(Message, 'deleteMany').mockResolvedValue({ deletedCount: 2 });
    const attDelSpy = jest.spyOn(Attachment, 'deleteMany').mockResolvedValue({ deletedCount: 1 });
    const convDelSpy = jest.spyOn(Conversation, 'deleteOne').mockResolvedValue({ deletedCount: 1 });

    // User B cannot delete User A's conversation
    const forbiddenRes = await request(app)
      .delete(`/api/v1/conversations/${convId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(forbiddenRes.status).toBe(404);

    // User A can delete their own conversation and cascade messages/attachments
    const deleted = await deleteUserConversation(userAId, convId);
    expect(deleted.deletedId).toBe(convId);
    expect(findOneSpy).toHaveBeenCalled();
    expect(msgDelSpy).toHaveBeenCalledWith({ conversationId: convId, userId: userAId });
    expect(attDelSpy).toHaveBeenCalledWith({ conversationId: convId, userId: userAId });
    expect(convDelSpy).toHaveBeenCalledWith({ _id: convId, userId: userAId });
  });

  test('voice session state transitions, interruption, and user isolation work accurately', async () => {
    const session = await startVoiceSession(userAId, { conversationId: convId, language: 'en' });
    expect(session.state).toBe(VOICE_STATES.LISTENING);

    const turnStarted = await updateVoiceSession(userAId, session.sessionId, { action: 'start_turn' });
    expect(turnStarted.state).toBe(VOICE_STATES.THINKING);
    expect(turnStarted.turnCount).toBe(1);

    const interrupted = await updateVoiceSession(userAId, session.sessionId, { action: 'interrupt' });
    expect(interrupted.state).toBe(VOICE_STATES.LISTENING);
    expect(interrupted.interruptedCount).toBe(1);
    expect(interrupted.activeTurnId).toBeNull();

    await expect(getVoiceSession(userBId, session.sessionId)).rejects.toMatchObject({
      statusCode: 404,
      code: 'VOICE_SESSION_NOT_FOUND',
    });

    const ended = await updateVoiceSession(userAId, session.sessionId, { action: 'end' });
    expect(ended.state).toBe(VOICE_STATES.IDLE);
  });

  test('attachment parser validates extensions, blocks zip traversal, and extracts safe code files', async () => {
    await expect(
      parseAndStoreAttachment(userAId, {
        originalname: 'malware.exe',
        mimetype: 'application/octet-stream',
        buffer: Buffer.from('MZ'),
      })
    ).rejects.toMatchObject({ statusCode: 415, code: 'UNSUPPORTED_FILE_TYPE' });

    const createSpy = jest.spyOn(Attachment, 'create').mockImplementation(async (doc) => ({
      ...doc,
      _id: '507f1f77bcf86cd799439055',
      toJSON() {
        return { ...doc, id: '507f1f77bcf86cd799439055' };
      },
    }));

    const zip = new JSZip();
    zip.file('../../etc/passwd', 'root:x:0:0');
    zip.file('src/app.py', 'def greet():\n    return "hi"\n');
    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });

    const saved = await parseAndStoreAttachment(userAId, {
      originalname: 'repo-bundle.zip',
      mimetype: 'application/zip',
      buffer: zipBuffer,
    });

    expect(createSpy).toHaveBeenCalled();
    expect(saved.extractedFiles).toHaveLength(1);
    expect(saved.extractedFiles[0].path).toBe('src/app.py');
    expect(saved.extractedFiles[0].language).toBe('python');
  });

  test('speech validation rejects empty or unsupported audio and tracks per-user usage quota', async () => {
    await expect(
      transcribeUploadedAudio(userAId, { buffer: Buffer.from('tiny'), mimetype: 'audio/webm' })
    ).rejects.toMatchObject({ statusCode: 400, code: 'EMPTY_AUDIO' });

    await expect(
      transcribeUploadedAudio(userAId, { buffer: Buffer.alloc(128, 1), mimetype: 'text/plain' })
    ).rejects.toMatchObject({ statusCode: 415, code: 'UNSUPPORTED_AUDIO_FORMAT' });

    const quotaUserId = '507f1f77bcf86cd799439088';
    await enforceAndTrackUserUsage(quotaUserId, { requests: DAILY_USER_ASSISTANT_REQUEST_LIMIT });
    await expect(enforceAndTrackUserUsage(quotaUserId, { requests: 1 })).rejects.toMatchObject({
      statusCode: 429,
      code: 'USAGE_LIMIT_EXCEEDED',
    });
  });

  test('zip parser blocks symlink entries and null-byte zip-slip paths cleanly', async () => {
    const zip = new JSZip();
    zip.file('src/valid.js', 'export const ok = true;\n');
    zip.file('src/\0evil.js', 'bad');
    zip.file('evil_link.js', '/etc/passwd', { unixPermissions: 0o120777 });
    const zipBuf = await zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });

    jest.spyOn(Attachment, 'create').mockImplementation(async (doc) => ({
      ...doc,
      _id: '507f1f77bcf86cd799439055',
      toJSON() {
        return { id: String(this._id), extractedFiles: this.extractedFiles };
      },
    }));

    const saved = await parseAndStoreAttachment(userAId, {
      originalname: 'safe-check.zip',
      mimetype: 'application/zip',
      buffer: zipBuf,
    });

    expect(saved.extractedFiles).toHaveLength(1);
    expect(saved.extractedFiles[0].path).toBe('src/valid.js');
  });
});
