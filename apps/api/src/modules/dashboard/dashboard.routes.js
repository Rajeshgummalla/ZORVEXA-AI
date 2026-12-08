import { Router } from 'express';
import { PERMISSIONS, REVIEW_STATUS, SEVERITY_LEVELS, USER_ROLES } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import {
  ensureDefaultOrganization,
  getUserOrganizationIds,
} from '../organizations/organizations.service.js';
import { Project } from '../projects/project.model.js';
import { Repository } from '../repositories/repository.model.js';
import { Review } from '../reviews/review.model.js';
import { Finding } from '../reviews/finding.model.js';
import { AgentRun } from '../reviews/agentRun.model.js';
import { AuditLog } from '../audit/auditLog.model.js';
import { successResponse } from '../../utils/apiResponse.js';

const router = Router();

router.use(authenticate, requirePermission(PERMISSIONS.OVERVIEW_VIEW));

router.get('/stats', async (req, res, next) => {
  try {
    await ensureDefaultOrganization(req.user);

    const orgFilter = {};
    if (req.user.role !== USER_ROLES.ADMIN) {
      const orgIds = await getUserOrganizationIds(req.user.id);
      orgFilter.organizationId = { $in: orgIds };
    }

    const [
      totalProjects,
      connectedRepositories,
      totalReviews,
      completedReviews,
      failedReviews,
      activeReviews,
      criticalFindings,
      totalFindings,
      severityAgg,
      recentReviews,
      recentActivities,
      agentStats,
    ] = await Promise.all([
      Project.countDocuments(orgFilter),
      Repository.countDocuments(orgFilter),
      Review.countDocuments(orgFilter),
      Review.countDocuments({ ...orgFilter, status: REVIEW_STATUS.COMPLETED }),
      Review.countDocuments({ ...orgFilter, status: REVIEW_STATUS.FAILED }),
      Review.countDocuments({
        ...orgFilter,
        status: { $in: [REVIEW_STATUS.QUEUED, REVIEW_STATUS.RUNNING] },
      }),
      Finding.countDocuments({
        ...orgFilter,
        severity: SEVERITY_LEVELS.CRITICAL,
        status: 'open',
      }),
      Finding.countDocuments(orgFilter),
      Finding.aggregate([
        { $match: orgFilter },
        { $group: { _id: '$severity', count: { $sum: 1 } } },
      ]),
      Review.find(orgFilter)
        .populate('repositoryId', 'fullName')
        .populate('projectId', 'name')
        .sort({ createdAt: -1 })
        .limit(6),
      AuditLog.find(req.user.role === USER_ROLES.ADMIN ? {} : { actorId: req.user.id })
        .sort({ createdAt: -1 })
        .limit(8),
      AgentRun.aggregate([
        { $match: orgFilter },
        {
          $group: {
            _id: '$agentName',
            runs: { $sum: 1 },
            avgDurationMs: { $avg: '$durationMs' },
            findings: { $sum: '$findingsCount' },
          },
        },
      ]),
    ]);

    const severityDistribution = Object.values(SEVERITY_LEVELS).map((level) => ({
      severity: level,
      count: severityAgg.find((s) => s._id === level)?.count || 0,
    }));

    return successResponse(res, {
      statusCode: 200,
      message: 'Dashboard metrics retrieved',
      data: {
        totals: {
          projects: totalProjects,
          repositories: connectedRepositories,
          reviews: totalReviews,
          completedReviews,
          failedReviews,
          activeReviews,
          criticalVulnerabilities: criticalFindings,
          totalFindings,
        },
        severityDistribution,
        recentReviews: recentReviews.map((r) => r.toJSON()),
        recentActivities: recentActivities.map((a) => ({
          id: String(a._id),
          action: a.action,
          resourceType: a.resourceType,
          status: a.status,
          createdAt: a.createdAt,
        })),
        agentStats: agentStats.map((a) => ({
          agentName: a._id,
          runs: a.runs,
          avgDurationMs: Math.round(a.avgDurationMs || 0),
          findings: a.findings,
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
