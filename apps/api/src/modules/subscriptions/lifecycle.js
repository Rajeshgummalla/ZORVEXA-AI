import { PLAN_TIERS, SUBSCRIPTION_STATUS } from '@devcrew/shared-types';

const STATUS_TRANSITION_WEIGHT = {
  [SUBSCRIPTION_STATUS.CREATED]: 1,
  [SUBSCRIPTION_STATUS.AUTHENTICATED]: 2,
  [SUBSCRIPTION_STATUS.ACTIVE]: 3,
  [SUBSCRIPTION_STATUS.PENDING]: 3,
  [SUBSCRIPTION_STATUS.PAST_DUE]: 3,
  [SUBSCRIPTION_STATUS.HALTED]: 3,
  [SUBSCRIPTION_STATUS.CANCELLED]: 4,
  [SUBSCRIPTION_STATUS.EXPIRED]: 5,
};

export function mapRazorpayStatusToInternal(rzpStatus) {
  const normalized = String(rzpStatus || '').toLowerCase();
  switch (normalized) {
    case 'created':
      return SUBSCRIPTION_STATUS.CREATED;
    case 'authenticated':
      return SUBSCRIPTION_STATUS.AUTHENTICATED;
    case 'active':
      return SUBSCRIPTION_STATUS.ACTIVE;
    case 'pending':
      return SUBSCRIPTION_STATUS.PENDING;
    case 'halted':
    case 'paused':
      return SUBSCRIPTION_STATUS.HALTED;
    case 'cancelled':
      return SUBSCRIPTION_STATUS.CANCELLED;
    case 'completed':
    case 'expired':
      return SUBSCRIPTION_STATUS.EXPIRED;
    default:
      return SUBSCRIPTION_STATUS.PENDING;
  }
}

export function canTransitionLifecycle(currentStatus, nextStatus, { eventAt = null, lastEventAt = null } = {}) {
  if (!currentStatus) return true;
  if (eventAt && lastEventAt && new Date(eventAt) < new Date(lastEventAt)) {
    return false;
  }
  if (currentStatus === nextStatus) return true;
  if (currentStatus === SUBSCRIPTION_STATUS.EXPIRED) {
    return false;
  }
  const currentWeight = STATUS_TRANSITION_WEIGHT[currentStatus] || 0;
  const nextWeight = STATUS_TRANSITION_WEIGHT[nextStatus] || 0;
  // Allow recovery transitions among active/pending/past_due/halted, block regression back to CREATED/AUTHENTICATED
  if (currentWeight >= 3 && nextWeight < 3) {
    return false;
  }
  return true;
}

export function addBillingInterval(date, interval = 'month') {
  const d = new Date(date);
  if (interval === 'year') {
    d.setUTCFullYear(d.getUTCFullYear() + 1);
  } else {
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return d;
}

/**
 * Determine whether a subscription grants paid-tier entitlements at `now`.
 */
export function isSubscriptionGrantingAccess(subscription, now = new Date()) {
  if (!subscription) return false;
  const periodEnd = subscription.currentPeriodEnd ? new Date(subscription.currentPeriodEnd) : null;

  if (subscription.status === SUBSCRIPTION_STATUS.ACTIVE) {
    return !periodEnd || periodEnd > now;
  }

  if (
    subscription.status === SUBSCRIPTION_STATUS.CANCELLED &&
    subscription.cancelAtPeriodEnd &&
    periodEnd &&
    periodEnd > now
  ) {
    return true;
  }

  return false;
}

/**
 * Compute the current monthly usage window anchored to the subscription's start date
 * so monthly usage resets automatically every month (including within annual plans).
 */
export function computeUsageCycleWindow(subscription, now = new Date()) {
  const anchor = subscription?.currentPeriodStart
    ? new Date(subscription.currentPeriodStart)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  let start = new Date(anchor);
  if (start > now) {
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  }

  let next = addBillingInterval(start, 'month');
  let guard = 0;
  while (next <= now && guard < 240) {
    start = next;
    next = addBillingInterval(start, 'month');
    guard += 1;
  }

  const billingPeriod = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}-${String(
    start.getUTCDate()
  ).padStart(2, '0')}`;

  return {
    billingPeriod,
    periodStart: start,
    periodEnd: next,
  };
}

export function getPlanTierRank(tier) {
  switch (tier) {
    case PLAN_TIERS.ENTERPRISE:
      return 3;
    case PLAN_TIERS.PRO:
      return 2;
    case PLAN_TIERS.FREE:
    default:
      return 1;
  }
}
