import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import authReducer from '../features/auth/authSlice.js';
import healthReducer from '../features/health/healthSlice.js';
import subscriptionReducer from '../features/billing/subscriptionSlice.js';
import { PricingPage } from '../features/billing/PricingPage.jsx';
import { BillingDashboardPage } from '../features/billing/BillingDashboardPage.jsx';
import { PaywallModal } from '../features/billing/PaywallModal.jsx';
import { ProfilePage } from '../features/profile/ProfilePage.jsx';
import * as apiClient from '../services/apiClient.js';

const MOCK_PLANS = [
  {
    id: 'plan-free',
    name: 'Free',
    slug: 'free',
    tier: 'free',
    price: 0,
    currency: 'INR',
    billingInterval: 'month',
    description: 'Basic tools',
    featureHighlights: ['30 AI messages / month', '5 code generations / month'],
    usageLimits: {
      aiMessagesPerMonth: 30,
      codeGenerationsPerMonth: 5,
      maxProjects: 1,
      agentAuditsPerMonth: 0,
      voiceAiPerMonth: 0,
    },
    features: { allSixAgents: false, voiceAi: false },
  },
  {
    id: 'plan-pro-m',
    name: 'Pro',
    slug: 'pro-monthly',
    tier: 'pro',
    price: 149900,
    currency: 'INR',
    billingInterval: 'month',
    highlighted: true,
    description: 'Full 6-agent AI suite',
    featureHighlights: ['1,000 AI messages / month', 'All 6 AI agents & Voice AI'],
    usageLimits: {
      aiMessagesPerMonth: 1000,
      codeGenerationsPerMonth: 200,
      maxProjects: 10,
      agentAuditsPerMonth: 100,
      voiceAiPerMonth: 300,
    },
    features: { allSixAgents: true, voiceAi: true },
  },
];

function renderWithBillingStore(ui, preloaded = {}) {
  const store = configureStore({
    reducer: {
      auth: authReducer,
      health: healthReducer,
      subscription: subscriptionReducer,
    },
    preloadedState: {
      auth: {
        user: { id: 'u1', name: 'Ada', email: 'ada@zorvexa.ai', role: 'developer' },
        accessToken: 'jwt-token',
        initializing: false,
        loading: false,
        error: null,
        ...preloaded.auth,
      },
      subscription: preloaded.subscription,
    },
  });

  return { store, ...render(<Provider store={store}>{ui}</Provider>) };
}

