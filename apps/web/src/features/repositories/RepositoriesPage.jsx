import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { hasPermission, PERMISSIONS } from '@devcrew/shared-types';
import {
  CheckCircle2,
  ExternalLink,
  GitBranch,
  GitCommit,
  GitPullRequest,
  Github,
  Link2Off,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  connectGitHubAccountRequest,
  connectRepositoryRequest,
  deleteRepositoryRequest,
  disconnectGitHubAccountRequest,
  getGitHubOAuthUrlRequest,
  getGitHubStatusRequest,
  getRepoBranchesRequest,
  getRepoCommitsRequest,
  getRepoPullsRequest,
  listGitHubAccountReposRequest,
  listProjectsRequest,
  listRepositoriesRequest,
} from '../../services/apiClient.js';

export function RepositoriesPage() {
  const { user } = useSelector((state) => state.auth);
  const [searchParams] = useSearchParams();
  const canWrite = hasPermission(user?.role, PERMISSIONS.REPOSITORIES_WRITE);

  const [projects, setProjects] = useState([]);
  const [repositories, setRepositories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const [githubStatus, setGithubStatus] = useState({
    connected: false,
    username: '',
    avatarUrl: '',
    profileUrl: '',
    oauthConfigured: false,
  });
  const [ghTokenInput, setGhTokenInput] = useState('');
  const [ghConnecting, setGhConnecting] = useState(false);
  const [ghRepos, setGhRepos] = useState([]);
  const [ghReposLoading, setGhReposLoading] = useState(false);
  const [ghSearch, setGhSearch] = useState('');

  const [projectId, setProjectId] = useState(searchParams.get('projectId') || '');
  const [repoInput, setRepoInput] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [verifyWithGitHub, setVerifyWithGitHub] = useState(true);
  const [connectingRepo, setConnectingRepo] = useState(false);

  const [inspectedRepo, setInspectedRepo] = useState(null);
  const [branches, setBranches] = useState([]);
  const [commits, setCommits] = useState([]);
  const [pulls, setPulls] = useState([]);
  const [inspectLoading, setInspectLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, reposRes, ghStatusRes] = await Promise.all([
        listProjectsRequest({ limit: 50 }),
        listRepositoriesRequest({ limit: 50 }),
        getGitHubStatusRequest(),
      ]);
      const projList = projRes.data || [];
      setProjects(projList);
      setRepositories(reposRes.data || []);
      setGithubStatus(ghStatusRes.data || {});
      if (!projectId && projList.length > 0) {
        setProjectId(projList[0].id);
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load repositories');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (searchParams.get('github') === 'connected') {
      setNotice('GitHub OAuth 2.0 account connected successfully.');
    }
  }, [searchParams]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleLoadMyGitHubRepos = useCallback(async () => {
    setGhReposLoading(true);
    setError(null);
    try {
      const res = await listGitHubAccountReposRequest();
      setGhRepos(res.data || []);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load your GitHub repositories');
    } finally {
      setGhReposLoading(false);
    }
  }, []);

  useEffect(() => {
    if (githubStatus.connected) {
      handleLoadMyGitHubRepos();
    }
  }, [githubStatus.connected, handleLoadMyGitHubRepos]);

  const handleConnectGitHubAccount = async (event) => {
    event.preventDefault();
    setGhConnecting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await connectGitHubAccountRequest({ accessToken: ghTokenInput });
      setGithubStatus((prev) => ({ ...prev, ...res.data }));
      setGhTokenInput('');
      setNotice(`Connected GitHub account @${res.data.username}`);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'GitHub account authentication failed');
    } finally {
      setGhConnecting(false);
    }
  };

  const handleOAuthConnect = async () => {
    setError(null);
    try {
      const res = await getGitHubOAuthUrlRequest();
      if (res.data?.configured && res.data?.url) {
        window.location.href = res.data.url;
      } else {
        setError(
          `GitHub OAuth 2.0 is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env with Authorization callback URL: ${
            res.data?.callbackUrl || 'http://localhost:5173/api/v1/github/oauth/callback'
          }`
        );
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to start GitHub OAuth 2.0');
    }
  };

  const handleDisconnectGitHub = async () => {
    setError(null);
    try {
      await disconnectGitHubAccountRequest();
      setGithubStatus((prev) => ({
        ...prev,
        connected: false,
        username: '',
        avatarUrl: '',
        profileUrl: '',
      }));
      setGhRepos([]);
      setNotice('GitHub account disconnected');
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to disconnect GitHub account');
    }
  };

  const connectRepoTarget = async (targetRepoInput, customToken = '') => {
    setConnectingRepo(true);
    setError(null);
    setNotice(null);
    try {
      await connectRepositoryRequest({
        ...(projectId ? { projectId } : {}),
        repoInput: targetRepoInput,
        accessToken: customToken,
        verifyWithGitHub,
      });
      setRepoInput('');
      setAccessToken('');
      setNotice(`Connected ${targetRepoInput}`);
      await loadData();
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Failed to connect repository');
    } finally {
      setConnectingRepo(false);
    }
  };

  const handleManualConnect = async (event) => {
    event.preventDefault();
    await connectRepoTarget(repoInput, accessToken);
  };

  const handleInspect = async (repo) => {
    setInspectedRepo(repo);
    setInspectLoading(true);
    setError(null);
    try {
      const [branchesRes, commitsRes, pullsRes] = await Promise.all([
        getRepoBranchesRequest(repo.id),
        getRepoCommitsRequest(repo.id, repo.defaultBranch),
        getRepoPullsRequest(repo.id),
      ]);
      setBranches(branchesRes.data || []);
      setCommits(commitsRes.data || []);
      setPulls(pullsRes.data || []);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to fetch GitHub metadata');
      setBranches([]);
      setCommits([]);
      setPulls([]);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleDelete = async (id) => {
    setError(null);
    try {
      await deleteRepositoryRequest(id);
      setRepositories((prev) => prev.filter((r) => r.id !== id));
      if (inspectedRepo?.id === id) {
        setInspectedRepo(null);
      }
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to disconnect repository');
    }
  };

  const connectedNames = useMemo(
    () => new Set(repositories.map((r) => r.fullName.toLowerCase())),
    [repositories]
  );

  const filteredGhRepos = useMemo(() => {
    const q = ghSearch.trim().toLowerCase();
    if (!q) return ghRepos;
    return ghRepos.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q)
    );
  }, [ghRepos, ghSearch]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="border-b border-borderSubtle pb-5">
        <h1 className="text-xl font-semibold text-white">GitHub Integration & Repositories</h1>
        <p className="mt-1 text-sm text-slate-400">
          Connect your GitHub account to browse private/public repos, or add any GitHub repository directly.
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* 1. GitHub Account Connection Panel */}
      <div className="rounded-xl border border-borderSubtle bg-surface p-5 space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-borderSubtle bg-panel text-white">
              <Github className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">GitHub Account Connection</h2>
              <p className="text-xs text-slate-400">
                Tokens are encrypted with AES-256-GCM at rest and used read-only to list repos, branches, commits, and PRs.
              </p>
            </div>
          </div>

          {githubStatus.connected && (
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />@{githubStatus.username}
              </span>
              {canWrite && (
                <button
                  type="button"
                  onClick={handleDisconnectGitHub}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs text-slate-300 hover:border-rose-500/40 hover:text-rose-300"
                >
                  <Link2Off className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              )}
            </div>
          )}
        </div>

        {!githubStatus.connected && canWrite && (
          <div className="space-y-3 border-t border-borderSubtle pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-borderSubtle bg-panel p-3.5">
              <div>
                <p className="text-xs font-medium text-white">GitHub OAuth 2.0</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Callback URL:{' '}
                  <code className="font-mono text-accentCyan">
                    {githubStatus.callbackUrl || 'http://localhost:5173/api/v1/github/oauth/callback'}
                  </code>
                </p>
              </div>
              <button
                type="button"
                onClick={handleOAuthConnect}
                className="inline-flex items-center gap-2 rounded-lg bg-accentBlue px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Github className="h-4 w-4" />
                Connect with GitHub OAuth 2.0
              </button>
            </div>

            <form onSubmit={handleConnectGitHubAccount} className="flex flex-col gap-3 sm:flex-row">
              <input
                type="password"
                required
                value={ghTokenInput}
                onChange={(e) => setGhTokenInput(e.target.value)}
                placeholder="Or paste GitHub Personal Access Token (ghp_... or github_pat_...)"
                className="flex-1 rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
              <button
                type="submit"
                disabled={ghConnecting}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-borderSubtle bg-panel px-4 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-60"
              >
                <Github className="h-4 w-4" />
                {ghConnecting ? 'Verifying...' : 'Connect via Token'}
              </button>
            </form>

            <p className="text-[11px] text-slate-400">
              Need a read-only token?{' '}
              <a
                href="https://github.com/settings/tokens/new?scopes=repo,read:user&description=DevCrew%20AI"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-accentCyan hover:underline"
              >
                Generate a GitHub token with repo read access
                <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          </div>
        )}

        {/* Connected GitHub Account Repo Browser */}
        {githubStatus.connected && (
          <div className="space-y-3 border-t border-borderSubtle pt-4">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={ghSearch}
                  onChange={(e) => setGhSearch(e.target.value)}
                  placeholder="Filter your GitHub repositories..."
                  className="w-60 bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleLoadMyGitHubRepos}
                disabled={ghReposLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs text-slate-200 hover:border-slate-600"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${ghReposLoading ? 'animate-spin' : ''}`} />
                Refresh GitHub Repos
              </button>
            </div>

            <div className="grid max-h-64 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
              {filteredGhRepos.map((ghRepo) => {
                const alreadyConnected = connectedNames.has(ghRepo.fullName.toLowerCase());
                return (
                  <div
                    key={ghRepo.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-borderSubtle bg-panel px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 truncate font-medium text-white">
                        {ghRepo.isPrivate && <Lock className="h-3 w-3 shrink-0 text-amber-400" />}
                        <span className="truncate">{ghRepo.fullName}</span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {ghRepo.language} · {ghRepo.defaultBranch}
                      </p>
                    </div>
                    {alreadyConnected ? (
                      <span className="shrink-0 rounded bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-300">
                        Connected
                      </span>
                    ) : (
                      canWrite && (
                        <button
                          type="button"
                          disabled={connectingRepo}
                          onClick={() => connectRepoTarget(ghRepo.fullName)}
                          className="shrink-0 rounded-md bg-accentBlue px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                        >
                          Connect
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 2. Direct / Manual Repository Connect */}
      {canWrite && (
        <form
          onSubmit={handleManualConnect}
          className="space-y-4 rounded-xl border border-borderSubtle bg-surface p-5"
        >
          <h2 className="text-sm font-semibold text-white">Connect Repository by URL or `owner/repo`</h2>
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-300">Target Project</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white"
              >
                {projects.length === 0 ? (
                  <option value="">Default Project (auto-created)</option>
                ) : (
                  projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                GitHub Repository (`owner/repo` or URL)
              </label>
              <input
                type="text"
                required
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="octocat/Hello-World"
                className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Override Token (Optional)
              </label>
              <input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder={
                  githubStatus.connected
                    ? 'Using connected GitHub account'
                    : 'ghp_... (for private repos)'
                }
                className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={verifyWithGitHub}
                onChange={(e) => setVerifyWithGitHub(e.target.checked)}
                className="rounded border-borderSubtle bg-panel"
              />
              Verify repository metadata via GitHub API on connect
            </label>

            <button
              type="submit"
              disabled={connectingRepo}
              className="inline-flex items-center gap-2 rounded-lg bg-accentBlue px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              {connectingRepo ? 'Connecting...' : 'Connect Repository'}
            </button>
          </div>
        </form>
      )}

      {/* 3. Connected Repositories Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {repositories.map((repo) => (
          <div
            key={repo.id}
            className="space-y-3 rounded-xl border border-borderSubtle bg-surface p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <GitBranch className="h-4 w-4 text-accentCyan" />
                  {repo.fullName}
                  {repo.isPrivate && <Lock className="h-3 w-3 text-amber-400" />}
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Project: {repo.projectId?.name || 'Default Project'} · Branch:{' '}
                  <span className="font-mono text-slate-300">{repo.defaultBranch}</span> ·{' '}
                  {repo.metadata?.language || 'Unknown'}
                </p>
              </div>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => handleDelete(repo.id)}
                  className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
              <button
                type="button"
                onClick={() => handleInspect(repo)}
                className="rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-slate-200 hover:border-slate-600"
              >
                Inspect Branches, Commits & PRs
              </button>
              <Link
                to={`/reviews?repoId=${repo.id}`}
                className="rounded-lg bg-accentBlue/15 px-3 py-1.5 font-medium text-accentBlue hover:bg-accentBlue/25"
              >
                Start Code Review
              </Link>
            </div>
          </div>
        ))}
      </div>

      {!loading && repositories.length === 0 && (
        <div className="rounded-xl border border-dashed border-borderSubtle p-10 text-center text-sm text-slate-400">
          No repositories connected yet. Connect your GitHub account or enter a repository above.
        </div>
      )}

      {inspectedRepo && (
        <div className="space-y-4 rounded-xl border border-borderSubtle bg-surface p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              GitHub Metadata: {inspectedRepo.fullName}
            </h2>
            {inspectLoading && <span className="text-xs text-accentCyan">Loading...</span>}
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <div>
              <h3 className="text-xs font-medium text-slate-400">Branches ({branches.length})</h3>
              <div className="mt-2 space-y-1.5">
                {branches.map((b) => (
                  <div
                    key={b.name}
                    className="flex items-center justify-between rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs"
                  >
                    <span className="font-mono text-slate-200">{b.name}</span>
                    <span className="font-mono text-slate-500">{b.sha.slice(0, 7)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-medium text-slate-400">Recent Commits ({commits.length})</h3>
              <div className="mt-2 space-y-1.5">
                {commits.slice(0, 8).map((c) => (
                  <div
                    key={c.sha}
                    className="flex items-center justify-between gap-2 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs"
                  >
                    <span className="flex items-center gap-2 truncate text-slate-200">
                      <GitCommit className="h-3.5 w-3.5 shrink-0 text-accentBlue" />
                      <span className="truncate">{c.message}</span>
                    </span>
                    <span className="font-mono text-slate-500">{c.shortSha}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-medium text-slate-400">
                Open Pull Requests ({pulls.length})
              </h3>
              <div className="mt-2 space-y-1.5">
                {pulls.map((pr) => (
                  <a
                    key={pr.number}
                    href={pr.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-2 rounded-lg border border-borderSubtle bg-panel px-3 py-1.5 text-xs hover:border-slate-600"
                  >
                    <span className="flex items-center gap-2 truncate text-slate-200">
                      <GitPullRequest className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span className="truncate">
                        #{pr.number} {pr.title}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{pr.headBranch}</span>
                  </a>
                ))}
                {!inspectLoading && pulls.length === 0 && (
                  <p className="text-xs text-slate-500">No open pull requests.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
