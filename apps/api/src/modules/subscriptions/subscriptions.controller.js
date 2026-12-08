import { successResponse } from '../../utils/apiResponse.js';
import { subscriptionsService } from './subscriptions.service.js';

function buildRequestContext(req) {
  return {
    ipAddress: req.ip || '',
    userAgent: req.get('user-agent') || '',
  };
}

export async function listPlans(req, res, next) {
  try {
    const plans = await subscriptionsService.listPlans({
      billingInterval: req.query.billingInterval || null,
    });
    return successResponse(res, {
      statusCode: 200,
      message: 'Subscription plans retrieved',
      data: { plans },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getCurrent(req, res, next) {
  try {
    const current = await subscriptionsService.getCurrentSubscription(req.user.id);
    return successResponse(res, {
      statusCode: 200,
      message: 'Current subscription retrieved',
      data: current,
    });
  } catch (error) {
    return next(error);
  }
}

export async function checkout(req, res, next) {
  try {
    const session = await subscriptionsService.createCheckoutSession(
      req.user,
      req.body,
      buildRequestContext(req)
    );
    return successResponse(res, {
      statusCode: 201,
      message: 'Subscription checkout initialized',
      data: session,
    });
  } catch (error) {
    return next(error);
  }
}

export async function verifyPayment(req, res, next) {
  try {
    const result = await subscriptionsService.verifyCheckoutPayment(
      req.user.id,
      req.body,
      buildRequestContext(req)
    );
    return successResponse(res, {
      statusCode: 200,
      message: result.verified
        ? 'Payment verified and subscription activated'
        : 'Payment verified; awaiting final activation confirmation',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function cancel(req, res, next) {
  try {
    const result = await subscriptionsService.cancelSubscription(
      req.user.id,
      req.body,
      buildRequestContext(req)
    );
    return successResponse(res, {
      statusCode: 200,
      message: req.body.cancelAtPeriodEnd
        ? 'Subscription scheduled for cancellation at period end'
        : 'Subscription cancelled immediately',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function changePlan(req, res, next) {
  try {
    const result = await subscriptionsService.changePlan(
      req.user,
      req.body,
      buildRequestContext(req)
    );
    return successResponse(res, {
      statusCode: 200,
      message: 'Subscription plan change processed',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function paymentHistory(req, res, next) {
  try {
    const history = await subscriptionsService.getPaymentHistory(req.user.id, req.query);
    return successResponse(res, {
      statusCode: 200,
      message: 'Payment history retrieved',
      data: history.items,
      meta: { pagination: history.pagination },
    });
  } catch (error) {
    return next(error);
  }
}

export async function usage(req, res, next) {
  try {
    const summary = await subscriptionsService.getUsageSummary(req.user.id);
    return successResponse(res, {
      statusCode: 200,
      message: 'Usage metrics retrieved',
      data: summary,
    });
  } catch (error) {
    return next(error);
  }
}

export async function reconcile(req, res, next) {
  try {
    const current = await subscriptionsService.reconcileUserSubscription(req.user.id);
    return successResponse(res, {
      statusCode: 200,
      message: 'Subscription state reconciled',
      data: current,
    });
  } catch (error) {
    return next(error);
  }
}

export async function submitUpiQr(req, res, next) {
  try {
    const result = await subscriptionsService.submitUpiQrPayment(
      req.user,
      req.body,
      buildRequestContext(req)
    );
    return successResponse(res, {
      statusCode: 201,
      message: 'UPI payment reference submitted for administrator verification',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function listUpiRequests(req, res, next) {
  try {
    const items = await subscriptionsService.listAdminUpiRequests({
      status: req.query.status || null,
    });
    return successResponse(res, {
      statusCode: 200,
      message: 'UPI payment verification requests retrieved',
      data: { requests: items },
    });
  } catch (error) {
    return next(error);
  }
}

export async function approveUpiRequest(req, res, next) {
  try {
    const result = await subscriptionsService.approveAdminUpiRequest(
      req.params.paymentId,
      req.user,
      buildRequestContext(req)
    );
    return successResponse(res, {
      statusCode: 200,
      message: 'UPI payment approved and subscription activated',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function rejectUpiRequest(req, res, next) {
  try {
    const payment = await subscriptionsService.rejectAdminUpiRequest(
      req.params.paymentId,
      req.user,
      req.body,
      buildRequestContext(req)
    );
    return successResponse(res, {
      statusCode: 200,
      message: 'UPI payment request rejected',
      data: { payment },
    });
  } catch (error) {
    return next(error);
  }
}

export async function syncRazorpayPlansController(_req, res, next) {
  try {
    const synced = await subscriptionsService.syncRazorpayPlans();
    return successResponse(res, {
      statusCode: 200,
      message: 'Razorpay plans synchronized',
      data: { synced },
    });
  } catch (error) {
    return next(error);
  }
}