describe('16. Frontend Pricing, Razorpay Checkout, Billing Dashboard & Paywall UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, 'fetchSubscriptionPlansRequest').mockResolvedValue({
      data: { plans: MOCK_PLANS },
    });
    vi.spyOn(apiClient, 'fetchCurrentSubscriptionRequest').mockResolvedValue({
      data: {
        subscription: {
          id: 'sub1',
          status: 'ACTIVE',
          provider: 'internal',
          currentPeriodStart: '2026-12-01T00:00:00.000Z',
          currentPeriodEnd: '2027-01-01T00:00:00.000Z',
        },
        plan: MOCK_PLANS[0],
        effectiveTier: 'free',
        features: MOCK_PLANS[0].features,
        usageLimits: MOCK_PLANS[0].usageLimits,
        paymentProvider: {
          provider: 'razorpay',
          configured: true,
          keyId: 'rzp_test_key',
        },
        upiQr: {
          enabled: true,
          vpa: 'g.ganapathirajesh@ptyes',
          payeeName: 'Gummalla Ganapathirajesh',
          qrImageUrl: '/upi-qr.jpg',
        },
        pendingUpiRequests: [],
      },
    });
    vi.spyOn(apiClient, 'fetchSubscriptionUsageRequest').mockResolvedValue({
      data: {
        periodEnd: '2027-01-01T00:00:00.000Z',
        metrics: {
          ai_messages: { used: 12, limit: 30 },
          code_generations: { used: 5, limit: 5 },
          projects: { used: 1, limit: 1 },
          agent_audits: { used: 0, limit: 0 },
          voice_ai: { used: 0, limit: 0 },
        },
      },
    });
    vi.spyOn(apiClient, 'fetchPaymentHistoryRequest').mockResolvedValue({
      data: [],
      meta: { pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } },
    });
  });

  it('completes Razorpay checkout success, verifies payment on backend, and updates UI status', async () => {
    vi.spyOn(apiClient, 'createSubscriptionCheckoutRequest').mockResolvedValue({
      data: {
        subscriptionId: 'sub_local_pro',
        providerSubscriptionId: 'sub_rzp_pro_123',
        keyId: 'rzp_test_key',
        plan: MOCK_PLANS[1],
        prefill: { name: 'Ada', email: 'ada@zorvexa.ai' },
      },
    });

    const verifySpy = vi
      .spyOn(apiClient, 'verifySubscriptionPaymentRequest')
      .mockResolvedValue({
        data: {
          verified: true,
          effectiveTier: 'pro',
          plan: MOCK_PLANS[1],
          subscription: { id: 'sub_local_pro', status: 'ACTIVE' },
        },
      });

    window.Razorpay = vi.fn((options) => ({
      on: vi.fn(),
      open: () => {
        options.handler({
          razorpay_payment_id: 'pay_rzp_success_001',
          razorpay_subscription_id: 'sub_rzp_pro_123',
          razorpay_signature: 'valid_hmac_signature_hex',
        });
      },
    }));

    renderWithBillingStore(
      <MemoryRouter>
        <PricingPage />
      </MemoryRouter>
    );

    const upgradeBtn = await screen.findByRole('button', { name: /upgrade to pro/i });
    fireEvent.click(upgradeBtn);

    await waitFor(() => {
      expect(window.Razorpay).toHaveBeenCalledWith(
        expect.objectContaining({
          subscription_id: 'sub_rzp_pro_123',
          config: expect.objectContaining({
            display: expect.objectContaining({
              sequence: ['block.upi_qr'],
              blocks: expect.objectContaining({
                upi_qr: expect.objectContaining({
                  instruments: [
                    expect.objectContaining({
                      method: 'upi',
                      flows: ['qr', 'intent', 'collect'],
                    }),
                  ],
                }),
              }),
            }),
          }),
        })
      );
      expect(verifySpy).toHaveBeenCalledWith({
        razorpayPaymentId: 'pay_rzp_success_001',
        razorpaySubscriptionId: 'sub_rzp_pro_123',
        razorpayOrderId: '',
        razorpaySignature: 'valid_hmac_signature_hex',
      });
    });

    expect(
      await screen.findByText(/payment verified and subscription activated/i)
    ).toBeInTheDocument();
  });

  it('handles Razorpay payment failure gracefully without activating subscription', async () => {
    vi.spyOn(apiClient, 'createSubscriptionCheckoutRequest').mockResolvedValue({
      data: {
        subscriptionId: 'sub_local_pro',
        providerSubscriptionId: 'sub_rzp_pro_fail',
        keyId: 'rzp_test_key',
        plan: MOCK_PLANS[1],
      },
    });
    const verifySpy = vi.spyOn(apiClient, 'verifySubscriptionPaymentRequest');

    window.Razorpay = vi.fn(() => {
      const handlers = {};
      return {
        on: (event, cb) => {
          handlers[event] = cb;
        },
        open: () => {
          handlers['payment.failed']?.({
            error: { description: 'Card declined by bank' },
          });
        },
      };
    });

    renderWithBillingStore(
      <MemoryRouter>
        <PricingPage />
      </MemoryRouter>
    );

    const upgradeBtn = await screen.findByRole('button', { name: /upgrade to pro/i });
    fireEvent.click(upgradeBtn);

    expect(await screen.findByText(/card declined by bank/i)).toBeInTheDocument();
    expect(verifySpy).not.toHaveBeenCalled();
  });

  it('renders BillingDashboardPage live usage quotas and PaywallModal upgrade callout', async () => {
    renderWithBillingStore(
      <MemoryRouter>
        <BillingDashboardPage />
        <PaywallModal
          paywall={{
            code: 'USAGE_LIMIT_EXCEEDED',
            message: 'Monthly code generations limit reached (5/5) on your Free plan.',
            details: {
              feature: 'code_generations',
              used: 5,
              limit: 5,
              currentTier: 'free',
              requiredPlan: 'pro',
            },
          }}
          onClose={vi.fn()}
        />
      </MemoryRouter>
    );

    expect(await screen.findByText(/monthly usage quotas/i)).toBeInTheDocument();
    expect(await screen.findByText(/12/i)).toBeInTheDocument();
    expect(screen.getByText(/monthly usage limit reached/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /upgrade to pro/i })).toHaveAttribute('href', '/pricing');
  });

  it('renders Account section (ProfilePage) with Razorpay payment section, UPI QR modal & UTR submission', async () => {
    const submitSpy = vi
      .spyOn(apiClient, 'submitUpiQrPaymentRequest')
      .mockResolvedValue({
        data: {
          submitted: true,
          approvalRequired: true,
          payment: { id: 'p1', status: 'created' },
        },
      });

    renderWithBillingStore(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    );

    expect(
      await screen.findByRole('heading', { name: /^account subscription$/i })
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/payment section — razorpay & upi qr/i)
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: /^razorpay subscriptions$/i })
    ).toBeInTheDocument();
    expect(await screen.findByText(/included plan capabilities/i)).toBeInTheDocument();
    expect(await screen.findByText(/monthly usage quotas/i)).toBeInTheDocument();
    expect(await screen.findByText(/payment history & invoices/i)).toBeInTheDocument();
    expect(await screen.findByText('g.ganapathirajesh@ptyes')).toBeInTheDocument();

    const payQrBtn = await screen.findByRole('button', {
      name: /pay via upi qr & submit utr/i,
    });
    fireEvent.click(payQrBtn);

    const utrInput = await screen.findByLabelText(/upi utr \/ reference number/i);
    fireEvent.change(utrInput, { target: { value: '434219876543' } });
    fireEvent.click(screen.getByRole('button', { name: /submit utr for verification/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith({
        planSlug: 'pro-monthly',
        utrNumber: '434219876543',
      });
    });

    expect(
      await screen.findByText(/your plan will activate once an administrator verifies the payment/i)
    ).toBeInTheDocument();
  });

  it('disables Razorpay checkout button cleanly when Razorpay keys are not configured while keeping Direct UPI QR active', async () => {
    vi.spyOn(apiClient, 'fetchCurrentSubscriptionRequest').mockResolvedValue({
      data: {
        subscription: {
          id: 'sub1',
          status: 'ACTIVE',
          provider: 'internal',
          currentPeriodStart: '2026-12-01T00:00:00.000Z',
          currentPeriodEnd: '2027-01-01T00:00:00.000Z',
        },
        plan: MOCK_PLANS[0],
        effectiveTier: 'free',
        features: MOCK_PLANS[0].features,
        usageLimits: MOCK_PLANS[0].usageLimits,
        paymentProvider: {
          provider: 'razorpay',
          configured: false,
          keyId: '',
        },
        upiQr: {
          enabled: true,
          vpa: 'g.ganapathirajesh@ptyes',
          payeeName: 'Gummalla Ganapathirajesh',
          qrImageUrl: '/upi-qr.jpg',
        },
        pendingUpiRequests: [],
      },
    });

    const checkoutSpy = vi.spyOn(apiClient, 'createSubscriptionCheckoutRequest');

    renderWithBillingStore(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    );

    const disabledBtn = await screen.findByRole('button', {
      name: /add razorpay keys in \.env to enable/i,
    });
    expect(disabledBtn).toBeDisabled();
    fireEvent.click(disabledBtn);
    expect(checkoutSpy).not.toHaveBeenCalled();

    const payQrBtn = await screen.findByRole('button', {
      name: /pay via upi qr & submit utr/i,
    });
    expect(payQrBtn).not.toBeDisabled();
  });
});
