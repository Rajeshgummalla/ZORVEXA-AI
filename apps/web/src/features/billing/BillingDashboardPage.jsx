import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { hasPermission, PERMISSIONS, USER_ROLES } from '@devcrew/shared-types';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  approveAdminUpiRequest,
  fetchAdminUpiRequests,
  rejectAdminUpiRequest,
} from '../../services/apiClient.js';
import {
  cancelSubscription,
  fetchPlans,
  reconcileSubscription,
  refreshBillingState,
} from './subscriptionSlice.js';
import { UsageQuotasPanel } from './components/UsageQuotasPanel.jsx';
import { RazorpayPaymentSection } from './components/RazorpayPaymentSection.jsx';
import {
  formatBillingCurrency,
  formatBillingDate,
  PaymentHistoryTable,
} from './components/PaymentHistoryTable.jsx';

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

const formatCurrency = formatBillingCurrency;
const formatDate = formatBillingDate;

export function BillingDashboardPage() {
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const {
    plans = [],
    currentSubscription,
    effectivePlan,
    usage,
    paymentHistory,
    paymentProvider,
    upiQr,
    pendingUpiRequests = [],
    loading,
    mutating,
    error,
  } = useSelector((state) => state.subscription);

  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [adminUpiRequests, setAdminUpiRequests] = useState([]);
  const [adminBusyId, setAdminBusyId] = useState(null);

  const canManageBilling = hasPermission(user?.role, PERMISSIONS.BILLING_MANAGE);
  const isAdmin = user?.role === USER_ROLES.ADMIN;

  const loadAdminUpi = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await fetchAdminUpiRequests({ status: 'created' });
      setAdminUpiRequests(res?.data?.requests || []);
    } catch {
      // Non-fatal
    }
  }, [isAdmin]);

  useEffect(() => {
    dispatch(fetchPlans());
    dispatch(refreshBillingState());
    loadAdminUpi();
  }, [dispatch, loadAdminUpi]);

  const handleRefresh = async () => {
    setFeedback('');
    await dispatch(refreshBillingState());
    await loadAdminUpi();
  };

  const handleApproveUpi = async (paymentId) => {
    setAdminBusyId(paymentId);
    setFeedback('');
    try {
      await approveAdminUpiRequest(paymentId);
      setFeedback('UPI payment verified and user subscription activated.');
      await Promise.all([dispatch(refreshBillingState()), loadAdminUpi()]);
    } catch (err) {
      setFeedback(err.response?.data?.error?.message || 'Unable to approve UPI request');
    } finally {
      setAdminBusyId(null);
    }
  };

  const handleRejectUpi = async (paymentId) => {
    setAdminBusyId(paymentId);
    setFeedback('');
    try {
      await rejectAdminUpiRequest(paymentId, { reason: 'UTR not found in bank statement' });
      setFeedback('UPI payment request rejected.');
      await Promise.all([dispatch(refreshBillingState()), loadAdminUpi()]);
    } catch (err) {
      setFeedback(err.response?.data?.error?.message || 'Unable to reject UPI request');
    } finally {
      setAdminBusyId(null);
    }
  };

  const handleReconcile = async () => {
    setFeedback('');
    const res = await dispatch(reconcileSubscription());
    if (reconcileSubscription.fulfilled.match(res)) {
      setFeedback('Subscription state synchronized with payment provider.');
    }
  };

  const handleCancel = async () => {
    setFeedback('');
    const res = await dispatch(
      cancelSubscription({ cancelAtPeriodEnd: true, reason: 'user_requested' })
    );
    if (cancelSubscription.fulfilled.match(res)) {
      setConfirmCancelOpen(false);
      setFeedback(
        'Subscription cancellation scheduled at the end of your current billing period.'
      );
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
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-borderSubtle pb-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold text-white">Subscription & Billing</h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage your ZORVEXA AI plan, monthly quotas, renewals, and payment invoices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-borderSubtle bg-surface px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {canManageBilling && (
            <Link
              to="/pricing"
              className="inline-flex items-center gap-1.5 rounded-lg bg-accentBlue px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              {isPaidPlan ? 'Change Plan' : 'Upgrade Plan'}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {pendingUpiRequests.length > 0 && (
        <div className="space-y-2">
          {pendingUpiRequests.map((req) => (
            <div
              key={req.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200"
            >
              <span className="inline-flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-amber-300" />
                Manual UPI QR verification pending for{' '}
                <strong>{req.planId?.name || req.metadata?.targetPlanSlug}</strong> · UTR{' '}
                <code className="font-mono">{req.metadata?.utrNumber}</code>
              </span>
              <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] uppercase">
                Awaiting Admin Approval
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Current Subscription Summary */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-borderSubtle bg-surface p-5 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-accentCyan" />
                <h2 className="text-base font-semibold text-white">
                  {effectivePlan?.name || 'Free'} Plan
                </h2>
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

            <div className="text-right">
              <p className="text-lg font-bold text-white">
                {formatCurrency(effectivePlan?.price ?? 0, effectivePlan?.currency || 'INR')}
              </p>
              <p className="text-[11px] text-slate-400">
                per {effectivePlan?.billingInterval || 'month'}
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-borderSubtle bg-panel p-3">
              <span className="flex items-center gap-1.5 text-slate-400">
                <Calendar className="h-3.5 w-3.5 text-accentBlue" />
                Billing Period
              </span>
              <p className="mt-1 font-medium text-slate-200">
                {formatDate(currentSubscription?.currentPeriodStart)} –{' '}
                {formatDate(currentSubscription?.currentPeriodEnd)}
              </p>
            </div>

            <div className="rounded-lg border border-borderSubtle bg-panel p-3">
              <span className="text-slate-400">
                {currentSubscription?.cancelAtPeriodEnd ? 'Access Ends On' : 'Next Renewal Date'}
              </span>
              <p className="mt-1 font-medium text-slate-200">
                {formatDate(currentSubscription?.currentPeriodEnd)}
              </p>
            </div>

            <div className="rounded-lg border border-borderSubtle bg-panel p-3">
              <span className="text-slate-400">Payment Provider</span>
              <p className="mt-1 font-mono uppercase text-accentCyan">
                {currentSubscription?.provider || 'internal'}
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-borderSubtle pt-4">
            <button
              type="button"
              onClick={handleReconcile}
              disabled={mutating || loading}
              className="text-xs text-slate-400 hover:text-accentCyan disabled:opacity-50"
            >
              Sync billing status
            </button>

            <div className="flex items-center gap-3">
              {canCancel && (
                <button
                  type="button"
                  onClick={() => setConfirmCancelOpen(true)}
                  disabled={mutating}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel Subscription
                </button>
              )}
              {currentSubscription?.cancelAtPeriodEnd && (
                <span className="text-xs text-amber-300">
                  Scheduled to cancel at period end
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <h2 className="text-sm font-semibold text-white">Plan Entitlements</h2>
          <ul className="mt-3 space-y-2 text-xs text-slate-300">
            {(effectivePlan?.featureHighlights || []).map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-accentCyan" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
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

      {/* Live Usage Dashboard */}
      <UsageQuotasPanel usage={usage} />

      {/* Payment History & Invoices */}
      <PaymentHistoryTable paymentHistory={paymentHistory} />

      {/* Admin UPI QR Verification Queue */}
      {isAdmin && (
        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-accentCyan" />
              <h2 className="text-sm font-semibold text-white">
                Admin: Pending UPI QR Approvals
              </h2>
            </div>
            <span className="font-mono text-xs text-slate-400">
              {adminUpiRequests.length} pending
            </span>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-borderSubtle text-slate-400">
                <tr>
                  <th className="py-2 pr-4 font-medium">User</th>
                  <th className="py-2 pr-4 font-medium">Plan</th>
                  <th className="py-2 pr-4 font-medium">UTR Number</th>
                  <th className="py-2 pr-4 font-medium">Amount</th>
                  <th className="py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderSubtle">
                {adminUpiRequests.map((req) => (
                  <tr key={req.id} className="text-slate-300">
                    <td className="py-3 pr-4">
                      <p className="font-medium text-white">{req.userId?.name || 'User'}</p>
                      <p className="text-slate-400">{req.userId?.email}</p>
                    </td>
                    <td className="py-3 pr-4">{req.planId?.name || req.metadata?.targetPlanSlug}</td>
                    <td className="py-3 pr-4 font-mono text-accentCyan">
                      {req.metadata?.utrNumber}
                    </td>
                    <td className="py-3 pr-4 font-mono">
                      {formatCurrency(req.amount, req.currency)}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={adminBusyId === req.id}
                          onClick={() => handleApproveUpi(req.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={adminBusyId === req.id}
                          onClick={() => handleRejectUpi(req.id)}
                          className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {adminUpiRequests.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No pending UPI QR verification requests.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cancel Subscription Confirmation Modal */}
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
                {formatDate(currentSubscription?.currentPeriodEnd)}
              </span>
              , after which your workspace will automatically revert to the Free plan.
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
                onClick={handleCancel}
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
