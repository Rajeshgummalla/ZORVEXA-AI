import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { hasPermission, PERMISSIONS, SERVICE_STATUS } from '@devcrew/shared-types';
import {
  Activity,
  AlertTriangle,
  Bot,
  Cpu,
  Database,
  FolderGit2,
  GitBranch,
  HardDrive,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchDashboardStats } from '../../services/apiClient.js';
import { useServiceHealth } from '../../hooks/useServiceHealth.js';
import { ServiceHealthCard } from '../../components/ServiceHealthCard.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { ReviewStatusBadge } from '../../components/SeverityBadge.jsx';

export function DashboardOverviewPage() {
  const { user } = useSelector((state) => state.auth);
  const { data: healthData, loading: healthLoading, refresh: refreshHealth } = useServiceHealth();

  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const canRunReview = hasPermission(user?.role, PERMISSIONS.REVIEWS_EXECUTE);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDashboardStats();
      setStats(res.data);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load dashboard metrics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const totals = stats?.totals || {};
  const deps = healthData?.dependencies || {};

  const kpis = [
    { label: 'Total Projects', value: totals.projects ?? 0, icon: FolderGit2, accent: 'text-accentBlue' },
    { label: 'Connected Repos', value: totals.repositories ?? 0, icon: GitBranch, accent: 'text-accentCyan' },
    { label: 'Total Reviews', value: totals.reviews ?? 0, icon: Activity, accent: 'text-emerald-400' },
    { label: 'Critical Findings', value: totals.criticalVulnerabilities ?? 0, icon: ShieldAlert, accent: 'text-rose-400' },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-borderSubtle pb-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold text-white">Engineering Overview</h1>
          <p className="mt-1 text-sm text-slate-400">
            Real-time multi-agent review activity, severity metrics, and service health.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {healthData?.status && <StatusBadge status={healthData.status} />}
          <button
            type="button"
            onClick={() => {
              loadStats();
              refreshHealth();
            }}
            disabled={loading || healthLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-borderSubtle bg-surface px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canRunReview && (
            <Link
              to="/reviews"
              className="inline-flex items-center gap-2 rounded-lg bg-accentBlue px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" />
              New Code Review
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="rounded-xl border border-borderSubtle bg-surface p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">{item.label}</span>
                <Icon className={`h-4 w-4 ${item.accent}`} />
              </div>
              <p className="mt-3 text-2xl font-semibold text-white">
                {loading ? '—' : item.value}
              </p>
              {item.label === 'Total Reviews' && !loading && (
                <p className="mt-1 text-[11px] text-slate-400">
                  {totals.completedReviews || 0} completed · {totals.failedReviews || 0} failed
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="rounded-xl border border-borderSubtle bg-surface p-5 lg:col-span-3">
          <h2 className="text-sm font-semibold text-white">Issue Distribution by Severity</h2>
          <p className="mt-1 text-xs text-slate-400">
            Verified findings across your organization repositories.
          </p>
          <div className="mt-4 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats?.severityDistribution || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="severity" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#1E293B',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Reviews</h2>
            <Link to="/reviews" className="text-xs text-accentCyan hover:underline">
              View all
            </Link>
          </div>

          <div className="mt-4 space-y-2.5">
            {(stats?.recentReviews || []).map((rev) => (
              <Link
                key={rev.id}
                to={`/reviews/${rev.id}`}
                className="flex items-center justify-between rounded-lg border border-borderSubtle bg-panel px-3.5 py-2.5 transition-colors hover:border-slate-600"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-white">
                    {rev.repositoryId?.fullName || 'Repository'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {rev.reviewType} · {rev.stats?.totalFindings || 0} findings
                  </p>
                </div>
                <ReviewStatusBadge status={rev.status} />
              </Link>
            ))}

            {!loading && (!stats?.recentReviews || stats.recentReviews.length === 0) && (
              <div className="rounded-lg border border-dashed border-borderSubtle p-6 text-center text-xs text-slate-400">
                No reviews executed yet. Connect a repository and run your first multi-agent review.
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-accentCyan" />
            <h2 className="text-sm font-semibold text-white">Agent Execution Statistics</h2>
          </div>
          <div className="mt-4 space-y-2">
            {(stats?.agentStats || []).map((ag) => (
              <div
                key={ag.agentName}
                className="flex items-center justify-between rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-xs"
              >
                <span className="font-mono text-slate-200">{ag.agentName}</span>
                <span className="text-slate-400">
                  {ag.runs} runs · {ag.avgDurationMs} ms avg · {ag.findings} findings
                </span>
              </div>
            ))}
            {!loading && (!stats?.agentStats || stats.agentStats.length === 0) && (
              <p className="text-xs text-slate-500">Run a review to record agent telemetry.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <h2 className="text-sm font-semibold text-white">Recent Audit Activity</h2>
          <div className="mt-4 space-y-2">
            {(stats?.recentActivities || []).map((act) => (
              <div
                key={act.id}
                className="flex items-center justify-between rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-xs"
              >
                <span className="font-mono text-slate-300">{act.action}</span>
                <span className="text-slate-500">
                  {new Date(act.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-200">Platform Infrastructure Telemetry</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ServiceHealthCard
            name="Express API"
            role="Gateway, RBAC & Queues"
            icon={Server}
            status={healthData ? SERVICE_STATUS.HEALTHY : SERVICE_STATUS.UNAVAILABLE}
            detail={healthData ? `uptime: ${healthData.uptimeSeconds}s` : 'Offline'}
          />
          <ServiceHealthCard
            name="FastAPI AI Engine"
            role="LangGraph Orchestrator"
            icon={Cpu}
            status={deps.aiEngine?.status || SERVICE_STATUS.UNAVAILABLE}
            latencyMs={deps.aiEngine?.latencyMs}
            detail={
              deps.aiEngine?.details
                ? `Python ${deps.aiEngine.details.python_version} · LLM: ${
                    deps.aiEngine.details.openai_configured
                      ? deps.aiEngine.details.llm_provider || 'active'
                      : 'Static mode'
                  }`
                : 'Internal probe'
            }
          />
          <ServiceHealthCard
            name="MongoDB"
            role="Document Store"
            icon={Database}
            status={deps.mongodb?.status || SERVICE_STATUS.UNAVAILABLE}
            latencyMs={deps.mongodb?.latencyMs}
            detail={`state: ${deps.mongodb?.state || 'unknown'}`}
          />
          <ServiceHealthCard
            name="Redis"
            role="BullMQ Broker"
            icon={HardDrive}
            status={deps.redis?.status || SERVICE_STATUS.UNAVAILABLE}
            latencyMs={deps.redis?.latencyMs}
            detail={`state: ${deps.redis?.state || 'unknown'}`}
          />
        </div>
      </div>
    </div>
  );
}
