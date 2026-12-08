import { successResponse } from '../../utils/apiResponse.js';
import {
  buildReviewReport,
  cancelReviewById,
  createReview,
  getReviewById,
  listReviewAgents,
  listReviewFindings,
  listReviewMessages,
  listReviews,
  updateFindingStatus,
} from './reviews.service.js';

function reqContext(req) {
  return {
    ipAddress: req.ip || '',
    userAgent: req.get('user-agent') || '',
    idempotencyKey: req.get('x-idempotency-key') || null,
  };
}

export async function create(req, res, next) {
  try {
    const review = await createReview(req.user, req.body, reqContext(req));
    return successResponse(res, {
      statusCode: 201,
      message: 'Code review queued',
      data: { review },
    });
  } catch (error) {
    return next(error);
  }
}

export async function list(req, res, next) {
  try {
    const result = await listReviews(req.user, req.query);
    return successResponse(res, {
      statusCode: 200,
      message: 'Reviews retrieved',
      data: result.items,
      meta: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getById(req, res, next) {
  try {
    const details = await getReviewById(req.params.id, req.user);
    return successResponse(res, {
      statusCode: 200,
      message: 'Review retrieved',
      data: details,
    });
  } catch (error) {
    return next(error);
  }
}

export async function cancel(req, res, next) {
  try {
    const review = await cancelReviewById(req.params.id, req.user, reqContext(req));
    return successResponse(res, {
      statusCode: 200,
      message: 'Review cancelled',
      data: { review },
    });
  } catch (error) {
    return next(error);
  }
}

export async function findings(req, res, next) {
  try {
    const result = await listReviewFindings(req.params.id, req.user, req.query);
    return successResponse(res, {
      statusCode: 200,
      message: 'Review findings retrieved',
      data: result.items,
      meta: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateFinding(req, res, next) {
  try {
    const finding = await updateFindingStatus(
      req.params.id,
      req.params.findingId,
      req.user,
      req.body.status
    );
    return successResponse(res, {
      statusCode: 200,
      message: 'Finding status updated',
      data: { finding },
    });
  } catch (error) {
    return next(error);
  }
}

export async function agents(req, res, next) {
  try {
    const items = await listReviewAgents(req.params.id, req.user);
    return successResponse(res, {
      statusCode: 200,
      message: 'Review agent runs retrieved',
      data: items,
    });
  } catch (error) {
    return next(error);
  }
}

export async function messages(req, res, next) {
  try {
    const items = await listReviewMessages(req.params.id, req.user);
    return successResponse(res, {
      statusCode: 200,
      message: 'Review agent messages retrieved',
      data: items,
    });
  } catch (error) {
    return next(error);
  }
}

export async function report(req, res, next) {
  try {
    const result = await buildReviewReport(req.params.id, req.user, req.query.format);
    if (result.format === 'pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      return res.status(200).send(result.buffer);
    }

    return successResponse(res, {
      statusCode: 200,
      message: 'Review report generated',
      data: result.report,
    });
  } catch (error) {
    return next(error);
  }
}
