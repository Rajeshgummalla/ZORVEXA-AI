import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileBarChart2, FileText } from 'lucide-react';
import {
  downloadReviewPdfReport,
  getReviewJsonReportRequest,
  listReviewsRequest,
} from '../../services/apiClient.js';

export function ReportsPage() {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listReviewsRequest({ status: 'completed', limit: 50 });
      setReviews(res.data || []);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load reports');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const exportJson = async (id) => {
    const res = await getReviewJsonReportRequest(id);
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `devcrew-review-${id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = async (id) => {
    const blob = await downloadReviewPdfReport(id);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `devcrew-review-${id}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="border-b border-borderSubtle pb-5">
        <h1 className="text-xl font-semibold text-white">Engineering Reports</h1>
        <p className="mt-1 text-sm text-slate-400">
          Download structured JSON and PDF audit reports for completed code reviews.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="space-y-4">
        {reviews.map((rev) => (
          <div
            key={rev.id}
            className="flex flex-col justify-between gap-4 rounded-xl border border-borderSubtle bg-surface p-5 sm:flex-row sm:items-center"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <FileBarChart2 className="h-4 w-4 text-accentCyan" />
                <Link
                  to={`/reviews/${rev.id}`}
                  className="text-sm font-semibold text-white hover:text-accentCyan"
                >
                  {rev.repositoryId?.fullName || 'Repository'} ({rev.branch})
                </Link>
              </div>
              <p className="text-xs text-slate-400">{rev.executiveSummary}</p>
              <p className="font-mono text-[11px] text-slate-500">
                {rev.stats?.totalFindings || 0} findings · Critical: {rev.stats?.critical || 0} ·
                High: {rev.stats?.high || 0} · {new Date(rev.completedAt || rev.createdAt).toLocaleString()}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => exportJson(rev.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-600"
              >
                <FileText className="h-3.5 w-3.5 text-accentCyan" />
                JSON
              </button>
              <button
                type="button"
                onClick={() => exportPdf(rev.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accentBlue px-3 py-2 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Download className="h-3.5 w-3.5" />
                PDF
              </button>
            </div>
          </div>
        ))}

        {!loading && reviews.length === 0 && (
          <div className="rounded-xl border border-dashed border-borderSubtle p-10 text-center text-sm text-slate-400">
            No completed reports yet. Run a review on the Code Reviews page first.
          </div>
        )}
      </div>
    </div>
  );
}
