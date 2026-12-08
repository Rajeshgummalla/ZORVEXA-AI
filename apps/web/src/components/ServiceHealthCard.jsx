import { StatusBadge } from './StatusBadge.jsx';

export function ServiceHealthCard({ name, role, icon: Icon, status, latencyMs, detail, error }) {
  return (
    <div className="rounded-xl border border-borderSubtle bg-surface p-5 transition-colors hover:border-slate-700">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-borderSubtle bg-panel text-accentCyan">
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{name}</h3>
            <p className="text-xs text-slate-400">{role}</p>
          </div>
        </div>
        <StatusBadge status={status} />
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-borderSubtle pt-3 text-xs text-slate-400">
        <span>{detail || 'No telemetry metadata'}</span>
        {typeof latencyMs === 'number' && (
          <span className="font-mono text-slate-300">{latencyMs} ms</span>
        )}
      </div>

      {error && (
        <p className="mt-2 rounded-md border border-rose-500/20 bg-rose-500/5 px-2.5 py-1.5 font-mono text-xs text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}
