import crypto from 'node:crypto';
import { AUDIT_ACTIONS, PLAN_TIERS, USER_ROLES } from '@devcrew/shared-types';
import { Organization } from './organization.model.js';
import { Membership } from './membership.model.js';
import { User } from '../users/user.model.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { assertFeatureAccess } from '../subscriptions/usage.service.js';
import { AppError } from '../../utils/appError.js';

function slugify(value) {
  const base = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'org'}-${suffix}`;
}

export async function ensureDefaultOrganization(user) {
  const existingMembership = await Membership.findOne({ userId: user.id });
  if (existingMembership) {
    const org = await Organization.findById(existingMembership.organizationId);
    if (org) {
      return org;
    }
  }

  const org = await Organization.create({
    name: `${user.name}'s Workspace`,
    slug: slugify(user.name),
    description: 'Default engineering organization',
    ownerId: user.id,
    isPersonal: true,
  });

  await Membership.create({
    organizationId: org._id,
    userId: user.id,
    role: user.role === USER_ROLES.VIEWER ? USER_ROLES.VIEWER : USER_ROLES.ADMIN,
  });

  return org;
}

export async function getUserOrganizationIds(userId) {
  const memberships = await Membership.find({ userId }).select('organizationId');
  return memberships.map((m) => m.organizationId);
}

export async function assertOrgMembership(organizationId, user) {
  if (user.role === USER_ROLES.ADMIN) {
    const org = await Organization.findById(organizationId);
    if (!org) {
      throw new AppError('Organization not found', 404, 'ORG_NOT_FOUND');
    }
    return { org, membershipRole: USER_ROLES.ADMIN };
  }

  const membership = await Membership.findOne({ organizationId, userId: user.id });
  if (!membership) {
    throw new AppError('Access to organization denied', 403, 'FORBIDDEN');
  }
  const org = await Organization.findById(organizationId);
  if (!org) {
    throw new AppError('Organization not found', 404, 'ORG_NOT_FOUND');
  }
  return { org, membershipRole: membership.role };
}

export async function listUserOrganizations(user) {
  await ensureDefaultOrganization(user);

  if (user.role === USER_ROLES.ADMIN) {
    const orgs = await Organization.find().sort({ createdAt: -1 }).limit(100);
    return orgs.map((o) => o.toJSON());
  }

  const orgIds = await getUserOrganizationIds(user.id);
  const orgs = await Organization.find({ _id: { $in: orgIds } }).sort({ createdAt: -1 });
  return orgs.map((o) => o.toJSON());
}

export async function createOrganization(user, input, reqContext = {}) {
  await assertFeatureAccess(user.id, 'teamSupport', {
    featureLabel: 'Team & organization workspaces',
    requiredPlan: PLAN_TIERS.ENTERPRISE,
  });

  const org = await Organization.create({
    name: input.name,
    slug: slugify(input.name),
    description: input.description || '',
    ownerId: user.id,
    isPersonal: false,
  });

  await Membership.create({
    organizationId: org._id,
    userId: user.id,
    role: USER_ROLES.ADMIN,
  });

  await recordAuditLog({
    actorId: user.id,
    action: AUDIT_ACTIONS.ORG_CREATED,
    resourceType: 'organization',
    resourceId: org._id,
    status: 'success',
    ...reqContext,
  });

  return org.toJSON();
}

export async function getOrganizationDetails(organizationId, user) {
  const { org } = await assertOrgMembership(organizationId, user);
  const members = await Membership.find({ organizationId: org._id })
    .populate('userId', 'name email role jobTitle isActive')
    .sort({ createdAt: 1 });

  return {
    organization: org.toJSON(),
    members: members.map((m) => ({
      id: String(m._id),
      role: m.role,
      user: m.userId ? m.userId.toJSON() : null,
      joinedAt: m.createdAt,
    })),
  };
}

export async function addOrganizationMember(organizationId, actor, { email, role }) {
  await assertFeatureAccess(actor.id, 'teamSupport', {
    featureLabel: 'Team member invitations and shared projects',
    requiredPlan: PLAN_TIERS.ENTERPRISE,
  });

  const { org, membershipRole } = await assertOrgMembership(organizationId, actor);
  if (membershipRole !== USER_ROLES.ADMIN && actor.role !== USER_ROLES.ADMIN) {
    throw new AppError('Only organization admins can invite members', 403, 'FORBIDDEN');
  }

  const targetUser = await User.findOne({ email: email.toLowerCase() });
  if (!targetUser) {
    throw new AppError('No user found with that email', 404, 'USER_NOT_FOUND');
  }

  const membership = await Membership.findOneAndUpdate(
    { organizationId: org._id, userId: targetUser._id },
    { $set: { role, invitedBy: actor.id } },
    { upsert: true, new: true }
  );

  return {
    id: String(membership._id),
    role: membership.role,
    user: targetUser.toJSON(),
  };
}
