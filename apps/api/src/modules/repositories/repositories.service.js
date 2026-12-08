import { AUDIT_ACTIONS, USER_ROLES } from '@devcrew/shared-types';
import { Repository } from './repository.model.js';
import { Project } from '../projects/project.model.js';
import { User } from '../users/user.model.js';
import {
  assertOrgMembership,
  ensureDefaultOrganization,
  getUserOrganizationIds,
} from '../organizations/organizations.service.js';
import {
  fetchRepoBranches,
  fetchRepoCommits,
  fetchRepoMetadata,
  fetchRepoPullRequests,
  parseGitHubRepoInput,
} from '../../integrations/github.client.js';
import { decryptSecret, encryptSecret } from '../../utils/crypto.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { AppError } from '../../utils/appError.js';

async function getUserGitHubToken(userId) {
  const userDoc = await User.findById(userId).select('+githubConnection.encryptedAccessToken');
  const encrypted = userDoc?.githubConnection?.encryptedAccessToken;
  return encrypted ? decryptSecret(encrypted) : '';
}

async function resolveTargetProject(user, projectId) {
  if (projectId) {
    const project = await Project.findById(projectId);
    if (!project) {
      throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
    }
    const { membershipRole } = await assertOrgMembership(project.organizationId, user);
    if (membershipRole === USER_ROLES.VIEWER && user.role !== USER_ROLES.ADMIN) {
      throw new AppError('Viewers cannot connect repositories', 403, 'FORBIDDEN');
    }
    return project;
  }

  const org = await ensureDefaultOrganization(user);
  let project = await Project.findOne({ organizationId: org._id }).sort({ createdAt: 1 });
  if (!project) {
    project = await Project.create({
      organizationId: org._id,
      name: 'Default Project',
      slug: `default-${String(org._id).slice(-6)}`,
      description: 'Auto-created default project for connected repositories',
      defaultBranch: 'main',
      createdBy: user.id,
    });
  }
  return project;
}

export async function connectRepository(user, input, reqContext = {}) {
  const project = await resolveTargetProject(user, input.projectId);

  const parsed = parseGitHubRepoInput(input.repoInput);
  const existing = await Repository.findOne({
    projectId: project._id,
    fullName: parsed.fullName,
  });
  if (existing) {
    throw new AppError('Repository is already connected to this project', 409, 'REPO_EXISTS');
  }

  let effectiveToken = input.accessToken || '';
  if (!effectiveToken) {
    effectiveToken = await getUserGitHubToken(user.id);
  }

  let metadata = {
    language: 'Unknown',
    stars: 0,
    description: '',
  };
  let defaultBranch = input.defaultBranch || project.defaultBranch || 'main';
  let isPrivate = false;
  let lastSyncedAt = null;

  if (input.verifyWithGitHub) {
    const ghMeta = await fetchRepoMetadata(parsed.fullName, effectiveToken);
    metadata = {
      language: ghMeta.language,
      stars: ghMeta.stars,
      description: ghMeta.description,
    };
    defaultBranch = input.defaultBranch || ghMeta.defaultBranch;
    isPrivate = ghMeta.isPrivate;
    lastSyncedAt = new Date();
  }

  const repository = await Repository.create({
    projectId: project._id,
    organizationId: project.organizationId,
    name: parsed.name,
    fullName: parsed.fullName,
    provider: 'github',
    repoUrl: parsed.repoUrl,
    defaultBranch,
    isPrivate,
    encryptedToken: input.accessToken ? encryptSecret(input.accessToken) : '',
    metadata,
    lastSyncedAt,
    createdBy: user.id,
  });

  await recordAuditLog({
    actorId: user.id,
    action: AUDIT_ACTIONS.REPO_CONNECTED,
    resourceType: 'repository',
    resourceId: repository._id,
    status: 'success',
    ...reqContext,
    metadata: { fullName: repository.fullName, projectId: String(project._id) },
  });

  return repository.toJSON();
}

export async function listRepositories(user, query) {
  const { page = 1, limit = 20, projectId } = query;
  const filter = {};

  if (projectId) {
    const project = await Project.findById(projectId);
    if (!project) {
      throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
    }
    await assertOrgMembership(project.organizationId, user);
    filter.projectId = project._id;
  } else if (user.role !== USER_ROLES.ADMIN) {
    const orgIds = await getUserOrganizationIds(user.id);
    filter.organizationId = { $in: orgIds };
  }

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Repository.find(filter)
      .populate('projectId', 'name slug')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Repository.countDocuments(filter),
  ]);

  return {
    items: items.map((r) => r.toJSON()),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getRepositoryById(repoId, user, includeToken = false) {
  const query = Repository.findById(repoId).populate('projectId', 'name slug');
  if (includeToken) {
    query.select('+encryptedToken');
  }
  const repo = await query;
  if (!repo) {
    throw new AppError('Repository not found', 404, 'REPO_NOT_FOUND');
  }
  await assertOrgMembership(repo.organizationId, user);
  return repo;
}

export async function getRepositoryBranches(repoId, user) {
  const repo = await getRepositoryById(repoId, user, true);
  const token = repo.encryptedToken
    ? decryptSecret(repo.encryptedToken)
    : await getUserGitHubToken(user.id);
  return fetchRepoBranches(repo.fullName, token);
}

export async function getRepositoryCommits(repoId, branch, user) {
  const repo = await getRepositoryById(repoId, user, true);
  const token = repo.encryptedToken
    ? decryptSecret(repo.encryptedToken)
    : await getUserGitHubToken(user.id);
  return fetchRepoCommits(repo.fullName, branch || repo.defaultBranch, token);
}

export async function getRepositoryPulls(repoId, user) {
  const repo = await getRepositoryById(repoId, user, true);
  const token = repo.encryptedToken
    ? decryptSecret(repo.encryptedToken)
    : await getUserGitHubToken(user.id);
  return fetchRepoPullRequests(repo.fullName, token);
}

export async function deleteRepository(repoId, user, reqContext = {}) {
  const repo = await getRepositoryById(repoId, user, false);
  const { membershipRole } = await assertOrgMembership(repo.organizationId, user);
  if (membershipRole === USER_ROLES.VIEWER && user.role !== USER_ROLES.ADMIN) {
    throw new AppError('Viewers cannot disconnect repositories', 403, 'FORBIDDEN');
  }

  await repo.deleteOne();

  await recordAuditLog({
    actorId: user.id,
    action: AUDIT_ACTIONS.REPO_DELETED,
    resourceType: 'repository',
    resourceId: repoId,
    status: 'success',
    ...reqContext,
    metadata: { fullName: repo.fullName },
  });

  return { deleted: true, id: repoId };
}
