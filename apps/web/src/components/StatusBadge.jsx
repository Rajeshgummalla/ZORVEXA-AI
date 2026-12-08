import { SERVICE_STATUS } from '@devcrew/shared-types';

const STATUS_STYLES = {
  [SERVICE_STATUS.HEALTHY]: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
  [SERVICE_STATUS.DEGRADED]: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
  [SERVICE_STATUS.UNAVAILABLE]: 'bg-rose-500/10 text-rose-400 border-rose-500/25',
  [SERVICE_STATUS.NOT_CONFIGURED]: 'bg-slate-500/10 text-slate-300 border-slate-500/25',
};

const STATUS_LABELS = {
  [SERVICE_STATUS.HEALTHY]: 'Healthy',
  [SERVICE_STATUS.DEGRADED]: 'Degraded',
  [SERVICE_STATUS.UNAVAILABLE]: 'Unavailable',
  [SERVICE_STATUS.NOT_CONFIGURED]: 'Not Configured',
};

export function StatusBadge({ status }) {
  const style = STATUS_STYLES[status] || STATUS_STYLES[SERVICE_STATUS.UNAVAILABLE];
  const label = STATUS_LABELS[status] || 'Unknown';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
