import { REVIEW_STATUS, SEVERITY_LEVELS } from '@devcrew/shared-types';

const SEVERITY_STYLES = {
  [SEVERITY_LEVELS.CRITICAL]: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  [SEVERITY_LEVELS.HIGH]: 'border-orange-500/40 bg-orange-500/15 text-orange-300',
  [SEVERITY_LEVELS.MEDIUM]: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  [SEVERITY_LEVELS.LOW]: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  [SEVERITY_LEVELS.INFO]: 'border-slate-500/40 bg-slate-500/15 text-slate-300',
};

const REVIEW_STATUS_STYLES = {
  [REVIEW_STATUS.QUEUED]: 'border-slate-500/40 bg-slate-500/15 text-slate-300',
  [REVIEW_STATUS.RUNNING]: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  [REVIEW_STATUS.COMPLETED]: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  [REVIEW_STATUS.FAILED]: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  [REVIEW_STATUS.CANCELLED]: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
};

export function SeverityBadge({ severity }) {
  const style = SEVERITY_STYLES[severity] || SEVERITY_STYLES[SEVERITY_LEVELS.INFO];
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[11px] uppercase ${style}`}>
      {severity}
    </span>
  );
}

export function ReviewStatusBadge({ status }) {
  const style = REVIEW_STATUS_STYLES[status] || REVIEW_STATUS_STYLES[REVIEW_STATUS.QUEUED];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${style}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
}
