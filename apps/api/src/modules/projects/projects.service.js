import crypto from 'node:crypto';
import { AUDIT_ACTIONS, USER_ROLES } from '@devcrew/shared-types';
import { Project } from './project.model.js';
import {
  assertOrgMembership,
  ensureDefaultOrganization,
  getUserOrganizationIds,
} from '../organizations/organizations.service.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { assertProjectQuotaAvailable } from '../subscriptions/usage.service.js';
import { AppError } from '../../utils/appError.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function slugify(value) {
  const base = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(2).toString('hex');
  return `${base || 'project'}-${suffix}`;
}

export async function createProject(user, input, reqContext = {}) {
  let organizationId = input.organizationId;
  if (!organizationId) {
    const defaultOrg = await ensureDefaultOrganization(user);
    organizationId = defaultOrg._id;
  } else {
    const { membershipRole } = await assertOrgMembership(organizationId, user);
    if (membershipRole === USER_ROLES.VIEWER && user.role !== USER_ROLES.ADMIN) {
      throw new AppError('Viewers cannot create projects in this organization', 403, 'FORBIDDEN');
    }
  }

  await assertProjectQuotaAvailable(user.id, organizationId);

  const project = await Project.create({
    organizationId,
    name: input.name,
    slug: slugify(input.name),
    description: input.description || '',
    defaultBranch: input.defaultBranch || 'main',
    createdBy: user.id,
  });

  await recordAuditLog({
    actorId: user.id,
    action: AUDIT_ACTIONS.PROJECT_CREATED,
    resourceType: 'project',
    resourceId: project._id,
    status: 'success',
    ...reqContext,
    metadata: { name: project.name, organizationId: String(organizationId) },
  });

  return project.toJSON();
}

export async function listProjects(user, query) {
  const { page = 1, limit = 20, organizationId, status, search } = query;
  const filter = {};

  if (organizationId) {
    await assertOrgMembership(organizationId, user);
    filter.organizationId = organizationId;
  } else if (user.role !== USER_ROLES.ADMIN) {
    const orgIds = await getUserOrganizationIds(user.id);
    filter.organizationId = { $in: orgIds };
  }

  if (status) {
    filter.status = status;
  }
  if (search) {
    const safeRegex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: safeRegex }, { description: safeRegex }];
  }

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Project.find(filter)
      .populate('organizationId', 'name slug')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Project.countDocuments(filter),
  ]);

  return {
    items: items.map((p) => p.toJSON()),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getProjectById(projectId, user) {
  const project = await Project.findById(projectId).populate('organizationId', 'name slug');
  if (!project) {
    throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
  }
  await assertOrgMembership(project.organizationId?._id || project.organizationId, user);
  return project.toJSON();
}

export async function updateProject(projectId, user, updates, reqContext = {}) {
  const project = await Project.findById(projectId);
  if (!project) {
    throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
  }

  const { membershipRole } = await assertOrgMembership(project.organizationId, user);
  if (membershipRole === USER_ROLES.VIEWER && user.role !== USER_ROLES.ADMIN) {
    throw new AppError('Viewers cannot update projects', 403, 'FORBIDDEN');
  }

  Object.assign(project, updates);
  await project.save();

  await recordAuditLog({
    actorId: user.id,
    action: AUDIT_ACTIONS.PROJECT_UPDATED,
    resourceType: 'project',
    resourceId: project._id,
    status: 'success',
    ...reqContext,
    metadata: updates,
  });

  return project.toJSON();
}

export async function deleteProject(projectId, user, reqContext = {}) {
  const project = await Project.findById(projectId);
  if (!project) {
    throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
  }

  const { membershipRole } = await assertOrgMembership(project.organizationId, user);
  if (membershipRole === USER_ROLES.VIEWER && user.role !== USER_ROLES.ADMIN) {
    throw new AppError('Viewers cannot delete projects', 403, 'FORBIDDEN');
  }

  await project.deleteOne();

  await recordAuditLog({
    actorId: user.id,
    action: AUDIT_ACTIONS.PROJECT_DELETED,
    resourceType: 'project',
    resourceId: projectId,
    status: 'success',
    ...reqContext,
  });

  return { deleted: true, id: projectId };
}
