import { Router } from 'express';
import { AGENT_ROLES, PERMISSIONS, USER_ROLES } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { getUserOrganizationIds } from '../organizations/organizations.service.js';
import { AgentRun } from '../reviews/agentRun.model.js';
import { successResponse } from '../../utils/apiResponse.js';

const AGENT_CATALOG = [
  {
    key: AGENT_ROLES.SUPERVISOR,
    name: 'Supervisor / Manager Agent',
    description: 'Plans LangGraph workflow routing and coordinates parallel specialist execution.',
  },
  {
    key: AGENT_ROLES.BUG_DETECTION,
    name: 'Bug Detection Agent',
    description: 'Detects logical flaws, unhandled exceptions, mutable defaults, and runtime risks.',
  },
  {
    key: AGENT_ROLES.SECURITY,
    name: 'Security Analysis Agent',
    description: 'Identifies injection sinks, exposed credentials, TLS bypasses, and auth flaws.',
  },
  {
    key: AGENT_ROLES.PERFORMANCE,
    name: 'Performance Analysis Agent',
    description: 'Finds N+1 query patterns, nested loops, and blocking I/O operations.',
  },
  {
    key: AGENT_ROLES.CODE_QUALITY,
    name: 'Code Quality Agent',
    description: 'Reviews modularity, function complexity, maintainability, and debug artifacts.',
  },
  {
    key: AGENT_ROLES.REVIEWER,
    name: 'Reviewer / Aggregator Agent',
    description: 'Verifies repository evidence, deduplicates findings, and compiles final reports.',
  },
];

const router = Router();

router.use(authenticate, requirePermission(PERMISSIONS.AGENTS_READ));

router.get('/', async (req, res, next) => {
  try {
    const match = {};
    if (req.user.role !== USER_ROLES.ADMIN) {
      const orgIds = await getUserOrganizationIds(req.user.id);
      match.organizationId = { $in: orgIds };
    }

    const [stats, recentRuns] = await Promise.all([
      AgentRun.aggregate([
        { $match: match },
        {
          $group: {
            _id: '$agentName',
            totalRuns: { $sum: 1 },
            completedRuns: {
              $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
            },
            failedRuns: {
              $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] },
            },
            avgDurationMs: { $avg: '$durationMs' },
            totalTokens: { $sum: '$tokenUsage.totalTokens' },
            totalFindings: { $sum: '$findingsCount' },
          },
        },
      ]),
      AgentRun.find(match).sort({ createdAt: -1 }).limit(30),
    ]);

    const statsByAgent = Object.fromEntries(stats.map((s) => [s._id, s]));

    const agents = AGENT_CATALOG.map((agent) => {
      const agg = statsByAgent[agent.key] || {};
      return {
        ...agent,
        totalRuns: agg.totalRuns || 0,
        completedRuns: agg.completedRuns || 0,
        failedRuns: agg.failedRuns || 0,
        avgDurationMs: Math.round(agg.avgDurationMs || 0),
        totalTokens: agg.totalTokens || 0,
        totalFindings: agg.totalFindings || 0,
      };
    });

    return successResponse(res, {
      statusCode: 200,
      message: 'AI agents telemetry retrieved',
      data: {
        agents,
        recentRuns: recentRuns.map((r) => r.toJSON()),
      },
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
