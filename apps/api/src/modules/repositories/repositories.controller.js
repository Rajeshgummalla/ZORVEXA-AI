import { successResponse } from '../../utils/apiResponse.js';
import {
  connectRepository,
  deleteRepository,
  getRepositoryBranches,
  getRepositoryById,
  getRepositoryCommits,
  getRepositoryPulls,
  listRepositories,
} from './repositories.service.js';

function reqContext(req) {
  return {
    ipAddress: req.ip || '',
    userAgent: req.get('user-agent') || '',
  };
}

export async function connect(req, res, next) {
  try {
    const repository = await connectRepository(req.user, req.body, reqContext(req));
    return successResponse(res, {
      statusCode: 201,
      message: 'Repository connected',
      data: { repository },
    });
  } catch (error) {
    return next(error);
  }
}

export async function list(req, res, next) {
  try {
    const result = await listRepositories(req.user, req.query);
    return successResponse(res, {
      statusCode: 200,
      message: 'Repositories retrieved',
      data: result.items,
      meta: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getById(req, res, next) {
  try {
    const repo = await getRepositoryById(req.params.id, req.user, false);
    return successResponse(res, {
      statusCode: 200,
      message: 'Repository retrieved',
      data: { repository: repo.toJSON() },
    });
  } catch (error) {
    return next(error);
  }
}

export async function branches(req, res, next) {
  try {
    const items = await getRepositoryBranches(req.params.id, req.user);
    return successResponse(res, {
      statusCode: 200,
      message: 'Branches retrieved',
      data: items,
    });
  } catch (error) {
    return next(error);
  }
}

export async function commits(req, res, next) {
  try {
    const items = await getRepositoryCommits(req.params.id, req.query.branch, req.user);
    return successResponse(res, {
      statusCode: 200,
      message: 'Commits retrieved',
      data: items,
    });
  } catch (error) {
    return next(error);
  }
}

export async function pulls(req, res, next) {
  try {
    const items = await getRepositoryPulls(req.params.id, req.user);
    return successResponse(res, {
      statusCode: 200,
      message: 'Pull requests retrieved',
      data: items,
    });
  } catch (error) {
    return next(error);
  }
}

export async function remove(req, res, next) {
  try {
    const result = await deleteRepository(req.params.id, req.user, reqContext(req));
    return successResponse(res, {
      statusCode: 200,
      message: 'Repository disconnected',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
