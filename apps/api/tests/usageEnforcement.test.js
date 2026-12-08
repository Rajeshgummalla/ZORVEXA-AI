import { jest } from '@jest/globals';
import request from 'supertest';
import {
  PLAN_TIERS,
  REVIEW_TYPES,
  SUBSCRIPTION_STATUS,
  USAGE_FEATURES,
  USER_ROLES,
} from '@devcrew/shared-types';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/utils/authTokens.js';
import { User } from '../src/modules/users/user.model.js';
import { Project } from '../src/modules/projects/project.model.js';
import { Repository } from '../src/modules/repositories/repository.model.js';
import { SubscriptionPlan } from '../src/modules/subscriptions/subscriptionPlan.model.js';
import { Subscription } from '../src/modules/subscriptions/subscription.model.js';
import { UsageRecord } from '../src/modules/subscriptions/usageRecord.model.js';
import { getDefaultPlanTemplates } from '../src/modules/subscriptions/plans.seed.js';
import {
  assertFeatureAccess,
  assertProjectQuotaAvailable,
  getEffectiveEntitlements,
  releaseUsageQuota,
  reserveUsageQuota,
  setUsageDbReadyChecker,
} from '../src/modules/subscriptions/usage.service.js';
import { computeUsageCycleWindow } from '../src/modules/subscriptions/lifecycle.js';

function createAtomicInMemoryUsageEnv() {
  const templates = getDefaultPlanTemplates();
  const plans = templates.map((t, i) => ({
    ...t,
    _id: `507f1f77bcf86cd79941000${i + 1}`,
    id: `507f1f77bcf86cd79941000${i + 1}`,
    toJSON() {
      return { ...this };
    },
  }));
  const subscriptions = [];
  const usageRecords = [];
  let projectCount = 0;

  function setupSpies() {
    setUsageDbReadyChecker(() => true);

    jest.spyOn(SubscriptionPlan, 'findOne').mockImplementation(async (query) => {
      return plans.find((p) => (query.slug ? p.slug === query.slug : true)) || null;
    });

    jest.spyOn(Subscription, 'findOne').mockImplementation((query) => {
      const match =
        subscriptions
          .slice()
          .reverse()
          .find((s) => {
            if (query.userId && String(s.userId) !== String(query.userId)) return false;
            if (query.status?.$nin && query.status.$nin.includes(s.status)) return false;
            if (typeof query.status === 'string' && s.status !== query.status) return false;
            return true;
          }) || null;

      return {
        sort: () => ({
          populate: async () => {
            if (match && typeof match.planId === 'string') {
              match.planId = plans.find((p) => String(p._id) === String(match.planId)) || match.planId;
            }
            return match;
          },
          then: (resolve) => resolve(match),
        }),
      };
    });

    jest.spyOn(Subscription, 'create').mockImplementation(async (data) => {
      const existingLive = subscriptions.find(
        (s) =>
          String(s.userId) === String(data.userId) &&
          ![SUBSCRIPTION_STATUS.EXPIRED, SUBSCRIPTION_STATUS.CREATED].includes(s.status)
      );
      if (existingLive) {
        const dupErr = new Error('E11000 duplicate key error: uniq_live_subscription_per_user');
        dupErr.code = 11000;
        throw dupErr;
      }

      const doc = {
        _id: `507f1f77bcf86cd79942000${subscriptions.length + 1}`,
        ...data,
        async save() {
          return this;
        },
        async populate() {
          this.planId = plans.find((p) => String(p._id) === String(this.planId)) || this.planId;
          return this;
        },
        toJSON() {
          return { ...this, id: String(this._id) };
        },
      };
      subscriptions.push(doc);
      return doc;
    });

    // Atomic conditional findOneAndUpdate supporting $setOnInsert, $inc, and $lte / $gte filters
    jest.spyOn(UsageRecord, 'findOneAndUpdate').mockImplementation(async (filter, update, opts) => {
      let rec = usageRecords.find(
        (r) =>
          String(r.userId) === String(filter.userId) &&
          String(r.subscriptionId) === String(filter.subscriptionId) &&
          r.feature === filter.feature &&
          r.billingPeriod === filter.billingPeriod
      );

      if (!rec && opts?.upsert && update.$setOnInsert) {
        rec = {
          userId: filter.userId,
          subscriptionId: filter.subscriptionId,
          feature: filter.feature,
          billingPeriod: filter.billingPeriod,
          ...update.$setOnInsert,
        };
        usageRecords.push(rec);
        return rec;
      }

      if (!rec) return null;

      if (filter.usageCount?.$lte !== undefined && rec.usageCount > filter.usageCount.$lte) {
        return null;
      }
      if (filter.usageCount?.$gte !== undefined && rec.usageCount < filter.usageCount.$gte) {
        return null;
      }

      if (update.$inc?.usageCount !== undefined) {
        rec.usageCount += update.$inc.usageCount;
      }
      return rec;
    });

    jest.spyOn(UsageRecord, 'findOne').mockImplementation(async (filter) => {
      return (
        usageRecords.find(
          (r) =>
            String(r.userId) === String(filter.userId) &&
            String(r.subscriptionId) === String(filter.subscriptionId) &&
            r.feature === filter.feature &&
            r.billingPeriod === filter.billingPeriod
        ) || null
      );
    });

    jest.spyOn(Project, 'countDocuments').mockImplementation(async () => projectCount);
  }

  return {
    plans,
    subscriptions,
    usageRecords,
    setProjectCount: (n) => {
      projectCount = n;
    },
    setupSpies,
  };
}

