import { useCallback, useEffect, useState } from 'react';
import { Bot, RefreshCw } from 'lucide-react';
import { listAgentsRequest } from '../../services/apiClient.js';
import { ReviewStatusBadge } from '../../components/SeverityBadge.jsx';

export function AgentsPage() {
  const [agents, setAgents] = useState([]);
  const [recentRuns, setRecentRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadAgents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listAgentsRequest();
      setAgents(res.data?.agents || []);
      setRecentRuns(res.data?.recentRuns || []);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load agent telemetry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAgents();
  }, [loadAgents]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center justify-between border-b border-borderSubtle pb-5">
        <div>
          <h1 className="text-xl font-semibold text-white">AI Agents & Execution Logs</h1>
          <p className="mt-1 text-sm text-slate-400">
            LangGraph specialist agents, token usage, latency, and run history.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAgents}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-borderSubtle bg-surface px-3.5 py-2 text-xs text-slate-200 hover:border-slate-600"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {agents.map((agent) => (
          <div key={agent.key} className="rounded-xl border border-borderSubtle bg-surface p-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-borderSubtle bg-panel text-accentCyan">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">{agent.name}</h2>
                <p className="font-mono text-[11px] text-slate-400">{agent.key}</p>
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-400">{agent.description}</p>
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-borderSubtle pt-3 text-center text-xs">
              <div>
                <p className="text-slate-500">Runs</p>
                <p className="font-mono text-white">{agent.totalRuns}</p>
              </div>
              <div>
                <p className="text-slate-500">Avg ms</p>
                <p className="font-mono text-white">{agent.avgDurationMs}</p>
              </div>
              <div>
                <p className="text-slate-500">Findings</p>
                <p className="font-mono text-white">{agent.totalFindings}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-borderSubtle bg-surface p-5">
        <h2 className="text-sm font-semibold text-white">Recent Agent Executions</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-borderSubtle text-slate-400">
              <tr>
                <th className="py-2 pr-4 font-medium">Agent</th>
                <th className="py-2 pr-4 font-medium">Task</th>
                <th className="py-2 pr-4 font-medium">Duration</th>
                <th className="py-2 pr-4 font-medium">Tokens</th>
                <th className="py-2 pr-4 font-medium">Findings</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderSubtle">
              {recentRuns.map((run) => (
                <tr key={run.id} className="text-slate-300">
                  <td className="py-2.5 pr-4 font-mono text-white">{run.agentName}</td>
                  <td className="py-2.5 pr-4 text-slate-400">{run.currentTask}</td>
                  <td className="py-2.5 pr-4 font-mono">{run.durationMs} ms</td>
                  <td className="py-2.5 pr-4 font-mono">{run.tokenUsage?.totalTokens || 0}</td>
                  <td className="py-2.5 pr-4 font-mono">{run.findingsCount}</td>
                  <td className="py-2.5">
                    <ReviewStatusBadge status={run.status} />
                  </td>
                </tr>
              ))}
              {!loading && recentRuns.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No agent executions recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
