import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Loader2,
  QrCode,
  Sparkles,
  X,
} from 'lucide-react';
import {
  changeSubscriptionPlan,
  fetchCurrentSubscription,
  fetchPlans,
} from './subscriptionSlice.js';
import { useRazorpayCheckout } from './useRazorpayCheckout.js';
import { UpiQrPaymentModal } from './UpiQrPaymentModal.jsx';

function formatMoney(amountMinor, currency = 'INR') {
  if (!amountMinor) return currency === 'INR' ? '₹0' : '$0';
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(0)}`;
  }
}

function formatLimitValue(val) {
  if (val === -1 || val === null || val === undefined) return 'Unlimited / Custom';
  if (val === 0) return 'Not included';
  return val.toLocaleString();
}

const COMPARISON_ROWS = [
  { key: 'aiMessagesPerMonth', type: 'limit', label: 'AI Messages / month' },
  { key: 'codeGenerationsPerMonth', type: 'limit', label: 'Code Generations / month' },
  { key: 'maxProjects', type: 'limit', label: 'Projects' },
  { key: 'agentAuditsPerMonth', type: 'limit', label: 'Six-Agent Audits / month' },
  { key: 'voiceAiPerMonth', type: 'limit', label: 'Voice AI Requests / month' },
  { key: 'allSixAgents', type: 'feature', label: 'All Six Specialized AI Agents' },
  { key: 'securityAnalysis', type: 'feature', label: 'Security & Vulnerability Analysis' },
  { key: 'performanceAnalysis', type: 'feature', label: 'Performance Bottleneck Analysis' },
  { key: 'voiceAi', type: 'feature', label: 'Voice AI & Realtime WebRTC Mode' },
  { key: 'priorityProcessing', type: 'feature', label: 'Priority AI Queue Processing' },
  { key: 'extendedHistory', type: 'feature', label: 'Extended Conversation History' },
  { key: 'teamSupport', type: 'feature', label: 'Team & Organization Workspaces' },
  { key: 'sharedProjects', type: 'feature', label: 'Shared Projects & Org Admin' },
  { key: 'prioritySupport', type: 'feature', label: 'Priority Support & Custom Billing' },
];

export function PricingPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, accessToken } = useSelector((state) => state.auth);
  const {
    plans,
    plansLoading,
    effectivePlan,
    currentSubscription,
    paymentProvider,
    upiQr,
    mutating,
    error,
  } = useSelector((state) => state.subscription);

  const [interval, setInterval] = useState('month');
  const [actionMsg, setActionMsg] = useState('');
  const [actionError, setActionError] = useState('');
  const [upiModalPlan, setUpiModalPlan] = useState(null);

  const {
    status: checkoutStatus,
    message: checkoutMessage,
    error: checkoutError,
    startCheckout,
    resetCheckoutStatus,
  } = useRazorpayCheckout();

  const isAuthenticated = Boolean(user && accessToken);

  useEffect(() => {
    dispatch(fetchPlans());
    if (isAuthenticated) {
      dispatch(fetchCurrentSubscription());
    }
  }, [dispatch, isAuthenticated]);

  const visiblePlans = useMemo(() => {
    return (plans || []).filter(
      (p) => p.tier === 'free' || p.billingInterval === interval
    );
  }, [plans, interval]);

  const currentSlug = effectivePlan?.slug || '';
  const hasPaidActiveSub =
    currentSubscription &&
    effectivePlan?.tier !== 'free' &&
    currentSubscription.provider === 'razorpay' &&
    ['ACTIVE', 'AUTHENTICATED', 'PENDING'].includes(currentSubscription.status);

  const handleSelectPlan = async (plan) => {
    setActionMsg('');
    setActionError('');
    resetCheckoutStatus();

    if (!isAuthenticated) {
      navigate('/register');
      return;
    }

    if (plan.slug === currentSlug) {
      return;
    }

    const isOrderModeSub =
      currentSubscription?.metadata?.checkoutMode === 'order' ||
      String(currentSubscription?.providerSubscriptionId || '').startsWith('order_');

    if (hasPaidActiveSub && (plan.tier === 'free' || !isOrderModeSub)) {
      const res = await dispatch(changeSubscriptionPlan({ targetPlanSlug: plan.slug }));
      if (changeSubscriptionPlan.fulfilled.match(res)) {
        setActionMsg(
          plan.tier === 'free'
            ? 'Downgrade to Free scheduled at the end of your current billing period.'
            : `Subscription updated to ${plan.name}.`
        );
        return;
      }
      setActionError(res.payload || 'Unable to change plan');
      return;
    }

    if (plan.tier === 'free') {
      return;
    }

    if (paymentProvider && !paymentProvider.configured) {
      if (upiQr?.enabled) {
        setUpiModalPlan(plan);
        setActionMsg(
          'Razorpay API keys are not configured in .env yet — complete payment via Direct UPI QR.'
        );
      } else {
        setActionError(
          'Razorpay API keys (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are not configured on the server.'
        );
      }
      return;
    }

    await startCheckout(plan.slug);
  };

  const bannerError = checkoutError || actionError || error;
  const bannerMessage = checkoutMessage || actionMsg;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6">
      <div className="flex flex-col justify-between gap-4 border-b border-borderSubtle pb-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Link
              to={isAuthenticated ? '/billing' : '/home'}
              className="inline-flex items-center gap-1 hover:text-accentCyan"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isAuthenticated ? 'Back to Billing' : 'Back to Home'}
            </Link>
          </div>
          <h1 className="mt-2 text-2xl font-semibold text-white">
            ZORVEXA AI Plans & Pricing
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Scale from solo coding intelligence to full six-agent audits and team administration.
            Supports Razorpay UPI QR, UPI AutoPay, cards, and netbanking.
          </p>
        </div>

        <div
          role="group"
          aria-label="Billing interval selector"
          className="inline-flex items-center rounded-xl border border-borderSubtle bg-surface p-1"
        >
          <button
            type="button"
            onClick={() => setInterval('month')}
            className={`rounded-lg px-4 py-2 text-xs font-medium transition ${
              interval === 'month'
                ? 'bg-accentBlue text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setInterval('year')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition ${
              interval === 'year'
                ? 'bg-accentBlue text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Yearly
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              2 months free
            </span>
          </button>
        </div>
      </div>

      {bannerError && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{bannerError}</span>
        </div>
      )}

      {bannerMessage && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-xl border p-4 text-xs ${
            checkoutStatus === 'cancelled'
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {checkoutStatus === 'creating' || checkoutStatus === 'verifying' ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{bannerMessage}</span>
        </div>
      )}

      {plansLoading && visiblePlans.length === 0 ? (
        <div className="flex items-center justify-center rounded-2xl border border-borderSubtle bg-surface py-16 text-sm text-slate-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-accentCyan" />
          Loading plans...
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {visiblePlans.map((plan) => {
            const isCurrent = isAuthenticated && currentSlug === plan.slug;
            const isBusy =
              mutating ||
              checkoutStatus === 'creating' ||
              checkoutStatus === 'verifying';

            let ctaLabel = 'Upgrade Now';
            if (!isAuthenticated) {
              ctaLabel = plan.tier === 'free' ? 'Start Free' : `Get ${plan.name}`;
            } else if (isCurrent) {
              ctaLabel = 'Current Plan';
            } else if (plan.tier === 'free') {
              ctaLabel = hasPaidActiveSub ? 'Downgrade to Free' : 'Included';
            } else if (hasPaidActiveSub) {
              ctaLabel = `Switch to ${plan.name}`;
            } else {
              ctaLabel = `Upgrade to ${plan.name}`;
            }

            return (
              <div
                key={plan.slug}
                className={`flex flex-col justify-between rounded-2xl border p-6 transition ${
                  plan.highlighted
                    ? 'border-accentBlue/60 bg-surface shadow-xl shadow-accentBlue/10'
                    : 'border-borderSubtle bg-surface/80'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold text-white">{plan.name}</h2>
                    {isCurrent ? (
                      <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        CURRENT PLAN
                      </span>
                    ) : (
                      plan.highlighted && (
                        <span className="rounded-full bg-accentBlue/20 px-2.5 py-0.5 text-[10px] font-semibold text-accentCyan">
                          RECOMMENDED
                        </span>
                      )
                    )}
                  </div>

                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="text-3xl font-bold text-white">
                      {formatMoney(plan.price, plan.currency)}
                    </span>
                    <span className="text-xs text-slate-400">
                      /{plan.billingInterval === 'year' ? 'year' : 'month'}
                    </span>
                  </div>

                  <p className="mt-2 min-h-[36px] text-xs leading-relaxed text-slate-400">
                    {plan.description}
                  </p>

                  <ul className="mt-6 space-y-2.5 text-xs text-slate-300">
                    {(plan.featureHighlights || []).map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accentCyan" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-8 space-y-2">
                  <button
                    type="button"
                    disabled={isCurrent || isBusy || (isAuthenticated && plan.tier === 'free' && !hasPaidActiveSub)}
                    onClick={() => handleSelectPlan(plan)}
                    className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      plan.highlighted && !isCurrent
                        ? 'bg-gradient-to-r from-accentBlue to-accentCyan text-slate-950 hover:brightness-110'
                        : 'border border-borderSubtle bg-panel text-white hover:border-accentCyan/50'
                    }`}
                  >
                    {plan.highlighted && !isCurrent && <Sparkles className="h-3.5 w-3.5" />}
                    {ctaLabel}
                  </button>

                  {isAuthenticated &&
                    plan.tier !== 'free' &&
                    !isCurrent &&
                    upiQr?.enabled && (
                      <button
                        type="button"
                        onClick={() => setUpiModalPlan(plan)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-borderSubtle bg-panel px-4 py-2 text-[11px] font-medium text-slate-200 hover:border-accentCyan/50"
                      >
                        <QrCode className="h-3.5 w-3.5 text-accentCyan" />
                        Pay via UPI QR
                      </button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {visiblePlans.length > 0 && (
        <div className="rounded-2xl border border-borderSubtle bg-surface p-6">
          <h3 className="text-sm font-semibold text-white">Feature & Quota Comparison</h3>
          <p className="mt-1 text-xs text-slate-400">
            All limits and feature flags are dynamically enforced from the ZORVEXA AI backend.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-borderSubtle text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Capability</th>
                  {visiblePlans.map((p) => (
                    <th key={p.slug} className="py-2.5 pr-4 font-medium text-white">
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-borderSubtle">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.key} className="text-slate-300">
                    <td className="py-2.5 pr-4 font-medium text-slate-200">{row.label}</td>
                    {visiblePlans.map((p) => {
                      if (row.type === 'limit') {
                        return (
                          <td key={p.slug} className="py-2.5 pr-4 font-mono text-slate-300">
                            {formatLimitValue(p.usageLimits?.[row.key])}
                          </td>
                        );
                      }
                      const enabled = Boolean(p.features?.[row.key]);
                      return (
                        <td key={p.slug} className="py-2.5 pr-4">
                          {enabled ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <Check className="h-3.5 w-3.5" />
                              Included
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <X className="h-3.5 w-3.5" />
                              —
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <UpiQrPaymentModal
        plan={upiModalPlan}
        upiQr={upiQr}
        onClose={() => setUpiModalPlan(null)}
        onSubmitted={() => {
          setActionMsg('UPI UTR submitted! Your subscription will activate after administrator verification.');
          setUpiModalPlan(null);
        }}
      />
    </div>
  );
}
