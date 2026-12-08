import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { hasPermission, PERMISSIONS } from '@devcrew/shared-types';
import {
  ArrowLeft,
  Bot,
  Download,
  FileCode2,
  FileText,
  StopCircle,
} from 'lucide-react';
import {
  cancelReviewRequest,
  downloadReviewPdfReport,
  getReviewJsonReportRequest,
  getReviewRequest,
  listReviewFindingsRequest,
  updateFindingStatusRequest,
} from '../../services/apiClient.js';
import { getSocketClient } from '../../services/socketClient.js';
import { ReviewStatusBadge, SeverityBadge } from '../../components/SeverityBadge.jsx';

export function ReviewDetailPage() {
  const { id } = useParams();
  const { user, accessToken } = useSelector((state) => state.auth);
  const canExecute = hasPermission(user?.role, PERMISSIONS.REVIEWS_EXECUTE);

  const [review, setReview] = useState(null);
  const [agentRuns, setAgentRuns] = useState([]);
  const [agentMessages, setAgentMessages] = useState([]);
  const [findings, setFindings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [selectedFindingId, setSelectedFindingId] = useState('');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const loadAll = useCallback(async () => {
    try {
      const [detailRes, findingsRes] = await Promise.all([
        getReviewRequest(id),
        listReviewFindingsRequest(id, { limit: 200 }),
      ]);
      const rev = detailRes.data.review;
      setReview(rev);
      setAgentRuns(detailRes.data.agentRuns || []);
      setAgentMessages(detailRes.data.agentMessages || []);
      const fList = findingsRes.data || [];
      setFindings(fList);

      if (!selectedFilePath && rev?.filesSnapshot?.length) {
        setSelectedFilePath(rev.filesSnapshot[0].path);
      }
      if (!selectedFindingId && fList.length > 0) {
        setSelectedFindingId(fList[0].id);
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load review details');
    } finally {
      setLoading(false);
    }
  }, [id, selectedFilePath, selectedFindingId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!accessToken) return undefined;
    const socket = getSocketClient(accessToken);
    if (!socket.connected) {
      socket.connect();
    }
    socket.emit('review:subscribe', id);

    const handleProgress = (payload) => {
      if (payload.reviewId !== id) return;
      setReview((prev) =>
        prev
          ? {
              ...prev,
              status: payload.status || prev.status,
              progress: payload.progress ?? prev.progress,
              currentStage: payload.currentStage || prev.currentStage,
            }
          : prev
      );
      if (payload.agentRuns?.length) {
        setAgentRuns(
          payload.agentRuns.map((r) => ({
            id: r.agent_name,
            agentName: r.agent_name,
            status: r.status,
            currentTask: r.current_task,
            durationMs: r.duration_ms,
            findingsCount: r.findings_count,
            tokenUsage: { totalTokens: r.token_usage?.total_tokens || 0 },
          }))
        );
      }
    };

    const handleTerminal = () => {
      loadAll();
    };

    socket.on('review:progress', handleProgress);
    socket.on('review:completed', handleTerminal);
    socket.on('review:failed', handleTerminal);
    socket.on('review:cancelled', handleTerminal);

    return () => {
      socket.emit('review:unsubscribe', id);
      socket.off('review:progress', handleProgress);
      socket.off('review:completed', handleTerminal);
      socket.off('review:failed', handleTerminal);
      socket.off('review:cancelled', handleTerminal);
    };
  }, [id, accessToken, loadAll]);

  useEffect(() => {
    if (!review || !['queued', 'running'].includes(review.status)) {
      return undefined;
    }
    const timer = setInterval(loadAll, 2500);
    return () => clearInterval(timer);
  }, [review, loadAll]);

  const handleCancel = async () => {
    try {
      await cancelReviewRequest(id);
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to cancel review');
    }
  };

  const handleFindingStatus = async (findingId, status) => {
    try {
      const res = await updateFindingStatusRequest(id, findingId, status);
      setFindings((prev) => prev.map((f) => (f.id === findingId ? res.data.finding : f)));
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to update finding status');
    }
  };

  const handleDownloadJson = async () => {
    const res = await getReviewJsonReportRequest(id);
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `devcrew-review-${id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = async () => {
    const blob = await downloadReviewPdfReport(id);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `devcrew-review-${id}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredFindings = useMemo(() => {
    return findings.filter((f) => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      return true;
    });
  }, [findings, severityFilter, categoryFilter]);

  const files = review?.filesSnapshot || [];
  const activeFile = files.find((f) => f.path === selectedFilePath) || files[0] || null;
  const activeFinding =
    filteredFindings.find((f) => f.id === selectedFindingId) || filteredFindings[0] || null;

  const fileFindingMap = useMemo(() => {
    const map = {};
    for (const f of findings) {
      map[f.filePath] = (map[f.filePath] || 0) + 1;
    }
    return map;
  }, [findings]);

  if (loading) {
    return <div className="h-48 animate-pulse rounded-xl border border-borderSubtle bg-surface" />;
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-xs text-rose-200">
        {error}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-borderSubtle pb-5 sm:flex-row sm:items-center">
        <div>
          <Link
            to="/reviews"
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Code Reviews
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-white">
              {review?.repositoryId?.fullName || 'Code Review'}
            </h1>
            <ReviewStatusBadge status={review?.status} />
            <span className="rounded-md border border-borderSubtle bg-panel px-2 py-0.5 font-mono text-xs text-slate-300">
              {review?.reviewType} · {review?.branch}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {['queued', 'running'].includes(review?.status) && canExecute && (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20"
            >
              <StopCircle className="h-3.5 w-3.5" />
              Cancel Review
            </button>
          )}
          {review?.status === 'completed' && (
            <>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-600"
              >
                <FileText className="h-3.5 w-3.5 text-accentCyan" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accentBlue px-3 py-2 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Download className="h-3.5 w-3.5" />
                Export PDF
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live Execution Monitor */}
      <div className="rounded-xl border border-borderSubtle bg-surface p-5 space-y-4">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-200">
            Workflow Stage: <span className="font-mono text-accentCyan">{review?.currentStage}</span>
          </span>
          <span className="font-mono text-slate-300">{review?.progress || 0}%</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-panel">
          <div
            className="h-full bg-accentBlue transition-all duration-300"
            style={{ width: `${review?.progress || 0}%` }}
          />
        </div>

        {review?.errorMessage && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 font-mono text-xs text-rose-200">
            {review.errorMessage}
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {agentRuns.map((run) => (
            <div
              key={run.id || run.agentName}
              className="rounded-lg border border-borderSubtle bg-panel p-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-mono font-medium text-white">
                  <Bot className="h-3.5 w-3.5 text-accentCyan" />
                  {run.agentName}
                </span>
                <ReviewStatusBadge status={run.status} />
              </div>
              <p className="mt-1.5 text-slate-400">{run.currentTask}</p>
              {run.error && (
                <p className="mt-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
                  {run.error}
                </p>
              )}
              <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-slate-400">
                <span>{run.durationMs || 0} ms</span>
                <span>{run.findingsCount || 0} findings</span>
                <span>{run.tokenUsage?.totalTokens || 0} tok</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {review?.executiveSummary && (
        <div className="rounded-xl border border-borderSubtle bg-surface p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Executive Summary</h2>
            <span className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[11px] text-accentCyan">
              {review.analysisMode}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-slate-300">{review.executiveSummary}</p>
          {review.recommendations?.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-400">
              {review.recommendations.map((rec, i) => (
                <li key={i}>{rec}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Code Review Results: File Explorer + Line Code Viewer + Findings */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-borderSubtle bg-surface p-4 lg:col-span-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Files ({files.length})
          </h2>
          <div className="mt-3 space-y-1">
            {files.map((file) => (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedFilePath(file.path)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs ${
                  activeFile?.path === file.path
                    ? 'bg-accentBlue/15 text-accentBlue'
                    : 'text-slate-300 hover:bg-panel'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate font-mono">
                  <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{file.path}</span>
                </span>
                {fileFindingMap[file.path] ? (
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">
                    {fileFindingMap[file.path]}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface p-4 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-borderSubtle pb-2.5">
            <span className="font-mono text-xs text-slate-200">
              {activeFile?.path || 'No file selected'}
            </span>
          </div>

          <div className="mt-3 max-h-[520px] overflow-auto rounded-lg border border-borderSubtle bg-canvas p-2 font-mono text-xs">
            {activeFile ? (
              activeFile.content.split('\n').map((lineText, idx) => {
                const lineNum = idx + 1;
                const lineFindings = findings.filter(
                  (f) =>
                    f.filePath === activeFile.path &&
                    lineNum >= f.startLine &&
                    lineNum <= f.endLine
                );
                const isSelectedLine =
                  activeFinding &&
                  activeFinding.filePath === activeFile.path &&
                  lineNum >= activeFinding.startLine &&
                  lineNum <= activeFinding.endLine;

                return (
                  <div
                    key={lineNum}
                    className={`flex gap-3 px-2 py-0.5 ${
                      isSelectedLine
                        ? 'bg-amber-500/20'
                        : lineFindings.length > 0
                        ? 'bg-rose-500/10'
                        : ''
                    }`}
                  >
                    <span className="w-8 shrink-0 select-none text-right text-slate-600">
                      {lineNum}
                    </span>
                    <span className="whitespace-pre-wrap break-all text-slate-200">
                      {lineText || ' '}
                    </span>
                  </div>
                );
              })
            ) : (
              <p className="p-4 text-slate-500">Snapshot files will appear once fetched.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface p-4 lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Findings ({filteredFindings.length})
            </h2>
            <div className="flex gap-1.5">
              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="rounded border border-borderSubtle bg-panel px-2 py-1 text-[11px] text-slate-200"
              >
                <option value="all">All Severities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
                <option value="informational">Info</option>
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded border border-borderSubtle bg-panel px-2 py-1 text-[11px] text-slate-200"
              >
                <option value="all">All Agents</option>
                <option value="bug">Bug</option>
                <option value="security">Security</option>
                <option value="performance">Performance</option>
                <option value="code_quality">Quality</option>
              </select>
            </div>
          </div>

          <div className="max-h-[520px] space-y-2.5 overflow-y-auto pr-1">
            {filteredFindings.map((finding) => (
              <div
                key={finding.id}
                onClick={() => {
                  setSelectedFindingId(finding.id);
                  setSelectedFilePath(finding.filePath);
                }}
                className={`cursor-pointer rounded-lg border p-3 text-xs transition-colors ${
                  activeFinding?.id === finding.id
                    ? 'border-accentBlue bg-panel'
                    : 'border-borderSubtle bg-panel/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-white">{finding.title}</p>
                  <SeverityBadge severity={finding.severity} />
                </div>
                <p className="mt-1 font-mono text-[11px] text-accentCyan">
                  {finding.filePath}:{finding.startLine}-{finding.endLine} · {finding.agentName} (
                  {Math.round((finding.confidence || 0) * 100)}%)
                </p>
                <p className="mt-1.5 text-slate-300">{finding.explanation}</p>
                {finding.suggestedFix && (
                  <p className="mt-1.5 rounded bg-surface px-2 py-1.5 text-[11px] text-emerald-300">
                    Fix: {finding.suggestedFix}
                  </p>
                )}

                {canExecute && (
                  <div className="mt-2 flex items-center justify-between border-t border-borderSubtle pt-2">
                    <span className="font-mono text-[10px] uppercase text-slate-400">
                      Status: {finding.status}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleFindingStatus(finding.id, 'resolved');
                        }}
                        className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleFindingStatus(finding.id, 'dismissed');
                        }}
                        className="rounded border border-borderSubtle bg-surface px-2 py-0.5 text-[10px] text-slate-400"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {filteredFindings.length === 0 && (
              <p className="py-8 text-center text-xs text-slate-500">
                No findings match the current filters.
              </p>
            )}
          </div>
        </div>
      </div>

      {agentMessages.length > 0 && (
        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <h2 className="text-sm font-semibold text-white">Agent Activity Log</h2>
          <div className="mt-3 space-y-1.5 font-mono text-xs">
            {agentMessages.map((msg) => (
              <div
                key={msg.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-borderSubtle bg-panel px-3 py-1.5"
              >
                <span className="text-slate-300">
                  <span className="text-accentBlue">{msg.fromAgent}</span> →{' '}
                  <span className="text-accentCyan">{msg.toAgent}</span>: {msg.content}
                </span>
                <span className="text-[11px] text-slate-500">
                  {new Date(msg.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
