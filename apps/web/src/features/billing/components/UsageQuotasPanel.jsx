import { Activity } from 'lucide-react';

const USAGE_CARDS = [
  { key: 'ai_messages', label: 'AI Messages', unit: 'msgs / mo' },
  { key: 'code_generations', label: 'Code Generations', unit: 'gens / mo' },
  { key: 'projects', label: 'Active Projects', unit: 'projects' },
  { key: 'agent_audits', label: 'Six-Agent Audits', unit: 'audits / mo' },
  { key: 'voice_ai', label: 'Voice AI Usage', unit: 'reqs / mo' },
];

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function UsageQuotasPanel({ usage, title = 'Monthly Usage Quotas' }) {
  return (
    <div className="rounded-xl border border-borderSubtle bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-accentCyan" />
          <h2 className="text-sm font-semibold text-white">{title}</h2>
        </div>
        {usage?.periodEnd && (
          <span className="text-xs text-slate-400">
            Resets on {formatDate(usage.periodEnd)}
          </span>
        )}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {USAGE_CARDS.map((item) => {
          const metric = usage?.metrics?.[item.key] || { used: 0, limit: 0 };
          const used = Number(metric.used || 0);
          const limit = Number(metric.limit ?? 0);
          const isUnlimited = limit < 0;
          const isLocked = limit === 0;
          const pct =
            isUnlimited || isLocked || limit === 0
              ? isLocked
                ? 0
                : 15
              : Math.min(100, Math.round((used / limit) * 100));

          const barColor = isLocked
            ? 'bg-slate-600'
            : pct >= 90
              ? 'bg-rose-500'
              : pct >= 70
                ? 'bg-amber-400'
                : 'bg-accentCyan';

          return (
            <div key={item.key} className="rounded-xl border border-borderSubtle bg-panel p-4">
              <p className="text-xs font-medium text-slate-300">{item.label}</p>
              <p className="mt-2 font-mono text-base font-semibold text-white">
                {used.toLocaleString()}{' '}
                <span className="text-xs font-normal text-slate-400">
                  / {isUnlimited ? '∞' : isLocked ? 'Locked' : limit.toLocaleString()}
                </span>
              </p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${barColor}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">
                {isLocked ? 'Upgrade to Pro to unlock' : item.unit}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
