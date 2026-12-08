import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { hasPermission, PERMISSIONS } from '@devcrew/shared-types';
import {
  ArrowUpRight,
  Calendar,
  Check,
  Clock,
  CreditCard,
  Lock,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { updateProfile } from '../auth/authSlice.js';
import {
  cancelSubscription,
  fetchPlans,
  reconcileSubscription,
  refreshBillingState,
} from '../billing/subscriptionSlice.js';
import { UsageQuotasPanel } from '../billing/components/UsageQuotasPanel.jsx';
import { RazorpayPaymentSection } from '../billing/components/RazorpayPaymentSection.jsx';
import {
  formatBillingCurrency,
  formatBillingDate,
  PaymentHistoryTable,
} from '../billing/components/PaymentHistoryTable.jsx';

const EMPTY_SUBSCRIPTION = Object.freeze({});

const STATUS_BADGE_CLASSES = {
  ACTIVE: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  AUTHENTICATED: 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300',
  CREATED: 'border-slate-500/30 bg-slate-500/15 text-slate-300',
  PENDING: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  PAST_DUE: 'border-orange-500/30 bg-orange-500/15 text-orange-300',
  HALTED: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
  CANCELLED: 'border-amber-500/30 bg-amber-500/15 text-amber-200',
  EXPIRED: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
};

const FEATURE_LABELS = [
  { key: 'basicAssistant', label: 'Basic Coding Assistant' },
  { key: 'allSixAgents', label: 'All 6 Specialized AI Agents' },
  { key: 'advancedCodeReview', label: 'Advanced Code Review' },
  { key: 'securityAnalysis', label: 'Security Analysis' },
  { key: 'performanceAnalysis', label: 'Performance Analysis' },
  { key: 'voiceAi', label: 'Voice AI & Realtime WebRTC' },
  { key: 'priorityProcessing', label: 'Priority AI Processing' },
  { key: 'extendedHistory', label: 'Extended Conversation History' },
  { key: 'teamSupport', label: 'Team & Org Collaboration' },
  { key: 'sharedProjects', label: 'Shared Projects & Org Admin' },
  { key: 'advancedWorkflows', label: 'Advanced Multi-Agent Workflows' },
  { key: 'prioritySupport', label: 'Priority Support & Custom Billing' },
];

export function ProfilePage() {
  const dispatch = useDispatch();
  const { user, loading, error } = useSelector((state) => state.auth);
  const {
    plans = [],
    currentSubscription,
    effectivePlan,
    effectiveTier,
    features = {},
    usage,
    paymentHistory = [],
    paymentProvider,
    upiQr,
    pendingUpiRequests = [],
    loading: subLoading,
    mutating,
    error: subError,
  } = useSelector((state) => state.subscription || EMPTY_SUBSCRIPTION);

  const [name, setName] = useState(user?.name || '');
  const [jobTitle, setJobTitle] = useState(user?.jobTitle || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [saved, setSaved] = useState(false);

  const [billingFeedback, setBillingFeedback] = useState('');
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  const canManageBilling = hasPermission(user?.role, PERMISSIONS.BILLING_MANAGE);

  useEffect(() => {
    dispatch(fetchPlans());
    dispatch(refreshBillingState());
  }, [dispatch]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaved(false);
    const result = await dispatch(updateProfile({ name, jobTitle, avatarUrl }));
    if (updateProfile.fulfilled.match(result)) {
      setSaved(true);
    }
  };

  const handleSyncBilling = async () => {
    setBillingFeedback('');
    await dispatch(reconcileSubscription());
    await dispatch(refreshBillingState());
    setBillingFeedback('Subscription & usage telemetry refreshed.');
  };

  const handleCancelSubscription = async () => {
    setBillingFeedback('');
    const res = await dispatch(
      cancelSubscription({ cancelAtPeriodEnd: true, reason: 'user_requested' })
    );
    if (cancelSubscription.fulfilled.match(res)) {
      setConfirmCancelOpen(false);
      setBillingFeedback('Subscription scheduled to cancel at the end of the current period.');
    }
  };

  const subStatus = currentSubscription?.status || 'ACTIVE';
  const isPaidPlan = effectivePlan && effectivePlan.tier !== 'free';
  const canCancel =
    canManageBilling &&
    isPaidPlan &&
    currentSubscription &&
    !currentSubscription.cancelAtPeriodEnd &&
    !['CANCELLED', 'EXPIRED'].includes(subStatus);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="border-b border-borderSubtle pb-5">
        <h1 className="text-xl font-semibold text-white">User Profile & Account Subscription</h1>
        <p className="mt-1 text-sm text-slate-400">
          Manage your developer identity, active subscription plan, usage quotas, UPI QR upgrades, and payment history.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-borderSubtle bg-panel text-accentCyan">
            <UserCheck className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-white">{user?.name}</h2>
          <p className="text-xs text-slate-400">{user?.email}</p>

          <div className="mt-4 space-y-2.5 border-t border-borderSubtle pt-4">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-accentBlue" />
              <span className="text-xs text-slate-300">Role:</span>
              <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 font-mono text-xs text-accentBlue">
                {user?.role}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-accentCyan" />
              <span className="text-xs text-slate-300">Plan:</span>
              <span className="rounded-full border border-accentCyan/30 bg-accentCyan/10 px-2.5 py-0.5 font-mono text-xs uppercase text-accentCyan">
                {effectivePlan?.name || effectiveTier || 'Free'}
              </span>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-xl border border-borderSubtle bg-surface p-6 md:col-span-2"
        >
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
          {saved && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              Profile updated successfully.
            </div>
          )}

          <div>
            <label htmlFor="profile-name" className="block text-xs font-medium text-slate-300">
              Full Name
            </label>
            <input
              id="profile-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white focus:border-accentBlue focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="profile-title" className="block text-xs font-medium text-slate-300">
              Job Title
            </label>
            <input
              id="profile-title"
              type="text"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="Staff Software Engineer"
              className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="profile-avatar" className="block text-xs font-medium text-slate-300">
              Avatar URL
            </label>
            <input
              id="profile-avatar"
              type="url"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://example.com/avatar.png"
              className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-accentBlue px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {loading ? 'Saving...' : 'Save Changes'}
          </button>
        </form>
      </div>

      {/* Complete Subscription Overview inside Account Section */}
      <div className="rounded-xl border border-borderSubtle bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-borderSubtle pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-accentCyan" />
              <h2 className="text-base font-semibold text-white">Account Subscription</h2>
              <span className="rounded-full border border-accentCyan/30 bg-accentCyan/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-accentCyan">
                {effectivePlan?.name || effectiveTier || 'Free'}
              </span>
              <span
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                  STATUS_BADGE_CLASSES[subStatus] || STATUS_BADGE_CLASSES.ACTIVE
                }`}
              >
                {subStatus}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {effectivePlan?.description || 'Active workspace subscription'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSyncBilling}
              disabled={subLoading || mutating}
              className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${subLoading ? 'animate-spin' : ''}`} />
              Sync Status
            </button>
            <Link
              to="/pricing"
              className="inline-flex items-center gap-1 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs font-medium text-accentCyan hover:border-accentCyan/50"
            >
              Compare All Plans
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="mt-4 grid gap-3 text-xs sm:grid-cols-4">
          <div className="rounded-lg border border-borderSubtle bg-panel p-3">
            <span className="text-slate-400">Plan Rate</span>
            <p className="mt-1 font-mono text-sm font-semibold text-white">
              {formatBillingCurrency(effectivePlan?.price ?? 0, effectivePlan?.currency || 'INR')}
              <span className="text-[11px] font-normal text-slate-400">
                /{effectivePlan?.billingInterval || 'month'}
              </span>
            </p>
          </div>

          <div className="rounded-lg border border-borderSubtle bg-panel p-3">
            <span className="flex items-center gap-1 text-slate-400">
              <Calendar className="h-3.5 w-3.5 text-accentBlue" />
              Billing Period
            </span>
            <p className="mt-1 font-medium text-slate-200">
              {formatBillingDate(currentSubscription?.currentPeriodStart)} –{' '}
              {formatBillingDate(currentSubscription?.currentPeriodEnd)}
            </p>
          </div>

          <div className="rounded-lg border border-borderSubtle bg-panel p-3">
            <span className="text-slate-400">
              {currentSubscription?.cancelAtPeriodEnd ? 'Access Ends On' : 'Next Renewal'}
            </span>
            <p className="mt-1 font-medium text-slate-200">
              {formatBillingDate(currentSubscription?.currentPeriodEnd)}
            </p>
          </div>

          <div className="rounded-lg border border-borderSubtle bg-panel p-3">
            <span className="text-slate-400">Payment Provider</span>
            <p className="mt-1 font-mono uppercase text-accentCyan">
              {currentSubscription?.provider || 'internal'}
            </p>
          </div>
        </div>

        {subError && (
          <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {subError}
          </div>
        )}
        {billingFeedback && (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            {billingFeedback}
          </div>
        )}

        {pendingUpiRequests.length > 0 && (
          <div className="mt-4 space-y-2">
            {pendingUpiRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200"
              >
                <span className="inline-flex items-center gap-2">
                  <Clock className="h-4 w-4 shrink-0 text-amber-300" />
                  Pending verification for{' '}
                  <strong>{req.planId?.name || req.metadata?.targetPlanSlug}</strong> · UTR{' '}
                  <code className="font-mono">{req.metadata?.utrNumber}</code>
                </span>
                <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] uppercase">
                  Pending Admin Approval
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Plan Feature Entitlements */}
        <div className="mt-5 border-t border-borderSubtle pt-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Included Plan Capabilities
          </h3>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURE_LABELS.map((item) => {
              const enabled = Boolean(features?.[item.key]);
              return (
                <div
                  key={item.key}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                    enabled
                      ? 'border-emerald-500/25 bg-emerald-500/5 text-slate-200'
                      : 'border-borderSubtle bg-panel/60 text-slate-500'
                  }`}
                >
                  <span>{item.label}</span>
                  {enabled ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {canCancel && (
          <div className="mt-5 flex justify-end border-t border-borderSubtle pt-4">
            <button
              type="button"
              disabled={mutating}
              onClick={() => setConfirmCancelOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancel Plan
            </button>
          </div>
        )}
      </div>

      {/* Complete Payment Section: Razorpay Subscriptions + Direct UPI QR */}
      {canManageBilling && (
        <RazorpayPaymentSection
          plans={plans}
          effectivePlan={effectivePlan}
          paymentProvider={paymentProvider}
          upiQr={upiQr}
        />
      )}

      {/* Live Monthly Usage Quotas */}
      <UsageQuotasPanel usage={usage} />

      {/* Payment History & Invoices */}
      <PaymentHistoryTable paymentHistory={paymentHistory} />

      {confirmCancelOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-borderSubtle bg-surface p-6">
            <h3 className="text-base font-semibold text-white">Cancel Subscription?</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Your paid features will remain active until{' '}
              <span className="font-medium text-white">
                {formatBillingDate(currentSubscription?.currentPeriodEnd)}
              </span>
              , after which your account will revert to the Free plan.
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmCancelOpen(false)}
                className="rounded-lg border border-borderSubtle bg-panel px-4 py-2 text-xs font-medium text-slate-300"
              >
                Keep Subscription
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={handleCancelSubscription}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {mutating ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
