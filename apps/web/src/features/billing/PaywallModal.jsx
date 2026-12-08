import { Link } from 'react-router-dom';
import { ArrowUpRight, Lock, ShieldAlert, Sparkles, X } from 'lucide-react';

const FEATURE_LABELS = {
  ai_messages: 'AI Messages',
  code_generations: 'Code Generations',
  projects: 'Active Projects',
  agent_audits: 'Multi-Agent Audits',
  voice_ai: 'Voice AI',
  voiceAi: 'Voice AI',
  allSixAgents: 'All Six AI Agents',
  securityAnalysis: 'Security Analysis',
  performanceAnalysis: 'Performance Analysis',
  advancedCodeReview: 'Advanced Code Review',
  teamSupport: 'Team & Organization Collaboration',
};

export function PaywallModal({ paywall, onClose }) {
  if (!paywall) return null;

  const details = paywall.details || {};
  const featureName = FEATURE_LABELS[details.feature] || details.feature || 'this capability';
  const requiredPlan = (details.requiredPlan || 'pro').toUpperCase();
  const hasLimitNumbers = typeof details.limit === 'number' && details.limit > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl border border-borderSubtle bg-surface p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
              {paywall.code === 'FEATURE_NOT_IN_PLAN' ? (
                <Lock className="h-5 w-5" />
              ) : (
                <ShieldAlert className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 id="paywall-modal-title" className="text-base font-semibold text-white">
                {paywall.code === 'FEATURE_NOT_IN_PLAN'
                  ? `${requiredPlan} Feature Required`
                  : 'Monthly Usage Limit Reached'}
              </h2>
              <p className="text-xs text-slate-400">
                Current plan: <span className="font-mono text-accentCyan">{details.currentTier || 'free'}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade prompt"
            className="rounded-lg p-1 text-slate-400 hover:bg-panel hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 rounded-xl border border-borderSubtle bg-panel p-4 text-xs text-slate-300">
          <p className="leading-relaxed text-slate-200">{paywall.message}</p>

          {hasLimitNumbers && (
            <div className="flex items-center justify-between border-t border-borderSubtle pt-2.5 text-[11px] text-slate-400">
              <span>{featureName} used this period</span>
              <span className="font-mono font-semibold text-amber-300">
                {details.used ?? details.limit} / {details.limit}
              </span>
            </div>
          )}

          <p className="text-[11px] text-emerald-300/90">
            Your current prompt, conversation, and workspace edits remain preserved.
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-borderSubtle bg-panel px-4 py-2 text-xs font-medium text-slate-300 hover:border-slate-600"
          >
            Keep Working
          </button>
          <Link
            to="/pricing"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-accentBlue to-accentCyan px-4 py-2 text-xs font-semibold text-slate-950 hover:brightness-110"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Upgrade to {requiredPlan}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
