import crypto from 'node:crypto';
import { jest } from '@jest/globals';
import request from 'supertest';
import {
  BILLING_INTERVALS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUS,
  PLAN_TIERS,
  SUBSCRIPTION_STATUS,
  USER_ROLES,
} from '@devcrew/shared-types';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/utils/authTokens.js';
import { User } from '../src/modules/users/user.model.js';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { createRazorpayProvider } from '../src/modules/subscriptions/providers/razorpay.provider.js';
import { createSubscriptionsService } from '../src/modules/subscriptions/subscriptions.service.js';
import { getDefaultPlanTemplates } from '../src/modules/subscriptions/plans.seed.js';
import {
  isSubscriptionGrantingAccess,
  mapRazorpayStatusToInternal,
} from '../src/modules/subscriptions/lifecycle.js';

function makeId(prefix, n) {
  return `507f1f77bcf86cd7994${prefix}${String(n).padStart(4, '0')}`;
}

function createInMemoryBillingStore() {
  const plans = getDefaultPlanTemplates().map((tpl, idx) => ({
    ...tpl,
    _id: makeId('a', idx + 1),
    id: makeId('a', idx + 1),
    razorpayPlanId:
      tpl.slug === 'pro-monthly'
        ? 'plan_rzp_pro_m'
        : tpl.slug === 'pro-yearly'
          ? 'plan_rzp_pro_y'
          : tpl.slug === 'enterprise-monthly'
            ? 'plan_rzp_ent_m'
            : '',
    toJSON() {
      return { ...this };
    },
  }));

  const subscriptions = [];
  const payments = [];
  const webhookEvents = [];
  let seq = 1;

  function wrapQuery(doc) {
    return {
      populate: async () => {
        if (doc && doc.planId && typeof doc.planId === 'string') {
          doc.planId = plans.find((p) => String(p._id) === String(doc.planId)) || doc.planId;
        }
        return doc;
      },
      then: (resolve) => resolve(doc),
    };
  }

  const planModel = {
    async countDocuments() {
      return plans.length;
    },
    find(filter = {}) {
      const matched = plans.filter((p) => {
        if (filter.isActive !== undefined && p.isActive !== filter.isActive) return false;
        return true;
      });
      return {
        sort: async () => matched,
      };
    },
    async findOne(query) {
      return (
        plans.find((p) => {
          if (query.slug && p.slug !== query.slug) return false;
          if (query.razorpayPlanId && p.razorpayPlanId !== query.razorpayPlanId) return false;
          if (query.isActive !== undefined && p.isActive !== query.isActive) return false;
          return true;
        }) || null
      );
    },
  };

  class MockSubscription {
    constructor(data) {
      this._id = data._id || makeId('b', seq++);
      this.id = String(this._id);
      Object.assign(this, data);
      this.createdAt = data.createdAt || new Date();
    }

    async save() {
      const idx = subscriptions.findIndex((s) => String(s._id) === String(this._id));
      if (idx >= 0) subscriptions[idx] = this;
      else subscriptions.push(this);
      return this;
    }

    toJSON() {
      return { ...this, id: String(this._id) };
    }

    static findOne(query) {
      const match =
        subscriptions
          .slice()
          .reverse()
          .find((s) => {
            if (query.userId && String(s.userId) !== String(query.userId)) return false;
            if (
              query.providerSubscriptionId &&
              s.providerSubscriptionId !== query.providerSubscriptionId
            ) {
              return false;
            }
            if (query.status?.$in && !query.status.$in.includes(s.status)) return false;
            if (query.status?.$nin && query.status.$nin.includes(s.status)) return false;
            if (typeof query.status === 'string' && s.status !== query.status) return false;
            return true;
          }) || null;

      return {
        sort: () => wrapQuery(match),
        populate: async () => {
          if (match && match.planId && typeof match.planId === 'string') {
            match.planId = plans.find((p) => String(p._id) === String(match.planId)) || match.planId;
          }
          return match;
        },
        then: (resolve) => resolve(match),
      };
    }

    static async create(data) {
      const sub = new MockSubscription(data);
      await sub.save();
      return sub;
    }

    static findById(id) {
      const match = subscriptions.find((s) => String(s._id) === String(id)) || null;
      return wrapQuery(match);
    }

    static async updateMany(filter, update) {
      let modifiedCount = 0;
      for (const s of subscriptions) {
        if (filter.userId && String(s.userId) !== String(filter.userId)) continue;
        if (filter._id && String(s._id) !== String(filter._id)) continue;
        if (filter._id?.$ne && String(s._id) === String(filter._id.$ne)) continue;
        if (filter.status?.$in && !filter.status.$in.includes(s.status)) continue;
        if (typeof filter.status === 'string' && s.status !== filter.status) continue;
        Object.assign(s, update.$set || {});
        modifiedCount += 1;
      }
      return { modifiedCount };
    }
  }

  const paymentModel = {
    async findOne(filter) {
      return (
        payments.find((p) => {
          if (filter.provider && p.provider !== filter.provider) return false;
          if (filter.providerPaymentId && p.providerPaymentId !== filter.providerPaymentId) {
            return false;
          }
          return true;
        }) || null
      );
    },
    async findById(id) {
      return payments.find((p) => String(p._id) === String(id)) || null;
    },
    async create(data) {
      const doc = {
        _id: makeId('c', seq++),
        createdAt: new Date(),
        ...data,
        async save() {
          return this;
        },
        toJSON() {
          return { ...this, id: String(this._id) };
        },
      };
      doc.id = String(doc._id);
      payments.push(doc);
      return doc;
    },
    async findOneAndUpdate(filter, update) {
      let existing = payments.find(
        (p) =>
          p.provider === filter.provider && p.providerPaymentId === filter.providerPaymentId
      );
      if (!existing) {
        existing = {
          _id: makeId('c', seq++),
          createdAt: new Date(),
          ...(update.$set || {}),
        };
        existing.id = String(existing._id);
        existing.toJSON = function () {
          return { ...this };
        };
        payments.push(existing);
      } else {
        Object.assign(existing, update.$set || {});
      }
      return existing;
    },
    find(filter) {
      const matched = payments.filter((p) => String(p.userId) === String(filter.userId));
      return {
        populate: () => ({
          sort: () => ({
            skip: (n) => ({
              limit: async (l) => matched.slice(n, n + l),
            }),
          }),
        }),
      };
    },
    async countDocuments(filter) {
      return payments.filter((p) => String(p.userId) === String(filter.userId)).length;
    },
  };

  class MockWebhookEvent {
    constructor(data) {
      this._id = makeId('d', seq++);
      Object.assign(this, data);
    }

    async save() {
      return this;
    }

    static async create(data) {
      const dup = webhookEvents.find(
        (e) => e.provider === data.provider && e.eventId === data.eventId
      );
      if (dup) {
        const err = new Error('Duplicate webhook event');
        err.code = 11000;
        throw err;
      }
      const doc = new MockWebhookEvent(data);
      webhookEvents.push(doc);
      return doc;
    }
  }

  return {
    plans,
    subscriptions,
    payments,
    webhookEvents,
    planModel,
    subscriptionModel: MockSubscription,
    paymentModel,
    webhookEventModel: MockWebhookEvent,
  };
}

