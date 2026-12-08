import mongoose from 'mongoose';
import {
  PLAN_TIERS,
  SUBSCRIPTION_STATUS,
  USAGE_FEATURES,
} from '@devcrew/shared-types';
import { getRedisClient } from '../../config/redis.js';
import { AppError } from '../../utils/appError.js';
import { logger } from '../../utils/logger.js';
import { Project } from '../projects/project.model.js';
import { Subscription } from './subscription.model.js';
import { SubscriptionPlan } from './subscriptionPlan.model.js';
import { UsageRecord } from './usageRecord.model.js';
import { ensureDefaultSubscriptionPlans, getDefaultPlanTemplates } from './plans.seed.js';
import {
  addBillingInterval,
  computeUsageCycleWindow,
  isSubscriptionGrantingAccess,
} from './lifecycle.js';

const FEATURE_TO_LIMIT_FIELD = {
  [USAGE_FEATURES.AI_MESSAGES]: 'aiMessagesPerMonth',
  [USAGE_FEATURES.CODE_GENERATIONS]: 'codeGenerationsPerMonth',
  [USAGE_FEATURES.PROJECTS]: 'maxProjects',
  [USAGE_FEATURES.AGENT_AUDITS]: 'agentAuditsPerMonth',
  [USAGE_FEATURES.VOICE_AI]: 'voiceAiPerMonth',
};

const FEATURE_LABELS = {
  [USAGE_FEATURES.AI_MESSAGES]: 'AI messages',
  [USAGE_FEATURES.CODE_GENERATIONS]: 'code generations',
  [USAGE_FEATURES.PROJECTS]: 'projects',
  [USAGE_FEATURES.AGENT_AUDITS]: 'multi-agent audits',
  [USAGE_FEATURES.VOICE_AI]: 'Voice AI requests',
};

const ENTITLEMENTS_CACHE_TTL_SECONDS = 60;
const IDEMPOTENCY_TTL_SECONDS = 86400;

export function entitlementsCacheKey(userId) {
  return `zorvexa:sub:entitlements:${String(userId)}`;
}

export async function invalidateEntitlementsCache(userId) {
  const redis = getRedisClient();
  if (!redis || !userId) return;
  try {
    await redis.del(entitlementsCacheKey(userId));
  } catch {
    // Non-fatal cache invalidation
  }
}

let isDbReadyOverride = null;

export function setUsageDbReadyChecker(fn) {
  isDbReadyOverride = typeof fn === 'function' ? fn : null;
}

function isDatabaseReady() {
  return isDbReadyOverride ? isDbReadyOverride() : mongoose.connection.readyState === 1;
}

export async function getFreePlanDocument() {
  if (!isDatabaseReady()) {
    const tpl = getDefaultPlanTemplates().find((p) => p.tier === PLAN_TIERS.FREE);
    return { ...tpl, id: 'free-fallback', _id: null };
  }

  let freePlan = await SubscriptionPlan.findOne({ slug: 'free', isActive: true });
  if (!freePlan) {
    await ensureDefaultSubscriptionPlans();
    freePlan = await SubscriptionPlan.findOne({ slug: 'free', isActive: true });
  }
  return freePlan;
}

/**
 * Resolve effective subscription and plan entitlements for a user.
 * Automatically transitions expired unpaid subscriptions and falls back to Free entitlements.
 */
