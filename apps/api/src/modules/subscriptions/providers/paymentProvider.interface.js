import { AppError } from '../../../utils/appError.js';

/**
 * Abstract payment provider contract so Razorpay, Stripe, or other providers
 * can be swapped without modifying billing business logic.
 */
export class BasePaymentProvider {
  constructor(providerName) {
    this.providerName = providerName;
  }

  isConfigured() {
    return false;
  }

  getPublicConfig() {
    return {
      provider: this.providerName,
      configured: false,
    };
  }

  async createCustomer() {
    throw new AppError(`${this.providerName}: createCustomer not implemented`, 501, 'NOT_IMPLEMENTED');
  }

  async createPlan() {
    throw new AppError(`${this.providerName}: createPlan not implemented`, 501, 'NOT_IMPLEMENTED');
  }

  async createSubscription() {
    throw new AppError(
      `${this.providerName}: createSubscription not implemented`,
      501,
      'NOT_IMPLEMENTED'
    );
  }

  async fetchSubscription() {
    throw new AppError(
      `${this.providerName}: fetchSubscription not implemented`,
      501,
      'NOT_IMPLEMENTED'
    );
  }

  async cancelSubscription() {
    throw new AppError(
      `${this.providerName}: cancelSubscription not implemented`,
      501,
      'NOT_IMPLEMENTED'
    );
  }

  async updateSubscription() {
    throw new AppError(
      `${this.providerName}: updateSubscription not implemented`,
      501,
      'NOT_IMPLEMENTED'
    );
  }

  async fetchPayment() {
    throw new AppError(`${this.providerName}: fetchPayment not implemented`, 501, 'NOT_IMPLEMENTED');
  }

  async fetchSubscriptionInvoices() {
    throw new AppError(
      `${this.providerName}: fetchSubscriptionInvoices not implemented`,
      501,
      'NOT_IMPLEMENTED'
    );
  }

  verifyCheckoutSignature() {
    return false;
  }

  verifyWebhookSignature() {
    return false;
  }
}
