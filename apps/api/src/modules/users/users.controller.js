import { successResponse } from '../../utils/apiResponse.js';
import { usersService } from './users.service.js';

export async function listUsers(req, res, next) {
  try {
    const result = await usersService.listUsers(req.query);
    return successResponse(res, {
      statusCode: 200,
      message: 'Users retrieved',
      data: result.items,
      meta: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getUserById(req, res, next) {
  try {
    const user = await usersService.getUserById(req.params.id);
    return successResponse(res, {
      statusCode: 200,
      message: 'User retrieved',
      data: { user },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateUserAccess(req, res, next) {
  try {
    const user = await usersService.updateUserAccess(
      req.params.id,
      req.body,
      req.user,
      {
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
      }
    );

    return successResponse(res, {
      statusCode: 200,
      message: 'User access updated',
      data: { user },
    });
  } catch (error) {
    return next(error);
  }
}
