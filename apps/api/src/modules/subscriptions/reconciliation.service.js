import mongoose from 'mongoose';
import { SUBSCRIPTION_STATUS } from '@devcrew/shared-types';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { Subscription } from './subscription.model.js';
import { subscriptionsService } from './subscriptions.service.js';

const RECONCILIATION_INTERVAL_MS = 15 * 60 * 1000;
let reconciliationTimer = null;

/**
 * Periodic reconciliation job:
 * 1. Expires paid subscriptions whose billing period ended without renewal.
 * 2. Reconciles pending/created/past-due Razorpay subscriptions if webhook delivery failed.
 */
export async function runSubscriptionReconciliationBatch({ limit = 25 } = {}) {
  if (mongoose.connection.readyState !== 1) {
    return { reconciled: 0, expired: 0 };
  }

  const now = new Date();
  const expiredResult = await Subscription.updateMany(
    {
      provider: { $ne: 'internal' },
      status: {
        $in: [
          SUBSCRIPTION_STATUS.ACTIVE,
          SUBSCRIPTION_STATUS.CANCELLED,
          SUBSCRIPTION_STATUS.PAST_DUE,
          SUBSCRIPTION_STATUS.PENDING,
        ],
      },
      currentPeriodEnd: { $lte: now },
    },
    { $set: { status: SUBSCRIPTION_STATUS.EXPIRED } }
  );

  const staleSubs = await Subscription.find({
    provider: 'razorpay',
    status: {
      $in: [
        SUBSCRIPTION_STATUS.AUTHENTICATED,
        SUBSCRIPTION_STATUS.PENDING,
        SUBSCRIPTION_STATUS.PAST_DUE,
      ],
    },
  })
    .sort({ lastReconciledAt: 1, updatedAt: 1 })
    .limit(limit);

  let reconciled = 0;
  for (const sub of staleSubs) {
    try {
      await subscriptionsService.reconcileUserSubscription(sub.userId);
      reconciled += 1;
    } catch (err) {
      logger.warn(
        { subscriptionId: String(sub._id), err: err.message },
        'Subscription reconciliation failed'
      );
    }
  }

  return {
    expired: expiredResult?.modifiedCount || 0,
    reconciled,
  };
}

export function startSubscriptionReconciliationJob() {
  if (env.isTest || reconciliationTimer) {
    return null;
  }
  reconciliationTimer = setInterval(() => {
    runSubscriptionReconciliationBatch().catch((err) => {
      logger.warn({ err: err.message }, 'Subscription reconciliation batch error');
    });
  }, RECONCILIATION_INTERVAL_MS);
  reconciliationTimer.unref?.();
  return reconciliationTimer;
}

export function stopSubscriptionReconciliationJob() {
  if (reconciliationTimer) {
    clearInterval(reconciliationTimer);
    reconciliationTimer = null;
  }
}
