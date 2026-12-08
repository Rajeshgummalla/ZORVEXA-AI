import { PAYMENT_PROVIDERS } from '@devcrew/shared-types';
import { env } from '../../../config/env.js';
import { AppError } from '../../../utils/appError.js';
import { createRazorpayProvider } from './razorpay.provider.js';

let defaultRazorpayProvider = null;

export function getPaymentProvider(providerName = env.PAYMENT_PROVIDER) {
  if (providerName === PAYMENT_PROVIDERS.RAZORPAY) {
    if (!defaultRazorpayProvider) {
      defaultRazorpayProvider = createRazorpayProvider();
    }
    return defaultRazorpayProvider;
  }

  throw new AppError(
    `Payment provider '${providerName}' is not enabled yet`,
    501,
    'UNSUPPORTED_PAYMENT_PROVIDER'
  );
}