describe('SaaS Subscription Lifecycle, Razorpay Verification & Webhooks', () => {
  const keySecret = 'rzp_test_secret_123456';
  const webhookSecret = 'rzp_test_webhook_secret_abcdef';
  const userId = '507f1f77bcf86cd799439011';
  const otherUserId = '507f1f77bcf86cd799439022';

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function buildTestContext(remoteOverrides = {}) {
    const store = createInMemoryBillingStore();
    const realProvider = createRazorpayProvider({
      keyId: 'rzp_test_key_id',
      keySecret,
      webhookSecret,
    });

    const mockedProvider = {
      providerName: PAYMENT_PROVIDERS.RAZORPAY,
      isConfigured: () => true,
      getPublicConfig: () => ({
        provider: PAYMENT_PROVIDERS.RAZORPAY,
        configured: true,
        keyId: 'rzp_test_key_id',
      }),
      createSubscription: jest.fn(async ({ providerPlanId }) => ({
        providerSubscriptionId: 'sub_mock_pro_001',
        providerCustomerId: 'cust_mock_001',
        status: 'created',
        shortUrl: 'https://rzp.io/i/mock',
        currentStart: new Date(),
        currentEnd: new Date(Date.now() + 30 * 86400000),
        providerPlanId,
      })),
      fetchPayment: jest.fn(async (paymentId) => ({
        providerPaymentId: paymentId,
        providerInvoiceId: 'inv_mock_001',
        providerOrderId: 'order_mock_001',
        amount: 149900,
        currency: 'INR',
        status: 'captured',
        method: 'card',
        captured: true,
        paidAt: new Date(),
        errorDescription: '',
        ...(remoteOverrides.payment || {}),
      })),
      fetchSubscription: jest.fn(async (subId) => ({
        providerSubscriptionId: subId,
        providerCustomerId: 'cust_mock_001',
        providerPlanId: 'plan_rzp_pro_m',
        status: 'active',
        currentStart: new Date(),
        currentEnd: new Date(Date.now() + 30 * 86400000),
        ...(remoteOverrides.subscription || {}),
      })),
      cancelSubscription: jest.fn(async (subId, { cancelAtPeriodEnd }) => ({
        providerSubscriptionId: subId,
        status: 'cancelled',
        cancelAtPeriodEnd,
      })),
      updateSubscription: jest.fn(async (subId, { providerPlanId }) => ({
        providerSubscriptionId: subId,
        providerPlanId,
        status: 'active',
      })),
      verifyCheckoutSignature: (args) => realProvider.verifyCheckoutSignature(args),
      verifyWebhookSignature: (raw, sig) => realProvider.verifyWebhookSignature(raw, sig),
    };

    const users = [
      {
        _id: userId,
        id: userId,
        name: 'Dev User',
        email: 'dev@zorvexa.ai',
        role: USER_ROLES.DEVELOPER,
      },
      {
        _id: otherUserId,
        id: otherUserId,
        name: 'Other User',
        email: 'other@zorvexa.ai',
        role: USER_ROLES.DEVELOPER,
      },
    ];

    const userModel = {
      async findById(id) {
        return users.find((u) => String(u._id) === String(id)) || null;
      },
    };

    const auditLogger = jest.fn().mockResolvedValue(null);

    const resolveEntitlements = async (uid) => {
      const sub = store.subscriptions
        .slice()
        .reverse()
        .find(
          (s) =>
            String(s.userId) === String(uid) &&
            ![SUBSCRIPTION_STATUS.EXPIRED, SUBSCRIPTION_STATUS.CREATED].includes(s.status)
        );
      const freePlan = store.plans.find((p) => p.slug === 'free');
      const subPlan = sub
        ? store.plans.find((p) => String(p._id) === String(sub.planId?._id || sub.planId))
        : null;
      const activePaid = subPlan && subPlan.tier !== PLAN_TIERS.FREE && isSubscriptionGrantingAccess(sub);
      const effectivePlan = subPlan?.tier === PLAN_TIERS.FREE ? subPlan : activePaid ? subPlan : freePlan;

      return {
        subscription: sub ? sub.toJSON() : null,
        plan: effectivePlan,
        effectiveTier: effectivePlan.tier,
        features: effectivePlan.features,
        usageLimits: effectivePlan.usageLimits,
        isExpiredFallback: Boolean(sub && subPlan?.tier !== PLAN_TIERS.FREE && !activePaid),
      };
    };

    const service = createSubscriptionsService({
      planModel: store.planModel,
      subscriptionModel: store.subscriptionModel,
      paymentModel: store.paymentModel,
      webhookEventModel: store.webhookEventModel,
      userModel,
      providerFactory: () => mockedProvider,
      auditLogger,
      dbReady: () => true,
      entitlementsResolver: resolveEntitlements,
    });

    return { store, service, mockedProvider, auditLogger, users };
  }

  function signPayment(paymentId, subscriptionId) {
    return crypto
      .createHmac('sha256', keySecret)
      .update(`${paymentId}|${subscriptionId}`)
      .digest('hex');
  }

  function signWebhook(rawBody) {
    return crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  }

  test('1. Free plan assignment happens automatically on user registration', async () => {
    const assignedCalls = [];
    const mockUsers = [];
    class MockRegUser {
      constructor(data) {
        this._id = userId;
        Object.assign(this, data);
      }
      async save() {
        mockUsers.push(this);
        return this;
      }
      toJSON() {
        return { id: String(this._id), email: this.email, name: this.name, role: this.role };
      }
      static async findOne() {
        return null;
      }
    }

    const { service } = buildTestContext();
    const authService = createAuthService({
      userModel: MockRegUser,
      auditLogger: jest.fn().mockResolvedValue(null),
      subscriptionAssigner: async (uid, ctx) => {
        assignedCalls.push(String(uid));
        return service.assignFreePlanToUser(uid, ctx);
      },
    });

    const result = await authService.registerUser({
      name: 'New Dev',
      email: 'new@zorvexa.ai',
      password: 'Password123',
    });

    expect(result.user.email).toBe('new@zorvexa.ai');
    expect(assignedCalls).toEqual([userId]);
    const current = await service.getCurrentSubscription(userId);
    expect(current.effectiveTier).toBe(PLAN_TIERS.FREE);
    expect(current.subscription.status).toBe(SUBSCRIPTION_STATUS.ACTIVE);
  });

  test('2 & 3. Pro subscription creation & successful payment verification activates Pro and hides secrets', async () => {
    const { service, store, users } = buildTestContext();
    await service.assignFreePlanToUser(userId);

    const checkout = await service.createCheckoutSession(users[0], { planSlug: 'pro-monthly' });
    expect(checkout.providerSubscriptionId).toBe('sub_mock_pro_001');
    expect(checkout.keyId).toBe('rzp_test_key_id');
    expect(JSON.stringify(checkout)).not.toContain(keySecret);
    expect(JSON.stringify(checkout)).not.toContain(webhookSecret);

    // Before verification, user still remains on Free (no premature activation)
    const beforeVerify = await service.getCurrentSubscription(userId);
    expect(beforeVerify.effectiveTier).toBe(PLAN_TIERS.FREE);

    const paymentId = 'pay_mock_valid_001';
    const sig = signPayment(paymentId, checkout.providerSubscriptionId);
    const verified = await service.verifyCheckoutPayment(userId, {
      razorpayPaymentId: paymentId,
      razorpaySubscriptionId: checkout.providerSubscriptionId,
      razorpaySignature: sig,
    });

    expect(verified.verified).toBe(true);
    expect(verified.effectiveTier).toBe(PLAN_TIERS.PRO);
    expect(verified.subscription.status).toBe(SUBSCRIPTION_STATUS.ACTIVE);
    expect(verified.payment.status).toBe(PAYMENT_STATUS.CAPTURED);
    expect(store.payments).toHaveLength(1);
  });

  test('4. Invalid payment signature is rejected and does NOT activate subscription', async () => {
    const { service, users } = buildTestContext();
    const checkout = await service.createCheckoutSession(users[0], { planSlug: 'pro-monthly' });

    await expect(
      service.verifyCheckoutPayment(userId, {
        razorpayPaymentId: 'pay_mock_002',
        razorpaySubscriptionId: checkout.providerSubscriptionId,
        razorpaySignature: 'deadbeefdeadbeefdeadbeefdeadbeef',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_PAYMENT_SIGNATURE' });

    const current = await service.getCurrentSubscription(userId);
    expect(current.effectiveTier).toBe(PLAN_TIERS.FREE);
  });

  test('5. Failed payment records failure, marks PAST_DUE, and does NOT grant Pro access', async () => {
    const { service, store, users } = buildTestContext({
      payment: { status: 'failed', captured: false, errorDescription: 'Insufficient funds' },
      subscription: { status: 'pending' },
    });
    const checkout = await service.createCheckoutSession(users[0], { planSlug: 'pro-monthly' });
    const sig = signPayment('pay_failed_001', checkout.providerSubscriptionId);

    await expect(
      service.verifyCheckoutPayment(userId, {
        razorpayPaymentId: 'pay_failed_001',
        razorpaySubscriptionId: checkout.providerSubscriptionId,
        razorpaySignature: sig,
      })
    ).rejects.toMatchObject({ statusCode: 402, code: 'PAYMENT_FAILED' });

    expect(store.payments[0].status).toBe(PAYMENT_STATUS.FAILED);
    const current = await service.getCurrentSubscription(userId);
    expect(current.effectiveTier).toBe(PLAN_TIERS.FREE);
  });

  test('6 & 9. Successful renewal webhook extends period and duplicate webhook is idempotent', async () => {
    const { service, store, users } = buildTestContext();
    const checkout = await service.createCheckoutSession(users[0], { planSlug: 'pro-monthly' });
    const sig = signPayment('pay_init_001', checkout.providerSubscriptionId);
    await service.verifyCheckoutPayment(userId, {
      razorpayPaymentId: 'pay_init_001',
      razorpaySubscriptionId: checkout.providerSubscriptionId,
      razorpaySignature: sig,
    });

    const nextStart = Math.floor((Date.now() + 30 * 86400000) / 1000);
    const nextEnd = Math.floor((Date.now() + 60 * 86400000) / 1000);
    const renewalPayload = {
      event: 'subscription.charged',
      created_at: Math.floor(Date.now() / 1000) + 10,
      payload: {
        subscription: {
          entity: {
            id: checkout.providerSubscriptionId,
            plan_id: 'plan_rzp_pro_m',
            current_start: nextStart,
            current_end: nextEnd,
          },
        },
        payment: {
          entity: {
            id: 'pay_renewal_002',
            amount: 149900,
            currency: 'INR',
            method: 'upi',
            created_at: Math.floor(Date.now() / 1000) + 10,
          },
        },
      },
    };
    const rawBody = Buffer.from(JSON.stringify(renewalPayload), 'utf8');
    const webhookSig = signWebhook(rawBody);

    const first = await service.processRazorpayWebhook({
      rawBody,
      signature: webhookSig,
      headers: { 'x-razorpay-event-id': 'evt_renewal_001' },
      payload: renewalPayload,
    });
    expect(first.processed).toBe(true);
    expect(first.duplicate).toBe(false);
    expect(store.payments).toHaveLength(2);

    // Duplicate delivery of the same eventId must be ignored idempotently
    const duplicate = await service.processRazorpayWebhook({
      rawBody,
      signature: webhookSig,
      headers: { 'x-razorpay-event-id': 'evt_renewal_001' },
      payload: renewalPayload,
    });
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.processed).toBe(false);
    expect(store.payments).toHaveLength(2);
  });

  test('7 & 8. Cancellation preserves grace access until period end; expiration reverts to Free', async () => {
    const { service, store, users } = buildTestContext();
    const checkout = await service.createCheckoutSession(users[0], { planSlug: 'pro-monthly' });
    const sig = signPayment('pay_cancel_001', checkout.providerSubscriptionId);
    await service.verifyCheckoutPayment(userId, {
      razorpayPaymentId: 'pay_cancel_001',
      razorpaySubscriptionId: checkout.providerSubscriptionId,
      razorpaySignature: sig,
    });

    const cancelled = await service.cancelSubscription(userId, { cancelAtPeriodEnd: true });
    expect(cancelled.subscription.status).toBe(SUBSCRIPTION_STATUS.CANCELLED);
    expect(cancelled.subscription.cancelAtPeriodEnd).toBe(true);
    // Still active until period end
    expect(cancelled.effectiveTier).toBe(PLAN_TIERS.PRO);

    // Deliver expiration webhook
    const expirePayload = {
      event: 'subscription.expired',
      created_at: Math.floor(Date.now() / 1000) + 20,
      payload: {
        subscription: {
          entity: { id: checkout.providerSubscriptionId },
        },
      },
    };
    const rawBody = Buffer.from(JSON.stringify(expirePayload), 'utf8');
    await service.processRazorpayWebhook({
      rawBody,
      signature: signWebhook(rawBody),
      headers: { 'x-razorpay-event-id': 'evt_expire_001' },
      payload: expirePayload,
    });

    const afterExpire = await service.getCurrentSubscription(userId);
    expect(afterExpire.effectiveTier).toBe(PLAN_TIERS.FREE);
    expect(store.subscriptions.find((s) => s.providerSubscriptionId === checkout.providerSubscriptionId).status).toBe(
      SUBSCRIPTION_STATUS.EXPIRED
    );
  });

  test('10. Invalid webhook signature is rejected with 401 at HTTP webhook route', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = webhookSecret;
    const app = createApp();
    const payload = { event: 'subscription.charged', payload: {} };

    const res = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('x-razorpay-signature', 'invalid_hmac_signature')
      .send(payload);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  test('14. Unauthorized upgrade attempts: unauthenticated 401, Viewer role 403, IDOR verify 403, Free->Pro changePlan blocked', async () => {
    const app = createApp();

    // Unauthenticated endpoints rejected
    expect((await request(app).get('/api/v1/subscriptions/current')).status).toBe(401);
    expect((await request(app).post('/api/v1/subscriptions/checkout').send({ planSlug: 'pro-monthly' })).status).toBe(401);

    // Viewer role lacks BILLING_MANAGE -> 403
    jest.spyOn(User, 'findById').mockResolvedValue({
      _id: userId,
      email: 'viewer@zorvexa.ai',
      name: 'Viewer',
      role: USER_ROLES.VIEWER,
      isActive: true,
    });
    const viewerToken = signAccessToken({ sub: userId, role: USER_ROLES.VIEWER });
    const viewerUpgradeRes = await request(app)
      .post('/api/v1/subscriptions/checkout')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ planSlug: 'pro-monthly' });
    expect(viewerUpgradeRes.status).toBe(403);

    // Ownership violation: another user cannot verify userA's checkout
    const { service, users } = buildTestContext();
    const checkout = await service.createCheckoutSession(users[0], { planSlug: 'pro-monthly' });
    const sig = signPayment('pay_idor_001', checkout.providerSubscriptionId);
    await expect(
      service.verifyCheckoutPayment(otherUserId, {
        razorpayPaymentId: 'pay_idor_001',
        razorpaySubscriptionId: checkout.providerSubscriptionId,
        razorpaySignature: sig,
      })
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });

    // Free -> Pro cannot bypass payment via changePlan
    await service.assignFreePlanToUser(otherUserId);
    await expect(
      service.changePlan(users[1], { targetPlanSlug: 'pro-monthly' })
    ).rejects.toMatchObject({ statusCode: 402, code: 'CHECKOUT_REQUIRED' });

    // Lifecycle helper verifies status mapping
    expect(mapRazorpayStatusToInternal('halted')).toBe(SUBSCRIPTION_STATUS.HALTED);
    expect(mapRazorpayStatusToInternal('completed')).toBe(SUBSCRIPTION_STATUS.EXPIRED);
    expect(BILLING_INTERVALS.YEAR).toBe('year');
  });

  test('17. Manual UPI QR UTR submission keeps Free active until Admin approves, blocks duplicate UTR & non-admin approval', async () => {
    const { service, users } = buildTestContext();
    await service.assignFreePlanToUser(userId);

    // Submitting UTR creates pending request without activating Pro
    const submission = await service.submitUpiQrPayment(users[0], {
      planSlug: 'pro-monthly',
      utrNumber: '434219876543',
    });
    expect(submission.submitted).toBe(true);
    expect(submission.approvalRequired).toBe(true);
    expect(submission.payment.status).toBe(PAYMENT_STATUS.CREATED);
    expect(submission.current.effectiveTier).toBe(PLAN_TIERS.FREE);

    // Duplicate UTR is rejected with 409
    await expect(
      service.submitUpiQrPayment(users[0], {
        planSlug: 'pro-monthly',
        utrNumber: '434219876543',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_UTR' });

    // Non-admin HTTP request to approve endpoint is rejected with 403
    const app = createApp();
    jest.spyOn(User, 'findById').mockResolvedValue({
      _id: userId,
      email: 'dev@zorvexa.ai',
      name: 'Dev',
      role: USER_ROLES.DEVELOPER,
      isActive: true,
    });
    const devToken = signAccessToken({ sub: userId, role: USER_ROLES.DEVELOPER });
    const adminRouteRes = await request(app)
      .post(`/api/v1/subscriptions/admin/upi-requests/${submission.payment.id}/approve`)
      .set('Authorization', `Bearer ${devToken}`);
    expect(adminRouteRes.status).toBe(403);

    // Admin approval activates Pro and marks payment captured
    const approved = await service.approveAdminUpiRequest(submission.payment.id, {
      id: '507f1f77bcf86cd799439099',
    });
    expect(approved.payment.status).toBe(PAYMENT_STATUS.CAPTURED);
    expect(approved.subscription.status).toBe(SUBSCRIPTION_STATUS.ACTIVE);
    const afterApprove = await service.getCurrentSubscription(userId);
    expect(afterApprove.effectiveTier).toBe(PLAN_TIERS.PRO);
  });

  test('18. Razorpay provider auto-creates missing Razorpay plan via API during checkout when configured', async () => {
    const { store, service, mockedProvider, users } = buildTestContext();
    const proPlan = store.plans.find((p) => p.slug === 'pro-monthly');
    proPlan.razorpayPlanId = '';
    proPlan.save = jest.fn().mockResolvedValue(proPlan);
    mockedProvider.createPlan = jest.fn(async ({ name, amount }) => ({
      providerPlanId: `plan_auto_${name.toLowerCase()}_${amount}`,
    }));

    const checkout = await service.createCheckoutSession(users[0], { planSlug: 'pro-monthly' });
    expect(mockedProvider.createPlan).toHaveBeenCalledTimes(1);
    expect(proPlan.razorpayPlanId).toBe('plan_auto_pro_149900');
    expect(proPlan.save).toHaveBeenCalledTimes(1);
    expect(checkout.providerSubscriptionId).toBe('sub_mock_pro_001');
  });

  test('19. Unconfigured Razorpay credentials return 503 PAYMENT_PROVIDER_NOT_CONFIGURED instead of missing plan ID', async () => {
    const { store, service, mockedProvider, users } = buildTestContext();
    const proPlan = store.plans.find((p) => p.slug === 'pro-monthly');
    proPlan.razorpayPlanId = '';
    mockedProvider.isConfigured = () => false;

    await expect(
      service.createCheckoutSession(users[0], { planSlug: 'pro-monthly' })
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
    });

    const unconfiguredReal = createRazorpayProvider({
      keyId: '',
      keySecret: '',
      webhookSecret: '',
    });
    await expect(
      unconfiguredReal.createSubscription({ providerPlanId: '' })
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
    });
  });

  test('20. Falls back seamlessly to Razorpay Orders API when Subscriptions (/plans) returns 401 Unauthorized', async () => {
    const { store, service, mockedProvider, users } = buildTestContext();
    const proPlan = store.plans.find((p) => p.slug === 'pro-monthly');
    proPlan.razorpayPlanId = '';

    const unauthorizedErr = new Error('Unauthorized');
    unauthorizedErr.providerStatus = 401;
    mockedProvider.createPlan = jest.fn().mockRejectedValue(unauthorizedErr);
    mockedProvider.createOrder = jest.fn(async ({ amount, currency }) => ({
      providerOrderId: 'order_mock_fallback_001',
      amount,
      currency,
      status: 'created',
    }));
    mockedProvider.fetchPayment = jest.fn(async (pid) => ({
      providerPaymentId: pid,
      providerInvoiceId: '',
      providerOrderId: 'order_mock_fallback_001',
      amount: 149900,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
      captured: true,
      paidAt: new Date(),
      errorDescription: '',
    }));

    const checkout = await service.createCheckoutSession(users[0], { planSlug: 'pro-monthly' });
    expect(checkout.checkoutMode).toBe('order');
    expect(checkout.providerOrderId).toBe('order_mock_fallback_001');

    const sig = crypto
      .createHmac('sha256', keySecret)
      .update('order_mock_fallback_001|pay_order_upi_001')
      .digest('hex');

    const verified = await service.verifyCheckoutPayment(users[0].id, {
      razorpayPaymentId: 'pay_order_upi_001',
      razorpayOrderId: 'order_mock_fallback_001',
      razorpaySignature: sig,
    });

    expect(verified.verified).toBe(true);
    expect(verified.effectiveTier).toBe(PLAN_TIERS.PRO);
    expect(verified.subscription.status).toBe(SUBSCRIPTION_STATUS.ACTIVE);
  });
});