export async function getEffectiveEntitlements(userId) {
  if (!isDatabaseReady()) {
    const freePlan = await getFreePlanDocument();
    const cycle = computeUsageCycleWindow(null);
    return {
      subscription: null,
      plan: freePlan,
      effectiveTier: PLAN_TIERS.FREE,
      features: freePlan.features,
      usageLimits: freePlan.usageLimits,
      isExpiredFallback: false,
      usageCycle: cycle,
    };
  }

  const now = new Date();
  let sub = await Subscription.findOne({
    userId,
    status: { $nin: [SUBSCRIPTION_STATUS.EXPIRED, SUBSCRIPTION_STATUS.CREATED] },
  })
    .sort({ createdAt: -1 })
    .populate('planId');

  // If paid subscription period ended without renewal, transition to EXPIRED cleanly.
  if (
    sub &&
    sub.planId?.tier !== PLAN_TIERS.FREE &&
    sub.currentPeriodEnd &&
    new Date(sub.currentPeriodEnd) <= now &&
    [
      SUBSCRIPTION_STATUS.ACTIVE,
      SUBSCRIPTION_STATUS.CANCELLED,
      SUBSCRIPTION_STATUS.PAST_DUE,
      SUBSCRIPTION_STATUS.PENDING,
      SUBSCRIPTION_STATUS.HALTED,
    ].includes(sub.status)
  ) {
    sub.status = SUBSCRIPTION_STATUS.EXPIRED;
    await sub.save();
    await invalidateEntitlementsCache(userId);
    sub = null;
  }

  const freePlan = await getFreePlanDocument();

  if (!sub) {
    // Auto-assign Free subscription for existing/legacy users lacking an active record
    const periodStart = now;
    const periodEnd = addBillingInterval(periodStart, 'month');
    try {
      sub = await Subscription.create({
        userId,
        planId: freePlan._id,
        provider: 'internal',
        status: SUBSCRIPTION_STATUS.ACTIVE,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      });
      await sub.populate('planId');
    } catch {
      sub = await Subscription.findOne({ userId, status: SUBSCRIPTION_STATUS.ACTIVE })
        .sort({ createdAt: -1 })
        .populate('planId');
    }
  }

  // Roll over expired Free-tier monthly window cleanly
  if (
    sub &&
    sub.planId?.tier === PLAN_TIERS.FREE &&
    sub.status === SUBSCRIPTION_STATUS.ACTIVE &&
    sub.currentPeriodEnd &&
    new Date(sub.currentPeriodEnd) <= now
  ) {
    const nextStart = now;
    const nextEnd = addBillingInterval(nextStart, 'month');
    sub.currentPeriodStart = nextStart;
    sub.currentPeriodEnd = nextEnd;
    await sub.save();
    await invalidateEntitlementsCache(userId);
  }

  const plan = sub?.planId || freePlan;
  const grantingPaid =
    plan.tier === PLAN_TIERS.FREE
      ? sub?.status === SUBSCRIPTION_STATUS.ACTIVE
      : isSubscriptionGrantingAccess(sub, now);

  const effectivePlan = grantingPaid ? plan : freePlan;
  const usageCycle = computeUsageCycleWindow(sub, now);

  const result = {
    subscription: sub ? (typeof sub.toJSON === 'function' ? sub.toJSON() : sub) : null,
    plan: typeof effectivePlan.toJSON === 'function' ? effectivePlan.toJSON() : effectivePlan,
    effectiveTier: effectivePlan.tier,
    features: effectivePlan.features,
    usageLimits: effectivePlan.usageLimits,
    isExpiredFallback: Boolean(sub && plan.tier !== PLAN_TIERS.FREE && !grantingPaid),
    usageCycle,
  };

  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.set(
        entitlementsCacheKey(userId),
        JSON.stringify({
          effectiveTier: result.effectiveTier,
          planSlug: result.plan.slug,
          status: result.subscription?.status || null,
        }),
        'EX',
        ENTITLEMENTS_CACHE_TTL_SECONDS
      );
    } catch {
      // Non-fatal
    }
  }

  return result;
}

export async function assertFeatureAccess(
  userId,
  featureFlag,
  { featureLabel = featureFlag, requiredPlan = PLAN_TIERS.PRO } = {}
) {
  const entitlements = await getEffectiveEntitlements(userId);
  const allowed = Boolean(entitlements.features?.[featureFlag]);

  if (!allowed) {
    throw new AppError(
      `${featureLabel} requires the ${requiredPlan.toUpperCase()} plan or higher.`,
      403,
      'FEATURE_NOT_IN_PLAN',
      {
        feature: featureFlag,
        currentPlan: entitlements.plan?.slug || 'free',
        currentTier: entitlements.effectiveTier,
        requiredPlan,
      }
    );
  }

  return entitlements;
}

/**
 * Atomically reserve usage quota in MongoDB before executing an AI action.
 * Safe against concurrent requests and network retries; supports rollback on failed requests.
 */
