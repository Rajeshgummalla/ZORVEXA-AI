import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { hasPermission, PERMISSIONS, REVIEW_TYPES } from '@devcrew/shared-types';
import { FileCode2, Play, ShieldCheck } from 'lucide-react';
import { extractPaywallPayload, showPaywall } from '../billing/subscriptionSlice.js';
import {
  createReviewRequest,
  listRepositoriesRequest,
  listReviewsRequest,
} from '../../services/apiClient.js';
import { ReviewStatusBadge } from '../../components/SeverityBadge.jsx';

export function ReviewsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useSelector((state) => state.auth);
  const canExecute = hasPermission(user?.role, PERMISSIONS.REVIEWS_EXECUTE);

  const [repositories, setRepositories] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [repositoryId, setRepositoryId] = useState(searchParams.get('repoId') || '');
  const [reviewType, setReviewType] = useState(REVIEW_TYPES.FULL);
  const [branch, setBranch] = useState('main');
  const [commitSha, setCommitSha] = useState('');
  const [customInstructions, setCustomInstructions] = useState('');
  const [useInlineCode, setUseInlineCode] = useState(false);
  const [inlineFilePath, setInlineFilePath] = useState('src/service.js');
  const [inlineFileContent, setInlineFileContent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reposRes, reviewsRes] = await Promise.all([
        listRepositoriesRequest({ limit: 50 }),
        listReviewsRequest({ limit: 50 }),
      ]);
      const repoList = reposRes.data || [];
      setRepositories(repoList);
      setReviews(reviewsRes.data || []);
      if (!repositoryId && repoList.length > 0) {
        setRepositoryId(repoList[0].id);
        setBranch(repoList[0].defaultBranch || 'main');
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load code reviews');
    } finally {
      setLoading(false);
    }
  }, [repositoryId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRepoChange = (newId) => {
    setRepositoryId(newId);
    const matched = repositories.find((r) => r.id === newId);
    if (matched?.defaultBranch) {
      setBranch(matched.defaultBranch);
    }
  };

  const handleStartReview = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const files =
        useInlineCode && inlineFileContent.trim()
          ? [{ path: inlineFilePath.trim() || 'snippet.js', content: inlineFileContent }]
          : [];

      const res = await createReviewRequest({
        repositoryId,
        reviewType,
        branch,
        commitSha,
        customInstructions,
        files,
      });

      navigate(`/reviews/${res.data.review.id}`);
    } catch (err) {
      const paywall = extractPaywallPayload(err);
      if (paywall) {
        dispatch(showPaywall(paywall));
      }
      setError(err.response?.data?.error?.message || 'Failed to start code review');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="border-b border-borderSubtle pb-5">
        <h1 className="text-xl font-semibold text-white">Code Reviews</h1>
        <p className="mt-1 text-sm text-slate-400">
          Dispatch LangGraph multi-agent reviews and inspect real-time execution and findings.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {canExecute && (
        <form
          onSubmit={handleStartReview}
          className="space-y-4 rounded-xl border border-borderSubtle bg-surface p-5"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accentBlue" />
            <h2 className="text-sm font-semibold text-white">Start New Code Review</h2>
          </div>

          {repositories.length === 0 ? (
            <p className="text-xs text-amber-300">
              Connect a repository first on the{' '}
              <Link to="/repositories" className="underline">
                Repositories page
              </Link>
              .
            </p>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Repository</label>
                  <select
                    required
                    value={repositoryId}
                    onChange={(e) => handleRepoChange(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white"
                  >
                    {repositories.map((repo) => (
                      <option key={repo.id} value={repo.id}>
                        {repo.fullName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300">Review Type</label>
                  <select
                    value={reviewType}
                    onChange={(e) => setReviewType(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white"
                  >
                    <option value={REVIEW_TYPES.FULL}>Full Code Review</option>
                    <option value={REVIEW_TYPES.SECURITY}>Security Review</option>
                    <option value={REVIEW_TYPES.PERFORMANCE}>Performance Review</option>
                    <option value={REVIEW_TYPES.BUG_DETECTION}>Bug Detection</option>
                    <option value={REVIEW_TYPES.CODE_QUALITY}>Code Quality Review</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300">Branch</label>
                  <input
                    type="text"
                    required
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white focus:border-accentBlue focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Commit SHA (Optional)
                  </label>
                  <input
                    type="text"
                    value={commitSha}
                    onChange={(e) => setCommitSha(e.target.value)}
                    placeholder="HEAD"
                    className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Custom Review Instructions (Optional)
                </label>
                <input
                  type="text"
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  placeholder="Focus on auth middleware, database query loops, and input validation"
                  className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
                />
              </div>

              <div className="rounded-lg border border-borderSubtle bg-panel p-4">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-300">
                  <input
                    type="checkbox"
                    checked={useInlineCode}
                    onChange={(e) => setUseInlineCode(e.target.checked)}
                  />
                  <FileCode2 className="h-3.5 w-3.5 text-accentCyan" />
                  Submit custom source file content directly (leave unchecked to fetch directly from GitHub)
                </label>

                {useInlineCode && (
                  <div className="mt-3 space-y-3">
                    <input
                      type="text"
                      value={inlineFilePath}
                      onChange={(e) => setInlineFilePath(e.target.value)}
                      placeholder="src/auth.js"
                      className="w-full rounded-lg border border-borderSubtle bg-surface px-3 py-1.5 font-mono text-xs text-white"
                    />
                    <textarea
                      rows={6}
                      value={inlineFileContent}
                      onChange={(e) => setInlineFileContent(e.target.value)}
                      placeholder="Paste code to inspect..."
                      className="w-full rounded-lg border border-borderSubtle bg-surface p-3 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-accentBlue focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-lg bg-accentBlue px-5 py-2.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5" />
                {submitting ? 'Dispatching Agents...' : 'Start Multi-Agent Review'}
              </button>
            </>
          )}
        </form>
      )}

      <div className="rounded-xl border border-borderSubtle bg-surface p-5">
        <h2 className="text-sm font-semibold text-white">Review History</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-borderSubtle text-slate-400">
              <tr>
                <th className="py-2.5 pr-4 font-medium">Repository</th>
                <th className="py-2.5 pr-4 font-medium">Type</th>
                <th className="py-2.5 pr-4 font-medium">Branch</th>
                <th className="py-2.5 pr-4 font-medium">Findings</th>
                <th className="py-2.5 pr-4 font-medium">Status</th>
                <th className="py-2.5 text-right font-medium">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderSubtle">
              {reviews.map((rev) => (
                <tr key={rev.id} className="text-slate-300 hover:bg-panel/60">
                  <td className="py-3 pr-4">
                    <Link
                      to={`/reviews/${rev.id}`}
                      className="font-medium text-white hover:text-accentCyan"
                    >
                      {rev.repositoryId?.fullName || 'Repository'}
                    </Link>
                  </td>
                  <td className="py-3 pr-4 font-mono">{rev.reviewType}</td>
                  <td className="py-3 pr-4 font-mono text-slate-400">{rev.branch}</td>
                  <td className="py-3 pr-4">
                    {rev.stats?.totalFindings || 0} ({rev.stats?.critical || 0} crit)
                  </td>
                  <td className="py-3 pr-4">
                    <ReviewStatusBadge status={rev.status} />
                  </td>
                  <td className="py-3 text-right text-slate-400">
                    {new Date(rev.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
              {!loading && reviews.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No code reviews found.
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
