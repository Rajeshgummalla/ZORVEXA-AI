import { SERVICE_STATUS } from '@devcrew/shared-types';
import { env } from '../../config/env.js';
import { getDatabaseHealth } from '../../config/database.js';
import { getRedisHealth } from '../../config/redis.js';
import { checkAiEngineHealth } from '../../integrations/aiEngine.client.js';

export function getLivenessStatus() {
  return {
    service: 'devcrew-api',
    app: env.APP_NAME,
    version: env.APP_VERSION,
    environment: env.NODE_ENV,
    status: SERVICE_STATUS.HEALTHY,
    uptimeSeconds: Math.round(process.uptime()),
  };
}

/**
 * Aggregate dependency health across MongoDB, Redis, and the internal Python AI Engine.
 */
export async function getReadinessStatus() {
  const [mongodb, redis, aiEngine] = await Promise.all([
    getDatabaseHealth(),
    getRedisHealth(),
    checkAiEngineHealth(),
  ]);

  const dependencies = { mongodb, redis, aiEngine };
  const allHealthy = Object.values(dependencies).every(
    (dep) => dep.status === SERVICE_STATUS.HEALTHY
  );
  const anyHealthy = Object.values(dependencies).some(
    (dep) => dep.status === SERVICE_STATUS.HEALTHY
  );

  let overallStatus = SERVICE_STATUS.UNAVAILABLE;
  if (allHealthy) {
    overallStatus = SERVICE_STATUS.HEALTHY;
  } else if (anyHealthy) {
    overallStatus = SERVICE_STATUS.DEGRADED;
  }

  return {
    service: 'devcrew-api',
    version: env.APP_VERSION,
    environment: env.NODE_ENV,
    status: overallStatus,
    ready: allHealthy,
    uptimeSeconds: Math.round(process.uptime()),
    dependencies,
  };
}