describe('Usage Limits, Monthly Reset, Concurrency & Post-Expiration API Enforcement', () => {
  const userId = '507f1f77bcf86cd799439055';
  const token = signAccessToken({ sub: userId, role: USER_ROLES.DEVELOPER });

  afterEach(() => {
    setUsageDbReadyChecker(null);
    jest.restoreAllMocks();
  });

  test('11. Monthly usage reset rolls into a new billingPeriod cleanly', () => {
    const subStart = new Date('2026-01-10T00:00:00.000Z');
    const janWindow = computeUsageCycleWindow(
      { currentPeriodStart: subStart },
      new Date('2026-01-25T12:00:00.000Z')
    );
    const febWindow = computeUsageCycleWindow(
      { currentPeriodStart: subStart },
      new Date('2026-02-12T12:00:00.000Z')
    );

    expect(janWindow.billingPeriod).toBe('2026-01-10');
    expect(febWindow.billingPeriod).toBe('2026-02-10');
    expect(febWindow.billingPeriod).not.toBe(janWindow.billingPeriod);
  });

  test('12. Usage limit enforcement & failed-request rollback on Free tier', async () => {
    const envStore = createAtomicInMemoryUsageEnv();
    envStore.setupSpies();

    // Free allows 5 code generations/month
    for (let i = 0; i < 5; i += 1) {
      const res = await reserveUsageQuota(userId, USAGE_FEATURES.CODE_GENERATIONS);
      expect(res.reserved).toBe(true);
    }

    // 6th code generation blocked with 429 USAGE_LIMIT_EXCEEDED
    await expect(
      reserveUsageQuota(userId, USAGE_FEATURES.CODE_GENERATIONS)
    ).rejects.toMatchObject({
      statusCode: 429,
      code: 'USAGE_LIMIT_EXCEEDED',
      details: expect.objectContaining({
        feature: USAGE_FEATURES.CODE_GENERATIONS,
        limit: 5,
        used: 5,
      }),
    });

    // If one failed request rolls back, 1 slot becomes available again
    await releaseUsageQuota({
      reserved: true,
      userId,
      subscriptionId: envStore.subscriptions[0]._id,
      feature: USAGE_FEATURES.CODE_GENERATIONS,
      billingPeriod: envStore.usageRecords[0].billingPeriod,
      amount: 1,
    });
    const retried = await reserveUsageQuota(userId, USAGE_FEATURES.CODE_GENERATIONS);
    expect(retried.reserved).toBe(true);

    // Free allows 1 project max
    envStore.setProjectCount(1);
    await expect(assertProjectQuotaAvailable(userId)).rejects.toMatchObject({
      statusCode: 429,
      code: 'USAGE_LIMIT_EXCEEDED',
    });

    // Free blocks 6-agent audits & Voice AI
    await expect(
      assertFeatureAccess(userId, 'voiceAi', { featureLabel: 'Voice AI' })
    ).rejects.toMatchObject({ statusCode: 403, code: 'FEATURE_NOT_IN_PLAN' });
    await expect(
      reserveUsageQuota(userId, USAGE_FEATURES.AGENT_AUDITS)
    ).rejects.toMatchObject({ statusCode: 403, code: 'FEATURE_NOT_IN_PLAN' });
  });

  test('13. Concurrent usage requests strictly enforce atomic limit without race-condition bypass', async () => {
    const envStore = createAtomicInMemoryUsageEnv();
    envStore.setupSpies();

    // Fire 12 concurrent code-generation reservations on Free tier (limit = 5)
    const outcomes = await Promise.allSettled(
      Array.from({ length: 12 }, () =>
        reserveUsageQuota(userId, USAGE_FEATURES.CODE_GENERATIONS)
      )
    );

    const succeeded = outcomes.filter((o) => o.status === 'fulfilled');
    const rejected = outcomes.filter((o) => o.status === 'rejected');

    expect(succeeded).toHaveLength(5);
    expect(rejected).toHaveLength(7);
    expect(rejected[0].reason.code).toBe('USAGE_LIMIT_EXCEEDED');
  });

  test('15. Direct API access after Pro plan expiration enforces Free restrictions on AI, Voice & 6-Agent Reviews', async () => {
    const envStore = createAtomicInMemoryUsageEnv();
    envStore.setupSpies();

    const proPlan = envStore.plans.find((p) => p.slug === 'pro-monthly');
    // Insert an expired Pro subscription (period ended yesterday)
    envStore.subscriptions.push({
      _id: '507f1f77bcf86cd799429999',
      userId,
      planId: proPlan._id,
      provider: 'razorpay',
      providerSubscriptionId: 'sub_expired_pro',
      status: SUBSCRIPTION_STATUS.ACTIVE,
      currentPeriodStart: new Date(Date.now() - 31 * 86400000),
      currentPeriodEnd: new Date(Date.now() - 86400000),
      async save() {
        return this;
      },
      async populate() {
        return this;
      },
      toJSON() {
        return { ...this, id: String(this._id) };
      },
    });

    const entitlements = await getEffectiveEntitlements(userId);
    expect(entitlements.effectiveTier).toBe(PLAN_TIERS.FREE);

    const app = createApp();
    jest.spyOn(User, 'findById').mockResolvedValue({
      _id: userId,
      name: 'Expired Pro User',
      email: 'expired@zorvexa.ai',
      role: USER_ROLES.DEVELOPER,
      isActive: true,
    });

    // Direct API call to Voice AI realtime session -> 403 FEATURE_NOT_IN_PLAN
    const voiceRes = await request(app)
      .post('/api/v1/assistant/realtime-session')
      .set('Authorization', `Bearer ${token}`)
      .send({ voice: 'alloy', language: 'en' });
    expect(voiceRes.status).toBe(403);
    expect(voiceRes.body.error.code).toBe('FEATURE_NOT_IN_PLAN');

    // Direct API call to 6-agent full review -> 403 FEATURE_NOT_IN_PLAN
    jest.spyOn(Repository, 'findById').mockResolvedValue({
      _id: '507f1f77bcf86cd799439077',
      organizationId: '507f1f77bcf86cd799439066',
      projectId: '507f1f77bcf86cd799439065',
      defaultBranch: 'main',
    });
    const MembershipMod = await import('../src/modules/organizations/membership.model.js');
    const OrgMod = await import('../src/modules/organizations/organization.model.js');
    jest.spyOn(MembershipMod.Membership, 'findOne').mockResolvedValue({ role: USER_ROLES.DEVELOPER });
    jest.spyOn(OrgMod.Organization, 'findById').mockResolvedValue({ _id: '507f1f77bcf86cd799439066' });

    const reviewRes = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${token}`)
      .send({
        repositoryId: '507f1f77bcf86cd799439077',
        reviewType: REVIEW_TYPES.FULL,
      });
    expect(reviewRes.status).toBe(403);
    expect(reviewRes.body.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });
});
