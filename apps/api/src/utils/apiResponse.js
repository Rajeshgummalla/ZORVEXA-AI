/**
 * Build a standardized API success response envelope.
 */
export function successResponse(res, { statusCode = 200, message = 'OK', data = null, meta = null }) {
  const payload = {
    success: true,
    message,
    data,
    timestamp: new Date().toISOString(),
  };

  if (meta) {
    payload.meta = meta;
  }

  return res.status(statusCode).json(payload);
}

/**
 * Build a standardized API error response envelope.
 */
export function errorResponse(
  res,
  { statusCode = 500, code = 'INTERNAL_ERROR', message = 'Internal server error', details = null }
) {
  const payload = {
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
    timestamp: new Date().toISOString(),
  };

  return res.status(statusCode).json(payload);
}
