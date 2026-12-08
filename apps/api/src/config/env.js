import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootEnvPath = path.resolve(__dirname, '../../../../.env');

dotenv.config({ path: rootEnvPath });
dotenv.config();

function stripSurroundingQuotes(value) {
  const trimmed = String(value || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeUrlWithDefaultScheme(value) {
  const trimmed = stripSurroundingQuotes(value);
  if (!trimmed) {
    return trimmed;
  }
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().default('ZORVEXA AI'),
  APP_VERSION: z.string().default('0.1.0'),
  PORT: z.coerce.number().int().positive().optional(),
  API_PORT: z.coerce.number().int().positive().optional(),
  API_HOST: z.string().default('0.0.0.0'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_SECURE: z.string().optional().default(''),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(200),
  MONGODB_URI: z.preprocess((val) => stripSurroundingQuotes(val), z.string().optional().default('')),
  REDIS_URL: z.preprocess((val) => stripSurroundingQuotes(val), z.string().optional().default('')),
  AI_ENGINE_URL: z.preprocess(
    (val) => (val === undefined || val === '' ? 'http://localhost:8000' : normalizeUrlWithDefaultScheme(val)),
    z.string().url()
  ),
  AI_ENGINE_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  INTERNAL_SERVICE_SECRET: z.string().optional().default(''),
  JWT_ACCESS_SECRET: z.string().optional().default(''),
  JWT_REFRESH_SECRET: z.string().optional().default(''),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  ENCRYPTION_KEY: z.string().optional().default(''),
  GITHUB_WEBHOOK_SECRET: z.string().optional().default(''),
  GITHUB_CLIENT_ID: z.string().optional().default(''),
  GITHUB_CLIENT_SECRET: z.string().optional().default(''),
  GITHUB_OAUTH_CALLBACK_URL: z.string().optional().default('http://localhost:5173/api/v1/github/oauth/callback'),
  PAYMENT_PROVIDER: z.enum(['razorpay', 'stripe']).default('razorpay'),
  BILLING_CURRENCY: z.string().trim().min(3).max(3).default('INR'),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  RAZORPAY_PLAN_PRO_MONTHLY: z.string().optional().default(''),
  RAZORPAY_PLAN_PRO_YEARLY: z.string().optional().default(''),
  RAZORPAY_PLAN_ENTERPRISE_MONTHLY: z.string().optional().default(''),
  RAZORPAY_PLAN_ENTERPRISE_YEARLY: z.string().optional().default(''),
  UPI_QR_ENABLED: z.string().optional().default('true'),
  UPI_VPA: z.string().optional().default('g.ganapathirajesh@ptyes'),
  UPI_PAYEE_NAME: z.string().optional().default('Gummalla Ganapathirajesh'),
  UPI_QR_IMAGE_URL: z.string().optional().default('/upi-qr.jpg'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

const config = parsed.data;

if (config.NODE_ENV === 'production') {
  const requiredInProd = [
    'MONGODB_URI',
    'REDIS_URL',
    'INTERNAL_SERVICE_SECRET',
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
  ];
  const missing = requiredInProd.filter((key) => !config[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
  }
}

const effectiveJwtAccessSecret =
  config.JWT_ACCESS_SECRET ||
  (config.NODE_ENV !== 'production' ? 'devcrew-local-dev-access-secret-do-not-use-in-prod' : '');

const effectiveJwtRefreshSecret =
  config.JWT_REFRESH_SECRET ||
  (config.NODE_ENV !== 'production' ? 'devcrew-local-dev-refresh-secret-do-not-use-in-prod' : '');

const effectiveEncryptionKey =
  config.ENCRYPTION_KEY ||
  (config.NODE_ENV !== 'production'
    ? '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    : '');

const effectiveApiPort = config.PORT || config.API_PORT || 5000;
const cookieSecure =
  config.COOKIE_SAME_SITE === 'none'
    ? true
    : config.COOKIE_SECURE
      ? config.COOKIE_SECURE.toLowerCase() === 'true'
      : config.NODE_ENV === 'production';

export const env = Object.freeze({
  ...config,
  API_PORT: effectiveApiPort,
  JWT_ACCESS_SECRET: effectiveJwtAccessSecret,
  JWT_REFRESH_SECRET: effectiveJwtRefreshSecret,
  ENCRYPTION_KEY: effectiveEncryptionKey,
  cookieSameSite: config.COOKIE_SAME_SITE,
  cookieSecure,
  isProduction: config.NODE_ENV === 'production',
  isTest: config.NODE_ENV === 'test',
  corsOrigins: config.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
});