export async function reserveUsageQuota(
  userId,
  feature,
  { amount = 1, idempotencyKey = null, requiredPlan = PLAN_TIERS.PRO } = {}
) {
  if (!isDatabaseReady()) {
    return { reserved: false, skippedNoDb: true };
  }

  const limitField = FEATURE_TO_LIMIT_FIELD[feature];
  if (!limitField) {
    throw new AppError(`Unknown usage feature: ${feature}`, 500, 'INVALID_USAGE_FEATURE');
  }

  const redis = getRedisClient();
  if (idempotencyKey && redis) {
    try {
      const idemKey = `zorvexa:usage:idem:${String(userId)}:${feature}:${String(idempotencyKey)}`;
      const setOk = await redis.set(idemKey, '1', 'EX', IDEMPOTENCY_TTL_SECONDS, 'NX');
      if (setOk === null) {
        return { reserved: false, alreadyCounted: true };
      }
    } catch {
      // Fall through to DB check if Redis fails
    }
  }

  const entitlements = await getEffectiveEntitlements(userId);
  const limit = Number(entitlements.usageLimits?.[limitField] ?? 0);
  const subscriptionId = entitlements.subscription?.id;
  const { billingPeriod, periodStart, periodEnd } = entitlements.usageCycle;
  const label = FEATURE_LABELS[feature] || feature;

  if (limit === 0) {
    throw new AppError(
      `Your ${entitlements.plan?.name || 'Free'} plan does not include ${label}. Upgrade to ${requiredPlan.toUpperCase()} to unlock this feature.`,
      403,
      'FEATURE_NOT_IN_PLAN',
      {
        feature,
        limit: 0,
        used: 0,
        currentPlan: entitlements.plan?.slug || 'free',
        currentTier: entitlements.effectiveTier,
        requiredPlan,
        resetAt: periodEnd.toISOString(),
      }
    );
  }

  if (!subscriptionId) {
    return { reserved: false, skippedNoSubscription: true };
  }

  // Ensure UsageRecord document exists atomically
  await UsageRecord.findOneAndUpdate(
    {
      userId,
      subscriptionId,
      feature,
      billingPeriod,
    },
    {
      $setOnInsert: {
        usageCount: 0,
        periodStart,
        periodEnd,
      },
    },
    { upsert: true, new: true }
  );

  // Unlimited (-1) plan limit: increment unconditionally
  if (limit < 0) {
    const updated = await UsageRecord.findOneAndUpdate(
      { userId, subscriptionId, feature, billingPeriod },
      { $inc: { usageCount: amount } },
      { new: true }
    );
    return {
      reserved: true,
      userId: String(userId),
      subscriptionId: String(subscriptionId),
      feature,
      billingPeriod,
      amount,
      idempotencyKey,
      usageCount: updated?.usageCount || amount,
      limit: -1,
    };
  }

  // Atomic conditional increment: prevents race-condition bypass under concurrent requests
  const updated = await UsageRecord.findOneAndUpdate(
    {
      userId,
      subscriptionId,
      feature,
      billingPeriod,
      usageCount: { $lte: limit - amount },
    },
    {
      $inc: { usageCount: amount },
    },
    { new: true }
  );

  if (!updated) {
    // Clear idempotency key because the request was rejected before execution
    if (idempotencyKey && redis) {
      await redis
        .del(`zorvexa:usage:idem:${String(userId)}:${feature}:${String(idempotencyKey)}`)
        .catch(() => {});
    }

    const currentRecord = await UsageRecord.findOne({
      userId,
      subscriptionId,
      feature,
      billingPeriod,
    });

    throw new AppError(
      `Monthly ${label} limit reached (${currentRecord?.usageCount ?? limit}/${limit}) on your ${entitlements.plan?.name || 'Free'} plan.`,
      429,
      'USAGE_LIMIT_EXCEEDED',
      {
        feature,
        limit,
        used: currentRecord?.usageCount ?? limit,
        currentPlan: entitlements.plan?.slug || 'free',
        currentTier: entitlements.effectiveTier,
        requiredPlan: entitlements.effectiveTier === PLAN_TIERS.FREE ? PLAN_TIERS.PRO : PLAN_TIERS.ENTERPRISE,
        resetAt: periodEnd.toISOString(),
      }
    );
  }

  return {
    reserved: true,
    userId: String(userId),
    subscriptionId: String(subscriptionId),
    feature,
    billingPeriod,
    amount,
    idempotencyKey,
    usageCount: updated.usageCount,
    limit,
  };
}

/**
 * Roll back a reserved usage unit if the underlying AI call fails before producing output.
 */
