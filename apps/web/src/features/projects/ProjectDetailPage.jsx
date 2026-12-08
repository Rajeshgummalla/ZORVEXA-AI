import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, FolderGit2, GitBranch, ShieldCheck } from 'lucide-react';
import {
  getProjectRequest,
  listRepositoriesRequest,
  listReviewsRequest,
} from '../../services/apiClient.js';
import { ReviewStatusBadge } from '../../components/SeverityBadge.jsx';

export function ProjectDetailPage() {
  const { id } = useParams();
  const [project, setProject] = useState(null);
  const [repos, setRepos] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, reposRes, reviewsRes] = await Promise.all([
        getProjectRequest(id),
        listRepositoriesRequest({ projectId: id }),
        listReviewsRequest({ projectId: id }),
      ]);
      setProject(projRes.data.project);
      setRepos(reposRes.data || []);
      setReviews(reviewsRes.data || []);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load project details');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  if (loading) {
    return <div className="h-40 animate-pulse rounded-xl border border-borderSubtle bg-surface" />;
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-xs text-rose-200">
        {error}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center justify-between border-b border-borderSubtle pb-5">
        <div>
          <Link
            to="/projects"
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Projects
          </Link>
          <div className="mt-2 flex items-center gap-2.5">
            <FolderGit2 className="h-5 w-5 text-accentBlue" />
            <h1 className="text-xl font-semibold text-white">{project?.name}</h1>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            {project?.description || 'Engineering project workspace'}
          </p>
        </div>

        <Link
          to={`/repositories?projectId=${id}`}
          className="rounded-lg bg-accentBlue px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
        >
          Connect Repository
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-accentCyan" />
            <h2 className="text-sm font-semibold text-white">Connected Repositories ({repos.length})</h2>
          </div>
          <div className="mt-4 space-y-2.5">
            {repos.map((repo) => (
              <div
                key={repo.id}
                className="flex items-center justify-between rounded-lg border border-borderSubtle bg-panel px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-medium text-white">{repo.fullName}</p>
                  <p className="text-slate-400">Branch: {repo.defaultBranch}</p>
                </div>
                <Link
                  to={`/reviews?repoId=${repo.id}`}
                  className="rounded-md bg-accentBlue/15 px-2.5 py-1 text-accentBlue hover:bg-accentBlue/25"
                >
                  Run Review
                </Link>
              </div>
            ))}
            {repos.length === 0 && (
              <p className="text-xs text-slate-500">No repositories connected to this project.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-borderSubtle bg-surface p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">Review History ({reviews.length})</h2>
          </div>
          <div className="mt-4 space-y-2.5">
            {reviews.map((rev) => (
              <Link
                key={rev.id}
                to={`/reviews/${rev.id}`}
                className="flex items-center justify-between rounded-lg border border-borderSubtle bg-panel px-3.5 py-2.5 text-xs hover:border-slate-600"
              >
                <div>
                  <p className="font-medium text-white">
                    {rev.repositoryId?.fullName || 'Repository'} ({rev.reviewType})
                  </p>
                  <p className="text-slate-400">
                    {rev.stats?.totalFindings || 0} findings · {new Date(rev.createdAt).toLocaleString()}
                  </p>
                </div>
                <ReviewStatusBadge status={rev.status} />
              </Link>
            ))}
            {reviews.length === 0 && (
              <p className="text-xs text-slate-500">No code reviews triggered yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
