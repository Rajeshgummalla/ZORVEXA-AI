import { CreditCard, ExternalLink } from 'lucide-react';

export function formatBillingCurrency(amountMinor, currency = 'INR') {
  if (amountMinor === null || amountMinor === undefined) return '—';
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

export function formatBillingDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function PaymentHistoryTable({ paymentHistory = [] }) {
  return (
    <div className="rounded-xl border border-borderSubtle bg-surface p-5">
      <div className="flex items-center gap-2">
        <CreditCard className="h-4 w-4 text-accentBlue" />
        <h2 className="text-sm font-semibold text-white">Payment History & Invoices</h2>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-borderSubtle text-slate-400">
            <tr>
              <th className="py-2.5 pr-4 font-medium">Date</th>
              <th className="py-2.5 pr-4 font-medium">Plan</th>
              <th className="py-2.5 pr-4 font-medium">Payment ID</th>
              <th className="py-2.5 pr-4 font-medium">Amount</th>
              <th className="py-2.5 pr-4 font-medium">Method</th>
              <th className="py-2.5 pr-4 font-medium">Status</th>
              <th className="py-2.5 text-right font-medium">Invoice</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borderSubtle">
            {(paymentHistory || []).map((payment) => (
              <tr key={payment.id} className="text-slate-300">
                <td className="py-3 pr-4">
                  {formatBillingDate(payment.paidAt || payment.createdAt)}
                </td>
                <td className="py-3 pr-4 font-medium text-white">
                  {payment.planId?.name || payment.metadata?.targetPlanSlug || 'Subscription'}
                </td>
                <td className="py-3 pr-4 font-mono text-[11px] text-slate-400">
                  {payment.providerPaymentId}
                </td>
                <td className="py-3 pr-4 font-mono">
                  {formatBillingCurrency(payment.amount, payment.currency)}
                </td>
                <td className="py-3 pr-4 uppercase text-slate-400">
                  {payment.paymentMethod || payment.provider || '—'}
                </td>
                <td className="py-3 pr-4">
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      payment.status === 'captured'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : payment.status === 'failed'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {payment.status === 'created' && payment.metadata?.approvalStatus === 'pending_approval'
                      ? 'pending approval'
                      : payment.status}
                  </span>
                </td>
                <td className="py-3 text-right">
                  {payment.invoice?.shortUrl ? (
                    <a
                      href={payment.invoice.shortUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-accentCyan hover:underline"
                    >
                      {payment.invoice?.invoiceNumber || 'View'}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="font-mono text-slate-500">
                      {payment.invoice?.invoiceNumber || '—'}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {(paymentHistory || []).length === 0 && (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  No billing transactions recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
