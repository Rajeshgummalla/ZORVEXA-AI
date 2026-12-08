import axios from 'axios';
import { AppError } from '../utils/appError.js';

const SOURCE_EXTENSIONS = new Set([
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.py',
  '.go',
  '.java',
  '.rb',
  '.php',
  '.rs',
  '.sql',
  '.yml',
  '.yaml',
  '.json',
  '.sh',
]);

const IGNORED_SEGMENTS = [
  'node_modules/',
  '.git/',
  'dist/',
  'build/',
  '.venv/',
  'venv/',
  '__pycache__/',
  'coverage/',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
];

function createGitHubClient(token = '') {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'DevCrew-AI-CodeReviewer/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return axios.create({
    baseURL: 'https://api.github.com',
    timeout: 12000,
    headers,
    proxy: false,
  });
}

export function parseGitHubRepoInput(repoInput) {
  const cleaned = (repoInput || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');

  const match = cleaned.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!match) {
    throw new AppError(
      'Repository must be a valid GitHub URL or owner/repo identifier',
      400,
      'INVALID_REPOSITORY'
    );
  }

  return {
    owner: match[1],
    name: match[2],
    fullName: `${match[1]}/${match[2]}`,
    repoUrl: `https://github.com/${match[1]}/${match[2]}`,
  };
}

function handleGitHubError(error, fullName) {
  const status = error.response?.status;
  if (status === 404) {
    throw new AppError(
      `GitHub repository ${fullName} was not found or requires an access token`,
      404,
      'GITHUB_REPO_NOT_FOUND'
    );
  }
  if (status === 401 || status === 403) {
    throw new AppError(
      'GitHub API authentication failed or rate limit exceeded',
      status,
      'GITHUB_AUTH_ERROR'
    );
  }
  throw new AppError(
    `Failed to reach GitHub API: ${error.message}`,
    502,
    'GITHUB_API_ERROR'
  );
}

export async function fetchRepoMetadata(fullName, token = '') {
  const client = createGitHubClient(token);
  try {
    const res = await client.get(`/repos/${fullName}`);
    return {
      fullName: res.data.full_name,
      name: res.data.name,
      description: res.data.description || '',
      defaultBranch: res.data.default_branch || 'main',
      isPrivate: Boolean(res.data.private),
      language: res.data.language || 'Unknown',
      stars: res.data.stargazers_count || 0,
      htmlUrl: res.data.html_url,
    };
  } catch (error) {
    handleGitHubError(error, fullName);
  }
}

export async function fetchRepoBranches(fullName, token = '') {
  const client = createGitHubClient(token);
  try {
    const res = await client.get(`/repos/${fullName}/branches`, {
      params: { per_page: 30 },
    });
    return (res.data || []).map((branch) => ({
      name: branch.name,
      sha: branch.commit?.sha || '',
      protected: Boolean(branch.protected),
    }));
  } catch (error) {
    handleGitHubError(error, fullName);
  }
}

export async function fetchRepoCommits(fullName, branch = 'main', token = '') {
  const client = createGitHubClient(token);
  try {
    const res = await client.get(`/repos/${fullName}/commits`, {
      params: { sha: branch, per_page: 20 },
    });
    return (res.data || []).map((commit) => ({
      sha: commit.sha,
      shortSha: commit.sha.slice(0, 7),
      message: (commit.commit?.message || '').split('\n')[0],
      author: commit.commit?.author?.name || commit.author?.login || 'Unknown',
      date: commit.commit?.author?.date || null,
    }));
  } catch (error) {
    handleGitHubError(error, fullName);
  }
}

function isInspectableSourceFile(filePath, size = 0) {
  if (!filePath || size > 40000) return false;
  if (IGNORED_SEGMENTS.some((seg) => filePath.includes(seg))) return false;
  const dotIdx = filePath.lastIndexOf('.');
  if (dotIdx < 0) return false;
  return SOURCE_EXTENSIONS.has(filePath.slice(dotIdx).toLowerCase());
}

/**
 * Fetch a read-only bounded snapshot of source files from a GitHub branch or commit.
 */
export async function fetchRepoSnapshotFiles(fullName, ref = 'main', token = '', maxFiles = 20) {
  const client = createGitHubClient(token);
  try {
    const treeRes = await client.get(`/repos/${fullName}/git/trees/${encodeURIComponent(ref)}`, {
      params: { recursive: '1' },
    });

    const treeEntries = (treeRes.data?.tree || [])
      .filter((entry) => entry.type === 'blob' && isInspectableSourceFile(entry.path, entry.size))
      .slice(0, maxFiles);

    const files = [];
    for (const entry of treeEntries) {
      const contentRes = await client.get(
        `/repos/${fullName}/contents/${entry.path.split('/').map(encodeURIComponent).join('/')}`,
        { params: { ref } }
      );
      if (contentRes.data?.encoding === 'base64' && contentRes.data?.content) {
        const decoded = Buffer.from(contentRes.data.content, 'base64').toString('utf8');
        files.push({
          path: entry.path,
          content: decoded,
          size: decoded.length,
        });
      }
    }

    return files;
  } catch (error) {
    handleGitHubError(error, fullName);
  }
}

export async function fetchAuthenticatedGitHubUser(token) {
  const client = createGitHubClient(token);
  try {
    const res = await client.get('/user');
    let email = res.data.email || '';

    if (!email) {
      try {
        const emailsRes = await client.get('/user/emails');
        const primary =
          (emailsRes.data || []).find((e) => e.primary && e.verified) ||
          (emailsRes.data || []).find((e) => e.verified);
        email = primary?.email || '';
      } catch {
        // Fallback when user:email scope is not granted
      }
    }

    return {
      githubUserId: String(res.data.id || ''),
      username: res.data.login,
      name: res.data.name || res.data.login,
      email: email ? email.toLowerCase() : '',
      avatarUrl: res.data.avatar_url || '',
      profileUrl: res.data.html_url || '',
    };
  } catch (error) {
    handleGitHubError(error, 'authenticated GitHub account');
  }
}

export async function fetchUserGitHubRepos(token) {
  const client = createGitHubClient(token);
  try {
    const res = await client.get('/user/repos', {
      params: {
        sort: 'updated',
        per_page: 50,
        affiliation: 'owner,collaborator,organization_member',
      },
    });
    return (res.data || []).map((repo) => ({
      id: repo.id,
      name: repo.name,
      fullName: repo.full_name,
      description: repo.description || '',
      defaultBranch: repo.default_branch || 'main',
      isPrivate: Boolean(repo.private),
      language: repo.language || 'Unknown',
      stars: repo.stargazers_count || 0,
      htmlUrl: repo.html_url,
      updatedAt: repo.updated_at,
    }));
  } catch (error) {
    handleGitHubError(error, 'GitHub user repositories');
  }
}

export async function fetchRepoPullRequests(fullName, token = '') {
  const client = createGitHubClient(token);
  try {
    const res = await client.get(`/repos/${fullName}/pulls`, {
      params: { state: 'open', per_page: 20 },
    });
    return (res.data || []).map((pr) => ({
      number: pr.number,
      title: pr.title,
      state: pr.state,
      author: pr.user?.login || 'Unknown',
      headBranch: pr.head?.ref || '',
      baseBranch: pr.base?.ref || '',
      htmlUrl: pr.html_url,
      createdAt: pr.created_at,
    }));
  } catch (error) {
    handleGitHubError(error, fullName);
  }
}
