import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from './appError.js';

function getAesKey() {
  const raw = (env.ENCRYPTION_KEY || '').trim();
  if (!raw && env.isProduction) {
    throw new AppError(
      'ENCRYPTION_KEY must be configured in production environments',
      500,
      'ENCRYPTION_KEY_MISSING'
    );
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw || 'devcrew-fallback-dev-key').digest();
}

/**
 * Encrypt sensitive repository credentials using AES-256-GCM.
 */
export function encryptSecret(plaintext) {
  if (!plaintext) {
    return '';
  }
  const key = getAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt AES-256-GCM ciphertext produced by encryptSecret.
 */
export function decryptSecret(ciphertext) {
  if (!ciphertext) {
    return '';
  }
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format');
  }

  const [ivHex, authTagHex, dataHex] = parts;
  const key = getAesKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Verify GitHub HMAC-SHA256 webhook signature (X-Hub-Signature-256).
 */
export function verifyGitHubWebhookSignature(rawBody, signatureHeader, secret = env.GITHUB_WEBHOOK_SECRET) {
  if (!secret || !signatureHeader || !rawBody) {
    return false;
  }

  const expected = `sha256=${crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex')}`;

  const sigBuf = Buffer.from(signatureHeader);
  const expBuf = Buffer.from(expected);

  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Create an HMAC-signed, short-lived OAuth 2.0 state token.
 */
export function signOAuthState(payload, secret = env.JWT_ACCESS_SECRET, ttlMs = 10 * 60 * 1000) {
  const data = {
    ...payload,
    nonce: crypto.randomBytes(12).toString('hex'),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verify and decode an HMAC-signed OAuth 2.0 state token.
 */
export function verifyOAuthState(stateToken, secret = env.JWT_ACCESS_SECRET) {
  if (!stateToken || typeof stateToken !== 'string') {
    return null;
  }
  const parts = stateToken.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
