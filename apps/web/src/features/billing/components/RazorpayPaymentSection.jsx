import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { useRazorpayCheckout } from '../useRazorpayCheckout.js';
import { UpiQrPaymentModal } from '../UpiQrPaymentModal.jsx';
import { formatBillingCurrency } from './PaymentHistoryTable.jsx';

export function RazorpayPaymentSection({
  plans = [],
  effectivePlan = null,
  paymentProvider = null,
  upiQr = null,
  onPlanChanged = null,
}) {
  const [interval, setInterval] = useState('month');
  const [selectedSlug, setSelectedSlug] = useState('');
  const [upiModalPlan, setUpiModalPlan] = useState(null);

  const {
    status: checkoutStatus,
    message: checkoutMessage,
    error: checkoutError,
    shortUrl,
    startCheckout,
    resetCheckoutStatus,
  } = useRazorpayCheckout();

  const paidPlans = useMemo(
    () =>
      (plans || []).filter(
        (p) => p.tier !== 'free' && p.price > 0 && p.billingInterval === interval
      ),
    [plans, interval]
  );

  const selectedPlan = useMemo(() => {
    return paidPlans.find((p) => p.slug === selectedSlug) || paidPlans[0] || null;
  }, [paidPlans, selectedSlug]);

  const isRazorpayConfigured = Boolean(paymentProvider?.configured);
  const isBusy = checkoutStatus === 'creating' || checkoutStatus === 'verifying';
  const isCurrentPlan = Boolean(
    selectedPlan && effectivePlan?.slug && selectedPlan.slug === effectivePlan.slug
  );

  const handleRazorpayPay = async () => {
    if (!selectedPlan || isBusy) return;
    resetCheckoutStatus();
    const result = await startCheckout(selectedPlan.slug);
    if (result?.outcome === 'success') {
      onPlanChanged?.(result.data);
    }
  };

  return (
    <div className="rounded-xl border border-borderSubtle bg-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-borderSubtle pb-4">
        <div>
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-accentBlue" />
            <h2 className="text-base font-semibold text-white">
              Payment Section — Razorpay &amp; UPI QR
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Upgrade your subscription securely via Razorpay Subscriptions or direct UPI QR scan.
          </p>
        </div>

        <div
          role="group"
          aria-label="Payment billing interval"
          className="inline-flex items-center rounded-xl border border-borderSubtle bg-panel p-1"
        >
          <button
            type="button"
            onClick={() => setInterval('month')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              interval === 'month' ? 'bg-accentBlue text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setInterval('year')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              interval === 'year' ? 'bg-accentBlue text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Yearly (Save 17%)
          </button>
        </div>
      </div>

      {/* Plan selection cards */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {paidPlans.map((plan) => {
          const active = selectedPlan?.slug === plan.slug;
          const isCurrent = effectivePlan?.slug === plan.slug;
          return (
            <button
              key={plan.slug}
              type="button"
              onClick={() => {
                setSelectedSlug(plan.slug);
                resetCheckoutStatus();
              }}
              className={`flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                active
                  ? 'border-accentCyan bg-accentBlue/10'
                  : 'border-borderSubtle bg-panel hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{plan.name}</span>
                {isCurrent ? (
                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    ACTIVE
                  </span>
                ) : (
                  plan.highlighted && (
                    <span className="rounded-full bg-accentBlue/20 px-2 py-0.5 text-[10px] font-semibold text-accentCyan">
                      POPULAR
                    </span>
                  )
                )}
              </div>
              <p className="mt-2 font-mono text-lg font-bold text-white">
                {formatBillingCurrency(plan.price, plan.currency)}
                <span className="text-xs font-normal text-slate-400">
                  /{plan.billingInterval === 'year' ? 'year' : 'month'}
                </span>
              </p>
              <p className="mt-1 text-[11px] text-slate-400">{plan.description}</p>
            </button>
          );
        })}
      </div>

      {checkoutError && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
        >
          {checkoutError}
        </div>
      )}

      {checkoutMessage && (
        <div
          role="status"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
        >
          <span className="inline-flex items-center gap-2">
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {checkoutMessage}
          </span>
          {shortUrl && (
            <a
              href={shortUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-accentCyan underline"
            >
              Open Hosted Razorpay Checkout
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {/* Payment Providers Grid */}
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {/* Complete Razorpay Checkout Card */}
        <div className="flex flex-col justify-between rounded-xl border border-accentBlue/35 bg-panel p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-accentBlue" />
                <h3 className="text-sm font-semibold text-white">Razorpay Subscriptions</h3>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  isRazorpayConfigured
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                {isRazorpayConfigured ? 'READY' : 'KEYS REQUIRED'}
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Automated recurring subscription billing with instant backend signature &amp; webhook verification.
            </p>

            <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-slate-300">
              <span className="inline-flex items-center gap-1 rounded-md border border-borderSubtle bg-surface px-2 py-1">
                <QrCode className="h-3 w-3 text-accentCyan" />
                UPI QR
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-borderSubtle bg-surface px-2 py-1">
                <Smartphone className="h-3 w-3 text-accentCyan" />
                UPI AutoPay
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-borderSubtle bg-surface px-2 py-1">
                <CreditCard className="h-3 w-3 text-accentBlue" />
                Cards
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-borderSubtle bg-surface px-2 py-1">
                <Wallet className="h-3 w-3 text-accentBlue" />
                Netbanking
              </span>
            </div>

            {!isRazorpayConfigured && (
              <div className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
                Set <code className="font-mono">RAZORPAY_KEY_ID</code>,{' '}
                <code className="font-mono">RAZORPAY_KEY_SECRET</code>, and{' '}
                <code className="font-mono">RAZORPAY_WEBHOOK_SECRET</code> in{' '}
                <code className="font-mono">.env</code> and restart the API to enable Razorpay
                Checkout (Razorpay plan IDs are created automatically).{' '}
                {upiQr?.enabled && (
                  <span className="text-accentCyan">
                    Direct UPI QR on the right is active now.
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="mt-4 space-y-2">
            <button
              type="button"
              disabled={!selectedPlan || isBusy || isCurrentPlan || !isRazorpayConfigured}
              onClick={handleRazorpayPay}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accentBlue px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {checkoutStatus === 'verifying' ? 'Verifying Payment...' : 'Opening Razorpay...'}
                </>
              ) : isCurrentPlan ? (
                'Current Active Plan'
              ) : !isRazorpayConfigured ? (
                'Add Razorpay Keys in .env to Enable'
              ) : (
                <>
                  <CreditCard className="h-4 w-4" />
                  Pay {selectedPlan ? formatBillingCurrency(selectedPlan.price, selectedPlan.currency) : ''} with Razorpay
                </>
              )}
            </button>
            <p className="flex items-center justify-center gap-1 text-[10px] text-slate-500">
              <ShieldCheck className="h-3 w-3 text-accentCyan" />
              256-bit HMAC-SHA256 verified on backend
            </p>
          </div>
        </div>

        {/* Direct Paytm UPI QR Fallback Card */}
        {upiQr?.enabled && (
          <div className="flex flex-col justify-between rounded-xl border border-borderSubtle bg-panel p-5">
            <div className="flex items-start gap-4">
              <img
                src={upiQr.qrImageUrl || '/upi-qr.jpg'}
                alt={`UPI QR for ${upiQr.payeeName || upiQr.vpa}`}
                className="h-28 w-24 shrink-0 rounded-lg border border-white/10 object-cover"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <QrCode className="h-4 w-4 text-accentCyan" />
                  <h3 className="text-sm font-semibold text-white">Direct UPI QR</h3>
                </div>
                <p className="mt-1 text-xs text-slate-300">{upiQr.payeeName}</p>
                <code className="mt-0.5 block truncate font-mono text-[11px] text-accentCyan">
                  {upiQr.vpa}
                </code>
                <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                  Scan with any UPI app and submit your UTR number for administrator verification.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={!selectedPlan || isCurrentPlan}
              onClick={() => setUpiModalPlan(selectedPlan)}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-accentBlue to-accentCyan px-4 py-2.5 text-xs font-semibold text-slate-950 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <QrCode className="h-4 w-4" />
              Pay via UPI QR &amp; Submit UTR
            </button>
          </div>
        )}
      </div>

      <UpiQrPaymentModal
        plan={upiModalPlan}
        upiQr={upiQr}
        onClose={() => setUpiModalPlan(null)}
      />
    </div>
  );
}
