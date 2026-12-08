import crypto from 'node:crypto';
import mongoose from 'mongoose';
import {
  AUDIT_ACTIONS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUS,
  PLAN_TIERS,
  SUBSCRIPTION_STATUS,
} from '@devcrew/shared-types';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/appError.js';
import { logger } from '../../utils/logger.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { User } from '../users/user.model.js';
import { SubscriptionPlan } from './subscriptionPlan.model.js';
import { Subscription } from './subscription.model.js';
import { Payment } from './payment.model.js';
import { WebhookEvent } from './webhookEvent.model.js';
import { ensureDefaultSubscriptionPlans, getDefaultPlanTemplates } from './plans.seed.js';
import { getPaymentProvider } from './providers/paymentProvider.factory.js';
import {
  addBillingInterval,
  canTransitionLifecycle,
  getPlanTierRank,
  mapRazorpayStatusToInternal,
} from './lifecycle.js';
import {
  getEffectiveEntitlements,
  getFreePlanDocument,
  getUsageSummaryForUser,
  invalidateEntitlementsCache,
} from './usage.service.js';

export function createSubscriptionsService({
  planModel = SubscriptionPlan,
  subscriptionModel = Subscription,
  paymentModel = Payment,
  webhookEventModel = WebhookEvent,
  userModel = User,
  providerFactory = getPaymentProvider,
  auditLogger = recordAuditLog,
  dbReady = () => mongoose.connection.readyState === 1,
  entitlementsResolver = getEffectiveEntitlements,
  usageSummaryResolver = getUsageSummaryForUser,
} = {}) {
  async function listPlans({ billingInterval = null, includeInactive = false } = {}) {
    if (!dbReady()) {
      let templates = getDefaultPlanTemplates();
      if (billingInterval) {
        templates = templates.filter(
          (p) => p.tier === PLAN_TIERS.FREE || p.billingInterval === billingInterval
        );
      }
      return templates;
    }

    const existingCount = await planModel.countDocuments();
    if (existingCount === 0) {
      await ensureDefaultSubscriptionPlans(planModel);
    }

    const filter = {};
    if (!includeInactive) {
      filter.isActive = true;
    }
    if (billingInterval) {
      filter.$or = [{ tier: PLAN_TIERS.FREE }, { billingInterval }];
    }

    const plans = await planModel.find(filter).sort({ sortOrder: 1, price: 1 });
    return plans.map((p) => (typeof p.toJSON === 'function' ? p.toJSON() : p));
  }

  async function assignFreePlanToUser(userId, reqContext = {}) {
    if (!dbReady()) {
      return null;
    }

    const existing = await subscriptionModel
      .findOne({
        userId,
        status: { $nin: [SUBSCRIPTION_STATUS.EXPIRED, SUBSCRIPTION_STATUS.CREATED] },
      })
      .populate('planId');

    if (existing) {
      return typeof existing.toJSON === 'function' ? existing.toJSON() : existing;
    }

    let freePlan = await planModel.findOne({ slug: 'free', isActive: true });
    if (!freePlan?._id) {
      freePlan = await getFreePlanDocument();
    }
    if (!freePlan?._id) {
      return null;
    }

    const now = new Date();
    const periodEnd = addBillingInterval(now, 'month');

    try {
      const sub = await subscriptionModel.create({
        userId,
        planId: freePlan._id,
        provider: PAYMENT_PROVIDERS.INTERNAL,
        status: SUBSCRIPTION_STATUS.ACTIVE,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
      });

      await auditLogger({
        actorId: userId,
        action: AUDIT_ACTIONS.SUBSCRIPTION_ASSIGNED,
        resourceType: 'subscription',
        resourceId: sub._id,
        status: 'success',
        ...reqContext,
        metadata: { planSlug: freePlan.slug, tier: freePlan.tier },
      });

      await invalidateEntitlementsCache(userId);
      return typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
    } catch (error) {
      if (error.code === 11000) {
        const concurrent = await subscriptionModel.findOne({
          userId,
          status: { $nin: [SUBSCRIPTION_STATUS.EXPIRED, SUBSCRIPTION_STATUS.CREATED] },
        });
        return concurrent ? (typeof concurrent.toJSON === 'function' ? concurrent.toJSON() : concurrent) : null;
      }
      throw error;
    }
  }

  function getUpiQrPublicConfig() {
    const vpa = (env.UPI_VPA || '').trim();
    const enabled = env.UPI_QR_ENABLED !== 'false' && Boolean(vpa);
    return {
      enabled,
      vpa: enabled ? vpa : '',
      payeeName: enabled ? env.UPI_PAYEE_NAME || 'ZORVEXA AI' : '',
      qrImageUrl: enabled ? env.UPI_QR_IMAGE_URL || '/upi-qr.jpg' : '',
    };
  }

  async function getCurrentSubscription(userId) {
    const entitlements = await entitlementsResolver(userId);
    const provider = providerFactory();
    let pendingUpiRequests = [];
    if (dbReady() && typeof paymentModel.find === 'function') {
      try {
        const rows = await paymentModel
          .find({
            userId,
            provider: PAYMENT_PROVIDERS.UPI_QR,
            status: PAYMENT_STATUS.CREATED,
          })
          .populate('planId', 'name slug tier billingInterval price currency')
          .sort({ createdAt: -1 })
          .skip(0)
          .limit(5);
        pendingUpiRequests = (rows || []).map((r) =>
          typeof r.toJSON === 'function' ? r.toJSON() : r
        );
      } catch {
        pendingUpiRequests = [];
      }
    }

    return {
      ...entitlements,
      paymentProvider: provider.getPublicConfig(),
      upiQr: getUpiQrPublicConfig(),
      pendingUpiRequests,
    };
  }

  async function ensureProviderPlanId(plan, provider) {
    if (plan.razorpayPlanId) {
      return plan.razorpayPlanId;
    }
    if (provider.isConfigured() && typeof provider.createPlan === 'function') {
      const created = await provider.createPlan({
        name: plan.name,
        description: plan.description,
        amount: plan.price,
        currency: plan.currency,
        billingInterval: plan.billingInterval,
      });
      if (created?.providerPlanId) {
        plan.razorpayPlanId = created.providerPlanId;
        if (typeof plan.save === 'function') {
          await plan.save();
        }
        return created.providerPlanId;
      }
    }
    return '';
  }

  async function createCheckoutSession(user, { planSlug, organizationId = null }, reqContext = {}) {
    const plan = await planModel.findOne({ slug: planSlug, isActive: true });
    if (!plan) {
      throw new AppError('Requested subscription plan was not found', 404, 'PLAN_NOT_FOUND');
    }

    if (plan.tier === PLAN_TIERS.FREE || plan.price === 0) {
      throw new AppError(
        'The Free plan does not require payment checkout',
        400,
        'FREE_PLAN_NO_CHECKOUT'
      );
    }

    const existingLive = await subscriptionModel
      .findOne({
        userId: user.id,
        status: {
          $in: [
            SUBSCRIPTION_STATUS.ACTIVE,
            SUBSCRIPTION_STATUS.AUTHENTICATED,
            SUBSCRIPTION_STATUS.PENDING,
          ],
        },
      })
      .populate('planId');

    if (
      existingLive &&
      existingLive.planId &&
      String(existingLive.planId._id) === String(plan._id) &&
      !existingLive.cancelAtPeriodEnd
    ) {
      throw new AppError(
        `You already have an active ${plan.name} subscription`,
        409,
        'ALREADY_SUBSCRIBED'
      );
    }

    const provider = providerFactory();
    if (typeof provider.isConfigured === 'function' && !provider.isConfigured()) {
      throw new AppError(
        'Razorpay API keys (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are not configured on the server. Add them to .env to enable Razorpay Checkout, or pay via Direct UPI QR.',
        503,
        'PAYMENT_PROVIDER_NOT_CONFIGURED'
      );
    }

    const userDoc = await userModel.findById(user.id);
    if (!userDoc) {
      throw new AppError('User account not found', 404, 'USER_NOT_FOUND');
    }

    // Expire any abandoned CREATED checkouts for this user to avoid stale pending clutter
    await subscriptionModel.updateMany(
      { userId: user.id, status: SUBSCRIPTION_STATUS.CREATED },
      { $set: { status: SUBSCRIPTION_STATUS.EXPIRED } }
    );

    let checkoutMode = 'subscription';
    let providerSub = null;

    try {
      const providerPlanId = await ensureProviderPlanId(plan, provider);
      let providerCustomerId = '';
      if (provider.isConfigured() && typeof provider.createCustomer === 'function') {
        try {
          const cust = await provider.createCustomer({
            name: userDoc.name,
            email: userDoc.email,
          });
          providerCustomerId = cust?.providerCustomerId || '';
        } catch {
          // Customer creation is best-effort; subscription checkout still works without customer_id
        }
      }

      const totalCount = plan.billingInterval === 'year' ? 10 : 120;
      providerSub = await provider.createSubscription({
        providerPlanId,
        customerId: providerCustomerId,
        totalCount,
        quantity: 1,
        customerNotify: 1,
        notes: {
          userId: String(user.id),
          planId: String(plan._id),
          planSlug: plan.slug,
          tier: plan.tier,
        },
      });
    } catch (subErr) {
      const isSubUnauthorized = subErr?.providerStatus === 401 || subErr?.providerStatus === 403;
      if (!isSubUnauthorized || typeof provider.createOrder !== 'function') {
        throw subErr;
      }

      // Razorpay Subscriptions add-on is not enabled on this merchant account yet;
      // fall back seamlessly to Razorpay Standard Checkout Orders API (UPI QR, Cards, Netbanking).
      checkoutMode = 'order';
      const order = await provider.createOrder({
        amount: plan.price,
        currency: plan.currency,
        receipt: `sub_${String(user.id).slice(-8)}_${Date.now()}`,
        notes: {
          userId: String(user.id),
          planId: String(plan._id),
          planSlug: plan.slug,
          tier: plan.tier,
          billingInterval: plan.billingInterval,
        },
      });
      providerSub = {
        providerSubscriptionId: order.providerOrderId,
        providerOrderId: order.providerOrderId,
        providerCustomerId: '',
        shortUrl: '',
        currentStart: null,
        currentEnd: null,
      };
    }

    const now = new Date();
    const fallbackEnd = addBillingInterval(now, plan.billingInterval);

    const checkoutSub = await subscriptionModel.create({
      userId: user.id,
      organizationId: organizationId || null,
      planId: plan._id,
      provider: provider.providerName,
      providerSubscriptionId: providerSub.providerSubscriptionId,
      providerCustomerId: providerSub.providerCustomerId || '',
      status: SUBSCRIPTION_STATUS.CREATED,
      currentPeriodStart: providerSub.currentStart || now,
      currentPeriodEnd: providerSub.currentEnd || fallbackEnd,
      metadata: {
        checkoutMode,
        providerOrderId: providerSub.providerOrderId || '',
        shortUrl: providerSub.shortUrl || '',
        initiatedPlanSlug: plan.slug,
      },
    });

    await auditLogger({
      actorId: user.id,
      action: AUDIT_ACTIONS.SUBSCRIPTION_CHECKOUT_CREATED,
      resourceType: 'subscription',
      resourceId: checkoutSub._id,
      status: 'success',
      ...reqContext,
      metadata: {
        checkoutMode,
        planSlug: plan.slug,
        tier: plan.tier,
        billingInterval: plan.billingInterval,
        providerSubscriptionId: providerSub.providerSubscriptionId,
      },
    });

    const publicConfig = provider.getPublicConfig();

    return {
      subscriptionId: String(checkoutSub._id),
      checkoutMode,
      providerSubscriptionId: checkoutMode === 'subscription' ? providerSub.providerSubscriptionId : '',
      providerOrderId: checkoutMode === 'order' ? providerSub.providerSubscriptionId : '',
      provider: provider.providerName,
      keyId: publicConfig.keyId,
      shortUrl: providerSub.shortUrl || '',
      amount: plan.price,
      currency: plan.currency,
      plan: typeof plan.toJSON === 'function' ? plan.toJSON() : plan,
      prefill: {
        name: userDoc.name,
        email: userDoc.email,
      },
    };
  }

  async function expirePreviousLiveSubscriptions(userId, excludeSubscriptionId) {
    await subscriptionModel.updateMany(
      {
        userId,
        _id: { $ne: excludeSubscriptionId },
        status: {
          $in: [
            SUBSCRIPTION_STATUS.AUTHENTICATED,
            SUBSCRIPTION_STATUS.ACTIVE,
            SUBSCRIPTION_STATUS.PENDING,
            SUBSCRIPTION_STATUS.HALTED,
            SUBSCRIPTION_STATUS.PAST_DUE,
          ],
        },
      },
      {
        $set: {
          status: SUBSCRIPTION_STATUS.EXPIRED,
        },
      }
    );
  }

  async function upsertPaymentRecord({
    userId,
    subscriptionId,
    planId,
    provider,
    providerPaymentId,
    providerInvoiceId = '',
    providerOrderId = '',
    amount,
    currency,
    status,
    paymentMethod = '',
    paidAt = null,
    failureReason = '',
    invoice = {},
    metadata = {},
  }) {
    if (!providerPaymentId) return null;

    return paymentModel.findOneAndUpdate(
      { provider, providerPaymentId },
      {
        $set: {
          userId,
          subscriptionId,
          planId,
          provider,
          providerPaymentId,
          providerInvoiceId,
          providerOrderId,
          amount,
          currency,
          status,
          paymentMethod,
          paidAt,
          failureReason,
          invoice,
          metadata,
        },
      },
      { upsert: true, new: true }
    );
  }

  async function verifyCheckoutPayment(
    userId,
    { razorpayPaymentId, razorpaySubscriptionId = '', razorpayOrderId = '', razorpaySignature },
    reqContext = {}
  ) {
    const lookupId = razorpaySubscriptionId || razorpayOrderId;
    const subscription = await subscriptionModel
      .findOne({
        providerSubscriptionId: lookupId,
      })
      .populate('planId');

    if (!subscription) {
      throw new AppError('Subscription checkout record not found', 404, 'SUBSCRIPTION_NOT_FOUND');
    }

    if (String(subscription.userId) !== String(userId)) {
      throw new AppError(
        'You do not have permission to verify this subscription',
        403,
        'FORBIDDEN'
      );
    }

    const isOrderMode =
      subscription.metadata?.checkoutMode === 'order' ||
      String(subscription.providerSubscriptionId || '').startsWith('order_') ||
      Boolean(razorpayOrderId && !razorpaySubscriptionId);

    const provider = providerFactory(subscription.provider);
    const sigValid = provider.verifyCheckoutSignature({
      paymentId: razorpayPaymentId,
      subscriptionId: isOrderMode ? '' : razorpaySubscriptionId,
      orderId: isOrderMode ? (razorpayOrderId || subscription.providerSubscriptionId) : '',
      signature: razorpaySignature,
    });

    if (!sigValid) {
      await auditLogger({
        actorId: userId,
        action: AUDIT_ACTIONS.SUBSCRIPTION_PAYMENT_FAILED,
        resourceType: 'subscription',
        resourceId: subscription._id,
        status: 'failure',
        ...reqContext,
        metadata: {
          reason: 'invalid_payment_signature',
          razorpaySubscriptionId: lookupId,
        },
      });
      throw new AppError('Payment signature verification failed', 400, 'INVALID_PAYMENT_SIGNATURE');
    }

    // Trusted confirmation: verify payment (& subscription state if subscription mode) from Razorpay server
    const now = new Date();
    const remotePayment = await provider.fetchPayment(razorpayPaymentId);
    let remoteSub;
    if (isOrderMode) {
      if (
        remotePayment.providerOrderId &&
        remotePayment.providerOrderId !== subscription.providerSubscriptionId
      ) {
        throw new AppError('Payment order does not match checkout session', 400, 'PAYMENT_ORDER_MISMATCH');
      }
      if (
        typeof remotePayment.amount === 'number' &&
        typeof subscription.planId?.price === 'number' &&
        remotePayment.amount < subscription.planId.price
      ) {
        throw new AppError('Paid amount is less than selected plan price', 400, 'PAYMENT_AMOUNT_MISMATCH');
      }
      remoteSub = {
        status: remotePayment.status === 'captured' ? 'active' : 'created',
        currentStart: now,
        currentEnd: addBillingInterval(now, subscription.planId?.billingInterval || 'month'),
      };
    } else {
      remoteSub = await provider.fetchSubscription(razorpaySubscriptionId);
    }

    const mappedPaymentStatus =
      remotePayment.status === 'captured'
        ? PAYMENT_STATUS.CAPTURED
        : remotePayment.status === 'authorized'
          ? PAYMENT_STATUS.AUTHORIZED
          : remotePayment.status === 'failed'
            ? PAYMENT_STATUS.FAILED
            : PAYMENT_STATUS.CREATED;

    const paymentDoc = await upsertPaymentRecord({
      userId,
      subscriptionId: subscription._id,
      planId: subscription.planId?._id || subscription.planId,
      provider: provider.providerName,
      providerPaymentId: remotePayment.providerPaymentId,
      providerInvoiceId: remotePayment.providerInvoiceId || '',
      providerOrderId: remotePayment.providerOrderId || '',
      amount: remotePayment.amount ?? subscription.planId?.price ?? 0,
      currency: remotePayment.currency || subscription.planId?.currency || 'INR',
      status: mappedPaymentStatus,
      paymentMethod: remotePayment.method || '',
      paidAt:
        mappedPaymentStatus === PAYMENT_STATUS.CAPTURED ||
        mappedPaymentStatus === PAYMENT_STATUS.AUTHORIZED
          ? remotePayment.paidAt || new Date()
          : null,
      failureReason: remotePayment.errorDescription || '',
      invoice: {
        billingPeriodStart: remoteSub.currentStart || subscription.currentPeriodStart,
        billingPeriodEnd: remoteSub.currentEnd || subscription.currentPeriodEnd,
      },
    });

    if (mappedPaymentStatus === PAYMENT_STATUS.FAILED) {
      subscription.status = SUBSCRIPTION_STATUS.PAST_DUE;
      await subscription.save();
      await auditLogger({
        actorId: userId,
        action: AUDIT_ACTIONS.SUBSCRIPTION_PAYMENT_FAILED,
        resourceType: 'subscription',
        resourceId: subscription._id,
        status: 'failure',
        ...reqContext,
        metadata: {
          providerPaymentId: remotePayment.providerPaymentId,
          reason: remotePayment.errorDescription || 'payment_failed',
        },
      });
      throw new AppError(
        remotePayment.errorDescription || 'Payment failed on gateway',
        402,
        'PAYMENT_FAILED'
      );
    }

    const remoteInternalStatus = mapRazorpayStatusToInternal(remoteSub.status);
    const trustedActive =
      remoteInternalStatus === SUBSCRIPTION_STATUS.ACTIVE ||
      mappedPaymentStatus === PAYMENT_STATUS.CAPTURED;

    if (trustedActive) {
      await expirePreviousLiveSubscriptions(userId, subscription._id);
      subscription.status = SUBSCRIPTION_STATUS.ACTIVE;
      if (remoteSub.currentStart) subscription.currentPeriodStart = remoteSub.currentStart;
      if (remoteSub.currentEnd) subscription.currentPeriodEnd = remoteSub.currentEnd;
      subscription.cancelAtPeriodEnd = false;
      subscription.cancelledAt = null;
      subscription.lastReconciledAt = new Date();
      await subscription.save();
      await invalidateEntitlementsCache(userId);

      await auditLogger({
        actorId: userId,
        action: AUDIT_ACTIONS.SUBSCRIPTION_ACTIVATED,
        resourceType: 'subscription',
        resourceId: subscription._id,
        status: 'success',
        ...reqContext,
        metadata: {
          providerPaymentId: remotePayment.providerPaymentId,
          providerSubscriptionId: razorpaySubscriptionId,
          planSlug: subscription.planId?.slug,
        },
      });
    } else if (remoteInternalStatus === SUBSCRIPTION_STATUS.AUTHENTICATED) {
      await expirePreviousLiveSubscriptions(userId, subscription._id);
      subscription.status = SUBSCRIPTION_STATUS.AUTHENTICATED;
      subscription.lastReconciledAt = new Date();
      await subscription.save();
    }

    await auditLogger({
      actorId: userId,
      action: AUDIT_ACTIONS.SUBSCRIPTION_PAYMENT_VERIFIED,
      resourceType: 'payment',
      resourceId: paymentDoc?._id || subscription._id,
      status: 'success',
      ...reqContext,
      metadata: {
        providerPaymentId: remotePayment.providerPaymentId,
        status: mappedPaymentStatus,
      },
    });

    const current = await getCurrentSubscription(userId);
    return {
      ...current,
      verified: trustedActive,
      payment: paymentDoc ? (typeof paymentDoc.toJSON === 'function' ? paymentDoc.toJSON() : paymentDoc) : null,
    };
  }

  async function cancelSubscription(userId, { cancelAtPeriodEnd = true, reason = '' } = {}, reqContext = {}) {
    const subscription = await subscriptionModel
      .findOne({
        userId,
        status: {
          $in: [
            SUBSCRIPTION_STATUS.ACTIVE,
            SUBSCRIPTION_STATUS.AUTHENTICATED,
            SUBSCRIPTION_STATUS.PENDING,
            SUBSCRIPTION_STATUS.PAST_DUE,
            SUBSCRIPTION_STATUS.HALTED,
          ],
        },
      })
      .sort({ createdAt: -1 })
      .populate('planId');

    if (!subscription) {
      throw new AppError('No active subscription found to cancel', 404, 'SUBSCRIPTION_NOT_FOUND');
    }

    if (subscription.planId?.tier === PLAN_TIERS.FREE) {
      throw new AppError('The Free plan cannot be cancelled', 400, 'CANNOT_CANCEL_FREE_PLAN');
    }

    const isOrderMode =
      subscription.metadata?.checkoutMode === 'order' ||
      String(subscription.providerSubscriptionId || '').startsWith('order_');

    if (
      subscription.provider !== PAYMENT_PROVIDERS.INTERNAL &&
      subscription.providerSubscriptionId &&
      !isOrderMode
    ) {
      const provider = providerFactory(subscription.provider);
      await provider.cancelSubscription(subscription.providerSubscriptionId, { cancelAtPeriodEnd });
    }

    const now = new Date();
    subscription.status = SUBSCRIPTION_STATUS.CANCELLED;
    subscription.cancelledAt = now;
    subscription.cancelAtPeriodEnd = Boolean(cancelAtPeriodEnd);
    if (!cancelAtPeriodEnd) {
      subscription.currentPeriodEnd = now;
    }
    if (reason) {
      subscription.metadata = { ...(subscription.metadata || {}), cancellationReason: reason };
    }
    await subscription.save();
    await invalidateEntitlementsCache(userId);

    await auditLogger({
      actorId: userId,
      action: AUDIT_ACTIONS.SUBSCRIPTION_CANCELLED,
      resourceType: 'subscription',
      resourceId: subscription._id,
      status: 'success',
      ...reqContext,
      metadata: {
        cancelAtPeriodEnd: Boolean(cancelAtPeriodEnd),
        planSlug: subscription.planId?.slug,
      },
    });

    return getCurrentSubscription(userId);
  }

  async function changePlan(user, { targetPlanSlug, applyImmediately = null }, reqContext = {}) {
    const targetPlan = await planModel.findOne({ slug: targetPlanSlug, isActive: true });
    if (!targetPlan) {
      throw new AppError('Target subscription plan not found', 404, 'PLAN_NOT_FOUND');
    }

    const currentSub = await subscriptionModel
      .findOne({
        userId: user.id,
        status: {
          $in: [
            SUBSCRIPTION_STATUS.ACTIVE,
            SUBSCRIPTION_STATUS.AUTHENTICATED,
            SUBSCRIPTION_STATUS.PENDING,
          ],
        },
      })
      .sort({ createdAt: -1 })
      .populate('planId');

    if (!currentSub) {
      throw new AppError('No active subscription found', 404, 'SUBSCRIPTION_NOT_FOUND');
    }

    const currentPlan = currentSub.planId;
    if (currentPlan && String(currentPlan._id) === String(targetPlan._id)) {
      throw new AppError('You are already subscribed to this plan', 400, 'SAME_PLAN');
    }

    // Downgrade to Free: cancel current paid subscription at period end
    if (targetPlan.tier === PLAN_TIERS.FREE) {
      if (currentPlan?.tier === PLAN_TIERS.FREE) {
        throw new AppError('Already on the Free plan', 400, 'SAME_PLAN');
      }
      return cancelSubscription(
        user.id,
        { cancelAtPeriodEnd: true, reason: 'downgrade_to_free' },
        reqContext
      );
    }

    // Upgrading from Free or non-recurring Order/UPI subscriptions MUST go through authenticated payment checkout
    if (
      !currentPlan ||
      currentPlan.tier === PLAN_TIERS.FREE ||
      currentSub.provider !== PAYMENT_PROVIDERS.RAZORPAY ||
      currentSub.metadata?.checkoutMode === 'order' ||
      String(currentSub.providerSubscriptionId || '').startsWith('order_')
    ) {
      throw new AppError(
        'Checkout payment is required to switch to this paid plan',
        402,
        'CHECKOUT_REQUIRED',
        { targetPlanSlug: targetPlan.slug }
      );
    }

    const isUpgrade =
      getPlanTierRank(targetPlan.tier) > getPlanTierRank(currentPlan.tier) ||
      targetPlan.price > currentPlan.price;
    const immediate = applyImmediately !== null ? Boolean(applyImmediately) : isUpgrade;
    const scheduleChangeAt = immediate ? 'now' : 'cycle_end';

    const provider = providerFactory(currentSub.provider);
    if (typeof provider.isConfigured === 'function' && !provider.isConfigured()) {
      throw new AppError(
        'Razorpay API keys (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are not configured on the server.',
        503,
        'PAYMENT_PROVIDER_NOT_CONFIGURED'
      );
    }
    const targetProviderPlanId = await ensureProviderPlanId(targetPlan, provider);
    await provider.updateSubscription(currentSub.providerSubscriptionId, {
      providerPlanId: targetProviderPlanId,
      scheduleChangeAt,
      quantity: 1,
    });

    if (immediate) {
      currentSub.planId = targetPlan._id;
      currentSub.pendingPlanId = null;
    } else {
      currentSub.pendingPlanId = targetPlan._id;
    }
    await currentSub.save();
    await invalidateEntitlementsCache(user.id);

    await auditLogger({
      actorId: user.id,
      action: AUDIT_ACTIONS.SUBSCRIPTION_CHANGED,
      resourceType: 'subscription',
      resourceId: currentSub._id,
      status: 'success',
      ...reqContext,
      metadata: {
        fromPlan: currentPlan.slug,
        toPlan: targetPlan.slug,
        scheduleChangeAt,
      },
    });

    return getCurrentSubscription(user.id);
  }

  async function getPaymentHistory(userId, { page = 1, limit = 20 } = {}) {
    if (!dbReady()) {
      return {
        items: [],
        pagination: { page: 1, limit, total: 0, totalPages: 1 },
      };
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      paymentModel
        .find({ userId })
        .populate('planId', 'name slug tier billingInterval')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      paymentModel.countDocuments({ userId }),
    ]);

    return {
      items: items.map((item) => (typeof item.toJSON === 'function' ? item.toJSON() : item)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async function processRazorpayWebhook({ rawBody, signature, headers = {}, payload }, reqContext = {}) {
    const provider = providerFactory(PAYMENT_PROVIDERS.RAZORPAY);
    if (!provider.verifyWebhookSignature(rawBody, signature)) {
      throw new AppError('Invalid Razorpay webhook signature', 401, 'INVALID_WEBHOOK_SIGNATURE');
    }

    const eventType = String(payload?.event || 'unknown');
    const headerEventId = headers['x-razorpay-event-id'] || headers['X-Razorpay-Event-Id'];
    const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    const entitySub = payload?.payload?.subscription?.entity || null;
    const entityPay = payload?.payload?.payment?.entity || null;
    const entityInv = payload?.payload?.invoice?.entity || null;
    const eventId =
      headerEventId ||
      payload?.id ||
      `${eventType}:${entitySub?.id || entityPay?.id || 'evt'}:${payload?.created_at || payloadHash.slice(0, 16)}`;

    const eventCreatedAt = payload?.created_at ? new Date(payload.created_at * 1000) : new Date();

    // Idempotent webhook insertion
    let eventRecord;
    try {
      eventRecord = await webhookEventModel.create({
        provider: PAYMENT_PROVIDERS.RAZORPAY,
        eventId: String(eventId),
        eventType,
        payloadHash,
        eventCreatedAt,
        processed: false,
        processingStatus: 'received',
        receivedAt: new Date(),
      });
    } catch (error) {
      if (error.code === 11000) {
        logger.info({ eventId, eventType }, 'Duplicate Razorpay webhook ignored');
        return { duplicate: true, processed: false, eventId, eventType };
      }
      throw error;
    }

    try {
      const providerSubscriptionId =
        entitySub?.id || entityInv?.subscription_id || entityPay?.subscription_id || '';

      if (!providerSubscriptionId) {
        eventRecord.processed = true;
        eventRecord.processingStatus = 'processed';
        eventRecord.processedAt = new Date();
        await eventRecord.save();
        return { duplicate: false, processed: true, eventId, eventType };
      }

      const sub = await subscriptionModel
        .findOne({ providerSubscriptionId })
        .populate('planId');

      if (!sub) {
        eventRecord.processed = true;
        eventRecord.processingStatus = 'processed';
        eventRecord.processingError = 'No matching local subscription found';
        eventRecord.processedAt = new Date();
        await eventRecord.save();
        return { duplicate: false, processed: true, eventId, eventType, unmatched: true };
      }

      // Out-of-order guard: skip stale events older than lastEventAt
      if (sub.lastEventAt && eventCreatedAt < new Date(sub.lastEventAt)) {
        eventRecord.processed = true;
        eventRecord.processingStatus = 'ignored_stale';
        eventRecord.processedAt = new Date();
        await eventRecord.save();
        return { duplicate: false, processed: false, ignoredStale: true, eventId, eventType };
      }

      const rzpPeriodStart = entitySub?.current_start ? new Date(entitySub.current_start * 1000) : null;
      const rzpPeriodEnd = entitySub?.current_end ? new Date(entitySub.current_end * 1000) : null;
      let auditAction = AUDIT_ACTIONS.SUBSCRIPTION_WEBHOOK_PROCESSED;

      if (eventType === 'subscription.authenticated') {
        if (canTransitionLifecycle(sub.status, SUBSCRIPTION_STATUS.AUTHENTICATED)) {
          await expirePreviousLiveSubscriptions(sub.userId, sub._id);
          sub.status = SUBSCRIPTION_STATUS.AUTHENTICATED;
        }
      } else if (eventType === 'subscription.activated' || eventType === 'subscription.charged') {
        const wasAlreadyActive = sub.status === SUBSCRIPTION_STATUS.ACTIVE;
        await expirePreviousLiveSubscriptions(sub.userId, sub._id);
        sub.status = SUBSCRIPTION_STATUS.ACTIVE;
        if (rzpPeriodStart) sub.currentPeriodStart = rzpPeriodStart;
        if (rzpPeriodEnd) sub.currentPeriodEnd = rzpPeriodEnd;
        sub.cancelAtPeriodEnd = false;
        sub.cancelledAt = null;

        if (sub.pendingPlanId && entitySub?.plan_id) {
          const matchedPlan = await planModel.findOne({ razorpayPlanId: entitySub.plan_id });
          if (matchedPlan) {
            sub.planId = matchedPlan._id;
            sub.pendingPlanId = null;
          }
        }

        if (entityPay?.id) {
          await upsertPaymentRecord({
            userId: sub.userId,
            subscriptionId: sub._id,
            planId: sub.planId?._id || sub.planId,
            provider: PAYMENT_PROVIDERS.RAZORPAY,
            providerPaymentId: entityPay.id,
            providerInvoiceId: entityPay.invoice_id || entityInv?.id || '',
            providerOrderId: entityPay.order_id || '',
            amount: entityPay.amount ?? sub.planId?.price ?? 0,
            currency: entityPay.currency || sub.planId?.currency || 'INR',
            status: PAYMENT_STATUS.CAPTURED,
            paymentMethod: entityPay.method || '',
            paidAt: entityPay.created_at ? new Date(entityPay.created_at * 1000) : new Date(),
            invoice: {
              invoiceNumber: entityInv?.invoice_number || entityInv?.id || '',
              shortUrl: entityInv?.short_url || '',
              billingPeriodStart: rzpPeriodStart || sub.currentPeriodStart,
              billingPeriodEnd: rzpPeriodEnd || sub.currentPeriodEnd,
            },
          });
        }

        auditAction = wasAlreadyActive
          ? AUDIT_ACTIONS.SUBSCRIPTION_RENEWED
          : AUDIT_ACTIONS.SUBSCRIPTION_ACTIVATED;
      } else if (eventType === 'subscription.pending') {
        if (canTransitionLifecycle(sub.status, SUBSCRIPTION_STATUS.PENDING)) {
          sub.status = SUBSCRIPTION_STATUS.PENDING;
        }
      } else if (eventType === 'subscription.halted') {
        sub.status = SUBSCRIPTION_STATUS.HALTED;
      } else if (eventType === 'subscription.cancelled') {
        sub.status = SUBSCRIPTION_STATUS.CANCELLED;
        sub.cancelledAt = entitySub?.ended_at ? new Date(entitySub.ended_at * 1000) : new Date();
        if (rzpPeriodEnd && rzpPeriodEnd > new Date()) {
          sub.currentPeriodEnd = rzpPeriodEnd;
          sub.cancelAtPeriodEnd = true;
        } else {
          sub.cancelAtPeriodEnd = false;
        }
        auditAction = AUDIT_ACTIONS.SUBSCRIPTION_CANCELLED;
      } else if (eventType === 'subscription.completed' || eventType === 'subscription.expired') {
        sub.status = SUBSCRIPTION_STATUS.EXPIRED;
        auditAction = AUDIT_ACTIONS.SUBSCRIPTION_EXPIRED;
      } else if (eventType === 'subscription.updated') {
        if (entitySub?.plan_id) {
          const updatedPlan = await planModel.findOne({ razorpayPlanId: entitySub.plan_id });
          if (updatedPlan) {
            sub.planId = updatedPlan._id;
            sub.pendingPlanId = null;
          }
        }
        if (rzpPeriodStart) sub.currentPeriodStart = rzpPeriodStart;
        if (rzpPeriodEnd) sub.currentPeriodEnd = rzpPeriodEnd;
      } else if (eventType === 'payment.failed' || eventType === 'invoice.payment_failed') {
        if (entityPay?.id) {
          await upsertPaymentRecord({
            userId: sub.userId,
            subscriptionId: sub._id,
            planId: sub.planId?._id || sub.planId,
            provider: PAYMENT_PROVIDERS.RAZORPAY,
            providerPaymentId: entityPay.id,
            providerInvoiceId: entityPay.invoice_id || entityInv?.id || '',
            providerOrderId: entityPay.order_id || '',
            amount: entityPay.amount ?? sub.planId?.price ?? 0,
            currency: entityPay.currency || sub.planId?.currency || 'INR',
            status: PAYMENT_STATUS.FAILED,
            paymentMethod: entityPay.method || '',
            failureReason: entityPay.error_description || entityPay.error_reason || 'Payment failed',
          });
        }
        if (
          [
            SUBSCRIPTION_STATUS.ACTIVE,
            SUBSCRIPTION_STATUS.PENDING,
            SUBSCRIPTION_STATUS.AUTHENTICATED,
          ].includes(sub.status)
        ) {
          sub.status = SUBSCRIPTION_STATUS.PAST_DUE;
        }
        auditAction = AUDIT_ACTIONS.SUBSCRIPTION_PAYMENT_FAILED;
      }

      sub.lastEventAt = eventCreatedAt;
      await sub.save();
      await invalidateEntitlementsCache(sub.userId);

      await auditLogger({
        actorId: sub.userId,
        action: auditAction,
        resourceType: 'subscription',
        resourceId: sub._id,
        status: auditAction === AUDIT_ACTIONS.SUBSCRIPTION_PAYMENT_FAILED ? 'failure' : 'success',
        ...reqContext,
        metadata: { eventId, eventType, newStatus: sub.status },
      });

      eventRecord.processed = true;
      eventRecord.processingStatus = 'processed';
      eventRecord.processedAt = new Date();
      await eventRecord.save();

      return {
        duplicate: false,
        processed: true,
        eventId,
        eventType,
        subscriptionId: String(sub._id),
        status: sub.status,
      };
    } catch (err) {
      eventRecord.processingStatus = 'failed';
      eventRecord.processingError = err.message;
      await eventRecord.save().catch(() => {});
      throw err;
    }
  }

  /**
   * Reconcile a user's subscription with Razorpay in case a webhook was delayed or dropped.
   */
  async function reconcileUserSubscription(userId) {
    if (!dbReady()) {
      return getCurrentSubscription(userId);
    }

    const sub = await subscriptionModel
      .findOne({
        userId,
        provider: PAYMENT_PROVIDERS.RAZORPAY,
        status: {
          $in: [
            SUBSCRIPTION_STATUS.CREATED,
            SUBSCRIPTION_STATUS.AUTHENTICATED,
            SUBSCRIPTION_STATUS.PENDING,
            SUBSCRIPTION_STATUS.PAST_DUE,
            SUBSCRIPTION_STATUS.ACTIVE,
          ],
        },
      })
      .sort({ createdAt: -1 });

    if (sub && sub.providerSubscriptionId) {
      const provider = providerFactory(sub.provider);
      const isOrderMode =
        sub.metadata?.checkoutMode === 'order' ||
        String(sub.providerSubscriptionId || '').startsWith('order_');
      if (provider.isConfigured()) {
        if (isOrderMode && typeof provider.fetchOrderPayments === 'function') {
          const orderPayments = await provider.fetchOrderPayments(sub.providerSubscriptionId);
          const captured = (orderPayments || []).find((p) => p.status === 'captured' || p.captured);
          if (captured) {
            await expirePreviousLiveSubscriptions(userId, sub._id);
            if (canTransitionLifecycle(sub.status, SUBSCRIPTION_STATUS.ACTIVE)) {
              sub.status = SUBSCRIPTION_STATUS.ACTIVE;
            }
          }
        } else if (!isOrderMode) {
          const remote = await provider.fetchSubscription(sub.providerSubscriptionId);
          const mapped = mapRazorpayStatusToInternal(remote.status);
          if (mapped === SUBSCRIPTION_STATUS.ACTIVE) {
            await expirePreviousLiveSubscriptions(userId, sub._id);
          }
          if (canTransitionLifecycle(sub.status, mapped)) {
            sub.status = mapped;
          }
          if (remote.currentStart) sub.currentPeriodStart = remote.currentStart;
          if (remote.currentEnd) sub.currentPeriodEnd = remote.currentEnd;
        }
        sub.lastReconciledAt = new Date();
        await sub.save();
        await invalidateEntitlementsCache(userId);
      }
    }

    return getCurrentSubscription(userId);
  }

  /**
   * Manual UPI QR payment submission.
   * NEVER activates paid entitlements automatically; requires Admin verification of UTR.
   */
  async function submitUpiQrPayment(user, { planSlug, utrNumber }, reqContext = {}) {
    const upiConfig = getUpiQrPublicConfig();
    if (!upiConfig.enabled) {
      throw new AppError('Manual UPI QR payment is not enabled', 503, 'UPI_QR_DISABLED');
    }

    const plan = await planModel.findOne({ slug: planSlug, isActive: true });
    if (!plan) {
      throw new AppError('Requested subscription plan was not found', 404, 'PLAN_NOT_FOUND');
    }
    if (plan.tier === PLAN_TIERS.FREE || plan.price === 0) {
      throw new AppError('The Free plan does not require payment', 400, 'FREE_PLAN_NO_CHECKOUT');
    }

    const normalizedUtr = String(utrNumber || '').trim().toUpperCase();
    const providerPaymentId = `upi_utr_${normalizedUtr}`;

    if (typeof paymentModel.findOne === 'function') {
      const existingUtr = await paymentModel.findOne({
        provider: PAYMENT_PROVIDERS.UPI_QR,
        providerPaymentId,
      });
      if (existingUtr) {
        throw new AppError(
          'This UPI UTR / transaction reference has already been submitted',
          409,
          'DUPLICATE_UTR'
        );
      }
    }

    // Expire previous abandoned CREATED checkouts for this user
    await subscriptionModel.updateMany(
      { userId: user.id, status: SUBSCRIPTION_STATUS.CREATED },
      { $set: { status: SUBSCRIPTION_STATUS.EXPIRED } }
    );

    const now = new Date();
    const periodEnd = addBillingInterval(now, plan.billingInterval);

    const checkoutSub = await subscriptionModel.create({
      userId: user.id,
      planId: plan._id,
      provider: PAYMENT_PROVIDERS.UPI_QR,
      providerSubscriptionId: `upi_sub_${crypto.randomBytes(6).toString('hex')}`,
      status: SUBSCRIPTION_STATUS.CREATED,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      metadata: {
        manualUpiPending: true,
        submittedUtr: normalizedUtr,
        targetPlanSlug: plan.slug,
      },
    });

    const payment = await paymentModel.create({
      userId: user.id,
      subscriptionId: checkoutSub._id,
      planId: plan._id,
      provider: PAYMENT_PROVIDERS.UPI_QR,
      providerPaymentId,
      amount: plan.price,
      currency: plan.currency,
      status: PAYMENT_STATUS.CREATED,
      paymentMethod: 'upi_qr',
      metadata: {
        utrNumber: normalizedUtr,
        vpa: upiConfig.vpa,
        payeeName: upiConfig.payeeName,
        approvalStatus: 'pending_approval',
        targetPlanSlug: plan.slug,
      },
    });

    await auditLogger({
      actorId: user.id,
      action: AUDIT_ACTIONS.SUBSCRIPTION_UPI_SUBMITTED,
      resourceType: 'payment',
      resourceId: payment._id,
      status: 'success',
      ...reqContext,
      metadata: {
        planSlug: plan.slug,
        utrNumber: normalizedUtr,
        amount: plan.price,
      },
    });

    return {
      submitted: true,
      approvalRequired: true,
      payment: typeof payment.toJSON === 'function' ? payment.toJSON() : payment,
      current: await getCurrentSubscription(user.id),
    };
  }

  async function listAdminUpiRequests({ status = null, limit = 50 } = {}) {
    if (!dbReady()) {
      return [];
    }
    const filter = { provider: PAYMENT_PROVIDERS.UPI_QR };
    if (status) {
      filter.status = status;
    }

    const rows = await paymentModel
      .find(filter)
      .populate('userId', 'name email role')
      .populate('planId', 'name slug tier billingInterval price currency')
      .sort({ createdAt: -1 })
      .limit(limit);

    return rows.map((r) => (typeof r.toJSON === 'function' ? r.toJSON() : r));
  }

  async function approveAdminUpiRequest(paymentId, adminUser, reqContext = {}) {
    const payment = await paymentModel.findById(paymentId);
    if (!payment || payment.provider !== PAYMENT_PROVIDERS.UPI_QR) {
      throw new AppError('UPI payment request not found', 404, 'PAYMENT_NOT_FOUND');
    }

    if (payment.status !== PAYMENT_STATUS.CREATED) {
      throw new AppError(
        `Payment request has already been processed (${payment.status})`,
        409,
        'ALREADY_PROCESSED'
      );
    }

    const sub = await subscriptionModel.findById(payment.subscriptionId).populate('planId');
    if (!sub) {
      throw new AppError('Linked subscription record not found', 404, 'SUBSCRIPTION_NOT_FOUND');
    }

    const plan = sub.planId;
    const now = new Date();
    const periodEnd = addBillingInterval(now, plan?.billingInterval || 'month');

    await expirePreviousLiveSubscriptions(sub.userId, sub._id);

    sub.status = SUBSCRIPTION_STATUS.ACTIVE;
    sub.currentPeriodStart = now;
    sub.currentPeriodEnd = periodEnd;
    sub.cancelAtPeriodEnd = false;
    sub.cancelledAt = null;
    sub.metadata = {
      ...(sub.metadata || {}),
      manualUpiPending: false,
      approvedBy: String(adminUser.id),
      approvedAt: now.toISOString(),
    };
    await sub.save();

    payment.status = PAYMENT_STATUS.CAPTURED;
    payment.paidAt = now;
    payment.invoice = {
      invoiceNumber: `INV-UPI-${String(payment._id).slice(-6).toUpperCase()}`,
      billingPeriodStart: now,
      billingPeriodEnd: periodEnd,
      subtotal: payment.amount,
      taxAmount: 0,
    };
    payment.metadata = {
      ...(payment.metadata || {}),
      approvalStatus: 'approved',
      reviewedBy: String(adminUser.id),
      reviewedAt: now.toISOString(),
    };
    await payment.save();
    await invalidateEntitlementsCache(sub.userId);

    await auditLogger({
      actorId: adminUser.id,
      action: AUDIT_ACTIONS.SUBSCRIPTION_ACTIVATED,
      resourceType: 'subscription',
      resourceId: sub._id,
      status: 'success',
      ...reqContext,
      metadata: {
        targetUserId: String(sub.userId),
        paymentId: String(payment._id),
        utrNumber: payment.metadata?.utrNumber,
        planSlug: plan?.slug,
        method: 'admin_upi_approval',
      },
    });

    return {
      payment: typeof payment.toJSON === 'function' ? payment.toJSON() : payment,
      subscription: typeof sub.toJSON === 'function' ? sub.toJSON() : sub,
    };
  }

  async function rejectAdminUpiRequest(paymentId, adminUser, { reason = '' } = {}, reqContext = {}) {
    const payment = await paymentModel.findById(paymentId);
    if (!payment || payment.provider !== PAYMENT_PROVIDERS.UPI_QR) {
      throw new AppError('UPI payment request not found', 404, 'PAYMENT_NOT_FOUND');
    }

    if (payment.status !== PAYMENT_STATUS.CREATED) {
      throw new AppError(
        `Payment request has already been processed (${payment.status})`,
        409,
        'ALREADY_PROCESSED'
      );
    }

    const now = new Date();
    payment.status = PAYMENT_STATUS.FAILED;
    payment.failureReason = reason || 'UPI transaction could not be verified by administrator';
    payment.metadata = {
      ...(payment.metadata || {}),
      approvalStatus: 'rejected',
      reviewedBy: String(adminUser.id),
      reviewedAt: now.toISOString(),
    };
    await payment.save();

    await subscriptionModel.updateMany(
      { _id: payment.subscriptionId, status: SUBSCRIPTION_STATUS.CREATED },
      { $set: { status: SUBSCRIPTION_STATUS.EXPIRED } }
    );

    await auditLogger({
      actorId: adminUser.id,
      action: AUDIT_ACTIONS.SUBSCRIPTION_PAYMENT_FAILED,
      resourceType: 'payment',
      resourceId: payment._id,
      status: 'failure',
      ...reqContext,
      metadata: {
        targetUserId: String(payment.userId),
        utrNumber: payment.metadata?.utrNumber,
        reason: payment.failureReason,
      },
    });

    return typeof payment.toJSON === 'function' ? payment.toJSON() : payment;
  }

  async function syncRazorpayPlans() {
    const provider = providerFactory(PAYMENT_PROVIDERS.RAZORPAY);
    if (!provider.isConfigured()) {
      throw new AppError(
        'Razorpay credentials are not configured on the server',
        503,
        'PAYMENT_PROVIDER_NOT_CONFIGURED'
      );
    }
    const paidPlans = await planModel.find({ isActive: true, price: { $gt: 0 } }).sort({ sortOrder: 1 });
    const synced = [];
    for (const plan of paidPlans) {
      const rzpPlanId = await ensureProviderPlanId(plan, provider);
      synced.push({ slug: plan.slug, razorpayPlanId: rzpPlanId });
    }
    return synced;
  }

  return {
    listPlans,
    assignFreePlanToUser,
    getCurrentSubscription,
    createCheckoutSession,
    verifyCheckoutPayment,
    cancelSubscription,
    changePlan,
    getPaymentHistory,
    getUsageSummary: usageSummaryResolver,
    processRazorpayWebhook,
    reconcileUserSubscription,
    submitUpiQrPayment,
    listAdminUpiRequests,
    approveAdminUpiRequest,
    rejectAdminUpiRequest,
    syncRazorpayPlans,
  };
}

export const subscriptionsService = createSubscriptionsService();
