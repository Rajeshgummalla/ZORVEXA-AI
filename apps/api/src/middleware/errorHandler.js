import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { errorResponse } from '../utils/apiResponse.js';

function sanitizeSensitiveMessage(rawMessage) {
  let msg = String(rawMessage || '');
  // Mask bearer tokens, Mongo URI credentials, and common API/payment secret formats
  msg = msg.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]');
  msg = msg.replace(/(mongodb(?:\+srv)?:\/\/[^:\s/]+:)[^@\s]+(@)/gi, '$1[REDACTED]$2');
  msg = msg.replace(/\b(?:sk-|gsk_|AIza|rzp_(?:live|test)_)[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_KEY]');
  return msg;
}

/**
 * Centralized Express error-handling middleware.
 */
export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const statusCode = err.statusCode || err.status || 500;
  const code = err.code || (statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
  const safeErrMsg = sanitizeSensitiveMessage(err.message);
  const message =
    statusCode >= 500 && env.isProduction
      ? 'An unexpected error occurred'
      : safeErrMsg || 'Request failed';

  logger.error(
    {
      statusCode,
      code,
      method: req.method,
      path: req.originalUrl,
      err: safeErrMsg,
    },
    'Unhandled API error'
  );

  return errorResponse(res, {
    statusCode,
    code,
    message,
    details: !env.isProduction && err.details ? err.details : null,
  });
}
