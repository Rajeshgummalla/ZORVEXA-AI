import { Cpu, Database, HardDrive, RefreshCw, Server } from 'lucide-react';
import { SERVICE_STATUS } from '@devcrew/shared-types';
import { ServiceHealthCard } from '../../components/ServiceHealthCard.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { useServiceHealth } from '../../hooks/useServiceHealth.js';

export function SystemOverviewPage() {
  const { data, loading, error, lastCheckedAt, refresh } = useServiceHealth();

  const dependencies = data?.dependencies || {};

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-borderSubtle pb-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold text-white">System Foundation Telemetry</h1>
          <p className="mt-1 text-sm text-slate-400">
            Live service health aggregated safely through the Express API gateway.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {data?.status && <StatusBadge status={data.status} />}
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-borderSubtle bg-surface px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-panel disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Checking...' : 'Refresh Health'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          <p className="font-medium">Express API gateway unreachable</p>
          <p className="mt-1 font-mono text-xs text-rose-300">{error}</p>
        </div>
      )}

      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className="h-32 animate-pulse rounded-xl border border-borderSubtle bg-surface"
            />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <ServiceHealthCard
            name="Node.js Express API"
            role="Product API, RBAC, Queues & Socket.IO"
            icon={Server}
            status={data ? SERVICE_STATUS.HEALTHY : SERVICE_STATUS.UNAVAILABLE}
            detail={data ? `env: ${data.environment} · uptime: ${data.uptimeSeconds}s` : 'Offline'}
          />

          <ServiceHealthCard
            name="Python FastAPI AI Engine"
            role="Internal LangGraph Orchestrator"
            icon={Cpu}
            status={dependencies.aiEngine?.status || SERVICE_STATUS.UNAVAILABLE}
            latencyMs={dependencies.aiEngine?.latencyMs}
            detail={
              dependencies.aiEngine?.details
                ? `Python ${dependencies.aiEngine.details.python_version} · auth enforced: ${String(
                    dependencies.aiEngine.details.internal_auth_enforced
                  )}`
                : 'Internal probe via Express'
            }
            error={dependencies.aiEngine?.error}
          />

          <ServiceHealthCard
            name="MongoDB"
            role="Primary Document Store"
            icon={Database}
            status={dependencies.mongodb?.status || SERVICE_STATUS.UNAVAILABLE}
            latencyMs={dependencies.mongodb?.latencyMs}
            detail={`state: ${dependencies.mongodb?.state || 'unknown'}`}
            error={dependencies.mongodb?.error}
          />

          <ServiceHealthCard
            name="Redis"
            role="BullMQ Broker & Cache"
            icon={HardDrive}
            status={dependencies.redis?.status || SERVICE_STATUS.UNAVAILABLE}
            latencyMs={dependencies.redis?.latencyMs}
            detail={`state: ${dependencies.redis?.state || 'unknown'}`}
            error={dependencies.redis?.error}
          />
        </div>
      )}

      <div className="rounded-xl border border-borderSubtle bg-surface p-5">
        <h2 className="text-sm font-semibold text-white">Phase 1 Verification Boundary</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          Browser requests communicate exclusively with{' '}
          <code className="font-mono text-accentCyan">/api/v1</code>. Internal AI engine endpoints
          remain unexposed to the client and are probed server-to-server using{' '}
          <code className="font-mono text-slate-300">X-Internal-Service-Token</code>.
        </p>
        {lastCheckedAt && (
          <p className="mt-3 font-mono text-[11px] text-slate-500">
            Last telemetry check: {lastCheckedAt}
          </p>
        )}
      </div>
    </div>
  );
}
