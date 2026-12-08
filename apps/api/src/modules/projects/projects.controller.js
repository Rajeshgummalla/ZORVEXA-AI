import { successResponse } from '../../utils/apiResponse.js';
import {
  createProject,
  deleteProject,
  getProjectById,
  listProjects,
  updateProject,
} from './projects.service.js';

function reqContext(req) {
  return {
    ipAddress: req.ip || '',
    userAgent: req.get('user-agent') || '',
  };
}

export async function create(req, res, next) {
  try {
    const project = await createProject(req.user, req.body, reqContext(req));
    return successResponse(res, {
      statusCode: 201,
      message: 'Project created',
      data: { project },
    });
  } catch (error) {
    return next(error);
  }
}

export async function list(req, res, next) {
  try {
    const result = await listProjects(req.user, req.query);
    return successResponse(res, {
      statusCode: 200,
      message: 'Projects retrieved',
      data: result.items,
      meta: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getById(req, res, next) {
  try {
    const project = await getProjectById(req.params.id, req.user);
    return successResponse(res, {
      statusCode: 200,
      message: 'Project retrieved',
      data: { project },
    });
  } catch (error) {
    return next(error);
  }
}

export async function update(req, res, next) {
  try {
    const project = await updateProject(req.params.id, req.user, req.body, reqContext(req));
    return successResponse(res, {
      statusCode: 200,
      message: 'Project updated',
      data: { project },
    });
  } catch (error) {
    return next(error);
  }
}

export async function remove(req, res, next) {
  try {
    const result = await deleteProject(req.params.id, req.user, reqContext(req));
    return successResponse(res, {
      statusCode: 200,
      message: 'Project deleted',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
