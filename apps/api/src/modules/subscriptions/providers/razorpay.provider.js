import crypto from 'node:crypto';
import axios from 'axios';
import { PAYMENT_PROVIDERS } from '@devcrew/shared-types';
import { env } from '../../../config/env.js';
import { AppError } from '../../../utils/appError.js';
import { BasePaymentProvider } from './paymentProvider.interface.js';

function timingSafeHexCompare(a, b) {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createRazorpayProvider({
  keyId = env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID || '',
  keySecret = env.RAZORPAY_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET || '',
  webhookSecret = env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET || '',
  httpClient = null,
} = {}) {
  const client =
    httpClient ||
    axios.create({
      baseURL: 'https://api.razorpay.com/v1',
      timeout: 15000,
      proxy: false,
    });

  function assertConfigured() {
    if (!keyId || !keySecret) {
      throw new AppError(
        'Razorpay payment gateway credentials are not configured on the server',
        503,
        'PAYMENT_PROVIDER_NOT_CONFIGURED'
      );
    }
  }

  function authHeader() {
    assertConfigured();
    const token = Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64');
    return { Authorization: `Basic ${token}` };
  }

  function wrapProviderError(error, fallbackMessage) {
    if (error instanceof AppError) {
      return error;
    }
    const rzpDesc =
      error.response?.data?.error?.description ||
      error.response?.data?.error?.reason ||
      (typeof error.response?.data?.error === 'string' ? error.response.data.error : '') ||
      error.message;
    const status = error.response?.status && error.response.status >= 400 ? 502 : 502;
    const err = new AppError(rzpDesc || fallbackMessage, status, 'PAYMENT_PROVIDER_ERROR');
    err.providerStatus = error.response?.status || null;
    return err;
  }

  class RazorpayProvider extends BasePaymentProvider {
    constructor() {
      super(PAYMENT_PROVIDERS.RAZORPAY);
    }

    isConfigured() {
      return Boolean(keyId && keySecret);
    }

    getPublicConfig() {
      const effectiveWebhookSecret =
        webhookSecret || env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET || '';
      return {
        provider: PAYMENT_PROVIDERS.RAZORPAY,
        configured: this.isConfigured(),
        keyId: this.isConfigured() ? keyId : '',
        webhookConfigured: Boolean(effectiveWebhookSecret),
      };
    }

    async createPlan({ name, description = '', amount, currency = 'INR', billingInterval = 'month' }) {
      try {
        const res = await client.post(
          '/plans',
          {
            period: billingInterval === 'year' ? 'yearly' : 'monthly',
            interval: 1,
            item: {
              name: name || 'ZORVEXA AI Plan',
              amount,
              currency,
              description: description || `ZORVEXA AI ${name} subscription`,
            },
          },
          { headers: authHeader() }
        );
        return {
          providerPlanId: res.data.id,
          raw: res.data,
        };
      } catch (error) {
        throw wrapProviderError(error, 'Failed to create Razorpay plan');
      }
    }

    async createCustomer({ name, email }) {
      try {
        const res = await client.post(
          '/customers',
          {
            name: name || 'ZORVEXA User',
            email,
            fail_existing: '0',
          },
          { headers: authHeader() }
        );
        return {
          providerCustomerId: res.data.id,
          raw: res.data,
        };
      } catch (error) {
        throw wrapProviderError(error, 'Failed to create Razorpay customer');
      }
    }

    async createSubscription({
      providerPlanId,
      customerId = '',
      totalCount = 120,
      quantity = 1,
      customerNotify = 1,
      notes = {},
    }) {
      assertConfigured();
      if (!providerPlanId) {
        throw new AppError(
          'This plan is not yet linked to a Razorpay plan ID',
          400,
          'PROVIDER_PLAN_NOT_CONFIGURED'
        );
      }
      try {
        const body = {
          plan_id: providerPlanId,
          total_count: totalCount,
          quantity,
          customer_notify: customerNotify,
          notes,
        };
        if (customerId) {
          body.customer_id = customerId;
        }
        const res = await client.post('/subscriptions', body, { headers: authHeader() });
        const sub = res.data;
        return {
          providerSubscriptionId: sub.id,
          providerCustomerId: sub.customer_id || '',
          status: sub.status,
          shortUrl: sub.short_url || '',
          currentStart: sub.current_start ? new Date(sub.current_start * 1000) : null,
          currentEnd: sub.current_end ? new Date(sub.current_end * 1000) : null,
          raw: sub,
        };
      } catch (error) {
        throw wrapProviderError(error, 'Failed to create Razorpay subscription');
      }
    }

    async fetchSubscription(providerSubscriptionId) {
      try {
        const res = await client.get(`/subscriptions/${encodeURIComponent(providerSubscriptionId)}`, {
          headers: authHeader(),
        });
        const sub = res.data;
        return {
          providerSubscriptionId: sub.id,
          providerCustomerId: sub.customer_id || '',
          providerPlanId: sub.plan_id || '',
          status: sub.status,
          currentStart: sub.current_start ? new Date(sub.current_start * 1000) : null,
          currentEnd: sub.current_end ? new Date(sub.current_end * 1000) : null,
          endedAt: sub.ended_at ? new Date(sub.ended_at * 1000) : null,
          raw: sub,
        };
      } catch (error) {
        throw wrapProviderError(error, 'Failed to fetch Razorpay subscription');
      }
    }

    async cancelSubscription(providerSubscriptionId, { cancelAtPeriodEnd = true } = {}) {
      try {
        const res = await client.post(
          `/subscriptions/${encodeURIComponent(providerSubscriptionId)}/cancel`,
          { cancel_at_cycle_end: cancelAtPeriodEnd ? 1 : 0 },
          { headers: authHeader() }
        );
        const sub = res.data;
        return {
          providerSubscriptionId: sub.id,
          status: sub.status,
          currentEnd: sub.current_end ? new Date(sub.current_end * 1000) : null,
          endedAt: sub.ended_at ? new Date(sub.ended_at * 1000) : null,
          raw: sub,
        };
      } catch (error) {
        throw wrapProviderError(error, 'Failed to cancel Razorpay subscription');
      }
    }

    async updateSubscription(
      providerSubscriptionId,
      { providerPlanId, scheduleChangeAt = 'now', quantity = 1 }
    ) {
      assertConfigured();
      if (!providerPlanId) {
        throw new AppError(
          'Target plan is not linked to a Razorpay plan ID',
          400,
          'PROVIDER_PLAN_NOT_CONFIGURED'
        );
      }
      try {
        const res = await client.patch(
          `/subscriptions/${encodeURIComponent(providerSubscriptionId)}`,
          {
            plan_id: providerPlanId,
            schedule_change_at: scheduleChangeAt,
            quantity,
            customer_notify: 1,
          },
          { headers: authHeader() }
        );
        const sub = res.data;
        return {
          providerSubscriptionId: sub.id,
          providerPlanId: sub.plan_id || providerPlanId,
          status: sub.status,
          hasScheduledChanges: Boolean(sub.has_scheduled_changes),
          currentStart: sub.current_start ? new Date(sub.current_start * 1000) : null,
          currentEnd: sub.current_end ? new Date(sub.current_end * 1000) : null,
          raw: sub,
        };
      } catch (error) {
        throw wrapProviderError(error, 'Failed to update Razorpay subscription plan');
      }
    }

    async fetchPayment(providerPaymentId) {
      try {
        const res = await client.get(`/payments/${encodeURIComponent(providerPaymentId)}`, {
          headers: authHeader(),
        });
        const p = res.data;
        return {
          providerPaymentId: p.id,
          providerInvoiceId: p.invoice_id || '',
          providerOrderId: p.order_id || '',
          amount: p.amount,
          currency: p.currency,
          status: p.status,
          method: p.method || '',
          captured: Boolean(p.captured),
          paidAt: p.created_at ? new Date(p.created_at * 1000) : new Date(),
          errorDescription: p.error_description || '',
          raw: p,
        };
      } catch (error) {
        throw wrapProviderError(error, 'Failed to fetch Razorpay payment');
      }
    }

    async fetchSubscriptionInvoices(providerSubscriptionId) {
      try {
        const res = await client.get('/invoices', {
          params: { subscription_id: providerSubscriptionId },
          headers: authHeader(),
        });
        return (res.data?.items || []).map((inv) => ({
          providerInvoiceId: inv.id,
          invoiceNumber: inv.invoice_number || inv.id,
          shortUrl: inv.short_url || '',
          status: inv.status,
          amount: inv.amount,
          currency: inv.currency,
          billingPeriodStart: inv.billing_start ? new Date(inv.billing_start * 1000) : null,
          billingPeriodEnd: inv.billing_end ? new Date(inv.billing_end * 1000) : null,
        }));
      } catch (error) {
        throw wrapProviderError(error, 'Failed to fetch Razorpay invoices');
      }
    }

    async createOrder({ amount, currency = 'INR', receipt = '', notes = {} }) {
      assertConfigured();
      try {
        const res = await client.post(
          '/orders',
          {
            amount,
            currency,
            receipt: receipt || `rcpt_${Date.now()}`,
            payment_capture: 1,
            notes,
          },
          { headers: authHeader() }
        );
        return {
          providerOrderId: res.data.id,
          amount: res.data.amount,
          currency: res.data.currency,
          status: res.data.status,
          raw: res.data,
        };
      } catch (error) {
        throw wrapProviderError(error, 'Failed to create Razorpay order');
      }
    }

    async fetchOrderPayments(providerOrderId) {
      assertConfigured();
      try {
        const res = await client.get(`/orders/${encodeURIComponent(providerOrderId)}/payments`, {
          headers: authHeader(),
        });
        return (res.data?.items || []).map((p) => ({
          providerPaymentId: p.id,
          providerOrderId: p.order_id || providerOrderId,
          amount: p.amount,
          currency: p.currency,
          status: p.status,
          method: p.method || '',
          captured: Boolean(p.captured),
          paidAt: p.created_at ? new Date(p.created_at * 1000) : new Date(),
        }));
      } catch (error) {
        throw wrapProviderError(error, 'Failed to fetch Razorpay order payments');
      }
    }

    /**
     * Razorpay checkout signature verification:
     * - Subscriptions: HMAC_SHA256(razorpay_payment_id + '|' + razorpay_subscription_id, RAZORPAY_KEY_SECRET)
     * - Orders fallback: HMAC_SHA256(razorpay_order_id + '|' + razorpay_payment_id, RAZORPAY_KEY_SECRET)
     */
    verifyCheckoutSignature({ paymentId, subscriptionId = '', orderId = '', signature }) {
      if (!keySecret || !paymentId || !signature || (!subscriptionId && !orderId)) {
        return false;
      }
      const payload = orderId ? `${orderId}|${paymentId}` : `${paymentId}|${subscriptionId}`;
      const expected = crypto
        .createHmac('sha256', keySecret)
        .update(payload)
        .digest('hex');
      return timingSafeHexCompare(expected, signature);
    }

    /**
     * Razorpay webhook signature verification using raw request body:
     * HMAC_SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET)
     */
    verifyWebhookSignature(rawBody, signatureHeader) {
      const effectiveSecret = webhookSecret || env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET || '';
      if (!effectiveSecret || !rawBody || !signatureHeader) {
        return false;
      }
      const expected = crypto
        .createHmac('sha256', effectiveSecret)
        .update(rawBody)
        .digest('hex');
      return timingSafeHexCompare(expected, signatureHeader);
    }
  }

  return new RazorpayProvider();
}
