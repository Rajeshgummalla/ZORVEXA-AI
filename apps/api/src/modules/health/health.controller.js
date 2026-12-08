import { successResponse } from '../../utils/apiResponse.js';
import { getLivenessStatus, getReadinessStatus } from './health.service.js';

export function getHealth(req, res) {
  const data = getLivenessStatus();
  return successResponse(res, {
    statusCode: 200,
    message: 'API service is running',
    data,
  });
}

export async function getReadiness(req, res, next) {
  try {
    const data = await getReadinessStatus();
    const statusCode = data.ready ? 200 : 503;

    return res.status(statusCode).json({
      success: data.ready,
      message: data.ready ? 'All services are ready' : 'One or more dependencies are unavailable',
      data,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return next(error);
  }
}

export async function getServicesOverview(req, res, next) {
  try {
    const data = await getReadinessStatus();
    return successResponse(res, {
      statusCode: 200,
      message: 'Service health telemetry retrieved',
      data,
    });
  } catch (error) {
    return next(error);
  }
}
