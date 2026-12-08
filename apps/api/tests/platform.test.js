import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  decryptSecret,
  encryptSecret,
  signOAuthState,
  verifyGitHubWebhookSignature,
  verifyOAuthState,
} from '../src/utils/crypto.js';
import { parseGitHubRepoInput } from '../src/integrations/github.client.js';
import { generateReviewReportPdf } from '../src/modules/reviews/report.pdf.js';

describe('Crypto, GitHub Parsing, PDF & Protected Platform Routes', () => {
  const app = createApp();

  test('encryptSecret and decryptSecret round-trip repository tokens via AES-256-GCM', () => {
    const token = 'ghp_exampleTokenValue1234567890';
    const encrypted = encryptSecret(token);

    expect(encrypted).not.toContain(token);
    expect(encrypted.split(':')).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(token);
  });

  test('verifyGitHubWebhookSignature validates HMAC-SHA256 signatures', () => {
    const secret = 'webhook-secret-123';
    const payload = JSON.stringify({ action: 'opened' });
    const sig = `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`;

    expect(verifyGitHubWebhookSignature(payload, sig, secret)).toBe(true);
    expect(verifyGitHubWebhookSignature(payload, 'sha256=deadbeef', secret)).toBe(false);
  });

  test('parseGitHubRepoInput accepts owner/repo and GitHub URLs', () => {
    expect(parseGitHubRepoInput('octocat/Hello-World')).toMatchObject({
      owner: 'octocat',
      name: 'Hello-World',
      fullName: 'octocat/Hello-World',
    });

    expect(parseGitHubRepoInput('https://github.com/vercel/next.js.git')).toMatchObject({
      owner: 'vercel',
      name: 'next.js',
      fullName: 'vercel/next.js',
    });

    expect(() => parseGitHubRepoInput('invalid-repo')).toThrow();
  });

  test('generateReviewReportPdf produces a valid PDF binary', async () => {
    const buffer = await generateReviewReportPdf({
      repository: 'acme/api',
      branch: 'main',
      reviewType: 'full',
      analysisMode: 'deterministic_static_analysis',
      generatedAt: new Date().toISOString(),
      executiveSummary: 'Summary text',
      stats: { filesAnalyzed: 1, totalLines: 10, totalFindings: 1, critical: 1 },
      recommendations: ['Rotate secret immediately'],
      findings: [
        {
          title: 'Hardcoded secret',
          severity: 'critical',
          filePath: 'src/config.js',
          startLine: 4,
          endLine: 4,
          agentName: 'security',
          confidence: 0.9,
          explanation: 'Secret exposed in source.',
          suggestedFix: 'Move to env var.',
        },
      ],
    });

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });

  test('protected Phase 3-9 routes reject unauthenticated requests with 401', async () => {
    const endpoints = [
      ['get', '/api/v1/projects'],
      ['get', '/api/v1/repositories'],
      ['get', '/api/v1/github/status'],
      ['get', '/api/v1/github/repos'],
      ['get', '/api/v1/reviews'],
      ['get', '/api/v1/agents'],
      ['get', '/api/v1/builder'],
      ['post', '/api/v1/builder/converse'],
      ['post', '/api/v1/builder/stream'],
      ['post', '/api/v1/builder/507f1f77bcf86cd799439011/verify'],
      ['get', '/api/v1/dashboard/stats'],
    ];

    for (const [method, path] of endpoints) {
      const res = await request(app)[method](path);
      expect(res.status).toBe(401);
    }
  });

  test('signOAuthState and verifyOAuthState validate HMAC state and reject tampering', () => {
    const state = signOAuthState({ intent: 'login' }, 'secret-key', 60000);
    const parsed = verifyOAuthState(state, 'secret-key');
    expect(parsed).toMatchObject({ intent: 'login' });

    expect(verifyOAuthState(`${state}tampered`, 'secret-key')).toBeNull();
    expect(verifyOAuthState(state, 'wrong-secret')).toBeNull();
  });

  test('GET /api/v1/github/oauth/config returns public OAuth 2.0 config status', async () => {
    const res = await request(app).get('/api/v1/github/oauth/config');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.data.configured).toBe('boolean');
    expect(res.body.data.callbackUrl).toContain('/api/v1/github/oauth/callback');
  });
});