export async function releaseUsageQuota(reservation) {
  if (!reservation?.reserved || !isDatabaseReady()) {
    return;
  }

  try {
    await UsageRecord.findOneAndUpdate(
      {
        userId: reservation.userId,
        subscriptionId: reservation.subscriptionId,
        feature: reservation.feature,
        billingPeriod: reservation.billingPeriod,
        usageCount: { $gte: reservation.amount },
      },
      { $inc: { usageCount: -reservation.amount } }
    );

    if (reservation.idempotencyKey) {
      const redis = getRedisClient();
      if (redis) {
        await redis
          .del(
            `zorvexa:usage:idem:${reservation.userId}:${reservation.feature}:${reservation.idempotencyKey}`
          )
          .catch(() => {});
      }
    }
  } catch (err) {
    logger.warn({ err: err.message, feature: reservation.feature }, 'Failed to rollback usage reservation');
  }
}

export async function assertProjectQuotaAvailable(userId, organizationId = null) {
  if (!isDatabaseReady()) {
    return { allowed: true };
  }

  const entitlements = await getEffectiveEntitlements(userId);
  const maxProjects = Number(entitlements.usageLimits?.maxProjects ?? 1);
  if (maxProjects < 0) {
    return { allowed: true, entitlements };
  }

  const filter = organizationId
    ? { organizationId, status: 'active' }
    : { createdBy: userId, status: 'active' };
  const activeCount = await Project.countDocuments(filter);

  if (activeCount >= maxProjects) {
    throw new AppError(
      `Project limit reached (${activeCount}/${maxProjects}) on your ${entitlements.plan?.name || 'Free'} plan.`,
      429,
      'USAGE_LIMIT_EXCEEDED',
      {
        feature: USAGE_FEATURES.PROJECTS,
        limit: maxProjects,
        used: activeCount,
        currentPlan: entitlements.plan?.slug || 'free',
        currentTier: entitlements.effectiveTier,
        requiredPlan:
          entitlements.effectiveTier === PLAN_TIERS.FREE ? PLAN_TIERS.PRO : PLAN_TIERS.ENTERPRISE,
      }
    );
  }

  return { allowed: true, activeCount, maxProjects, entitlements };
}

export async function getUsageSummaryForUser(userId) {
  const entitlements = await getEffectiveEntitlements(userId);
  const { billingPeriod, periodStart, periodEnd } = entitlements.usageCycle;
  const subscriptionId = entitlements.subscription?.id;

  let records = [];
  let activeProjectsCount = 0;

  if (isDatabaseReady()) {
    const [usageDocs, projectCount] = await Promise.all([
      subscriptionId
        ? UsageRecord.find({ userId, subscriptionId, billingPeriod })
        : Promise.resolve([]),
      Project.countDocuments({ createdBy: userId, status: 'active' }),
    ]);
    records = usageDocs;
    activeProjectsCount = projectCount;
  }

  const usageMap = Object.fromEntries(records.map((r) => [r.feature, r.usageCount]));
  const limits = entitlements.usageLimits || {};

  return {
    billingPeriod,
    periodStart,
    periodEnd,
    plan: {
      id: entitlements.plan?.id || null,
      name: entitlements.plan?.name || 'Free',
      slug: entitlements.plan?.slug || 'free',
      tier: entitlements.effectiveTier,
    },
    features: entitlements.features,
    metrics: {
      [USAGE_FEATURES.AI_MESSAGES]: {
        used: usageMap[USAGE_FEATURES.AI_MESSAGES] || 0,
        limit: limits.aiMessagesPerMonth ?? 30,
      },
      [USAGE_FEATURES.CODE_GENERATIONS]: {
        used: usageMap[USAGE_FEATURES.CODE_GENERATIONS] || 0,
        limit: limits.codeGenerationsPerMonth ?? 5,
      },
      [USAGE_FEATURES.PROJECTS]: {
        used: activeProjectsCount,
        limit: limits.maxProjects ?? 1,
      },
      [USAGE_FEATURES.AGENT_AUDITS]: {
        used: usageMap[USAGE_FEATURES.AGENT_AUDITS] || 0,
        limit: limits.agentAuditsPerMonth ?? 0,
      },
      [USAGE_FEATURES.VOICE_AI]: {
        used: usageMap[USAGE_FEATURES.VOICE_AI] || 0,
        limit: limits.voiceAiPerMonth ?? 0,
      },
    },
  };
}
