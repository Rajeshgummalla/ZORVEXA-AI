import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import { submitUpiQrPayment } from './subscriptionSlice.js';

function formatAmount(amountMinor, currency = 'INR') {
  if (!amountMinor) return '₹0';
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

export function UpiQrPaymentModal({ plan, upiQr, onClose, onSubmitted }) {
  const dispatch = useDispatch();
  const { mutating } = useSelector((state) => state.subscription || {});
  const [utrNumber, setUtrNumber] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [submittedMsg, setSubmittedMsg] = useState('');

  if (!plan || !upiQr?.enabled) return null;

  const amountMajor = ((plan.price || 0) / 100).toFixed(2);
  const upiIntentUrl = `upi://pay?pa=${encodeURIComponent(upiQr.vpa)}&pn=${encodeURIComponent(
    upiQr.payeeName || 'ZORVEXA AI'
  )}&am=${amountMajor}&cu=${encodeURIComponent(plan.currency || 'INR')}&tn=${encodeURIComponent(
    `ZORVEXA ${plan.name}`
  )}`;

  const handleCopyVpa = async () => {
    try {
      await navigator.clipboard.writeText(upiQr.vpa);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmittedMsg('');

    const res = await dispatch(
      submitUpiQrPayment({
        planSlug: plan.slug,
        utrNumber: utrNumber.trim(),
      })
    );

    if (submitUpiQrPayment.fulfilled.match(res)) {
      const msg =
        'UPI payment reference submitted. Your plan will activate once an administrator verifies the payment.';
      setSubmittedMsg(msg);
      setUtrNumber('');
      onSubmitted?.(res.payload);
    } else {
      setError(res.payload || 'Unable to submit UTR reference');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upi-qr-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-2xl border border-borderSubtle bg-surface p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-borderSubtle pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-accentCyan/30 bg-accentCyan/10 text-accentCyan">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 id="upi-qr-modal-title" className="text-base font-semibold text-white">
                Pay via UPI QR — {plan.name}
              </h2>
              <p className="text-xs text-slate-400">
                Amount due:{' '}
                <span className="font-mono font-semibold text-white">
                  {formatAmount(plan.price, plan.currency)}
                </span>{' '}
                / {plan.billingInterval === 'year' ? 'year' : 'month'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close UPI QR modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-panel hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <div className="flex flex-col items-center rounded-xl border border-borderSubtle bg-panel p-4">
            <img
              src={upiQr.qrImageUrl || '/upi-qr.jpg'}
              alt={`UPI QR code for ${upiQr.payeeName || upiQr.vpa}`}
              className="h-52 w-44 rounded-xl border border-white/10 object-cover"
            />
            <p className="mt-2.5 text-center text-xs font-medium text-white">
              {upiQr.payeeName}
            </p>
            <div className="mt-1 flex items-center gap-1.5">
              <code className="rounded bg-surface px-2 py-0.5 font-mono text-[11px] text-accentCyan">
                {upiQr.vpa}
              </code>
              <button
                type="button"
                onClick={handleCopyVpa}
                title="Copy UPI ID"
                className="rounded p-1 text-slate-400 hover:bg-surface hover:text-white"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>

            <a
              href={upiIntentUrl}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-accentBlue/40 bg-accentBlue/10 px-3 py-1.5 text-[11px] font-medium text-accentBlue hover:bg-accentBlue/20"
            >
              Open in UPI App
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col justify-between space-y-3">
            <div className="space-y-3">
              <div className="rounded-lg border border-borderSubtle bg-panel p-3 text-[11px] leading-relaxed text-slate-300">
                <p className="font-semibold text-white">Steps to activate:</p>
                <ol className="mt-1.5 list-inside list-decimal space-y-1 text-slate-400">
                  <li>Scan the QR with Paytm, PhonePe, GPay, or BHIM.</li>
                  <li>
                    Pay <span className="font-mono text-white">{formatAmount(plan.price, plan.currency)}</span>.
                  </li>
                  <li>Enter your 12-digit UTR / Transaction ID below.</li>
                </ol>
              </div>

              <div>
                <label htmlFor="upi-utr-input" className="block text-xs font-medium text-slate-300">
                  UPI UTR / Reference Number
                </label>
                <input
                  id="upi-utr-input"
                  type="text"
                  required
                  minLength={8}
                  maxLength={32}
                  value={utrNumber}
                  onChange={(e) => setUtrNumber(e.target.value)}
                  placeholder="e.g. 434219876543"
                  className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-accentCyan focus:outline-none"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                  {error}
                </div>
              )}

              {submittedMsg && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{submittedMsg}</span>
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="submit"
                disabled={mutating || !utrNumber.trim()}
                className="w-full rounded-xl bg-gradient-to-r from-accentBlue to-accentCyan px-4 py-2.5 text-xs font-semibold text-slate-950 hover:brightness-110 disabled:opacity-50"
              >
                {mutating ? 'Submitting...' : 'Submit UTR for Verification'}
              </button>
              <p className="flex items-center justify-center gap-1 text-[10px] text-slate-500">
                <ShieldCheck className="h-3 w-3 text-accentCyan" />
                Verified by administrator before plan activation
              </p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
