import { successResponse } from '../../utils/apiResponse.js';
import {
  addOrganizationMember,
  createOrganization,
  getOrganizationDetails,
  listUserOrganizations,
} from './organizations.service.js';

export async function listOrganizations(req, res, next) {
  try {
    const items = await listUserOrganizations(req.user);
    return successResponse(res, {
      statusCode: 200,
      message: 'Organizations retrieved',
      data: items,
    });
  } catch (error) {
    return next(error);
  }
}

export async function createOrg(req, res, next) {
  try {
    const organization = await createOrganization(req.user, req.body, {
      ipAddress: req.ip || '',
      userAgent: req.get('user-agent') || '',
    });
    return successResponse(res, {
      statusCode: 201,
      message: 'Organization created',
      data: { organization },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getOrg(req, res, next) {
  try {
    const details = await getOrganizationDetails(req.params.id, req.user);
    return successResponse(res, {
      statusCode: 200,
      message: 'Organization retrieved',
      data: details,
    });
  } catch (error) {
    return next(error);
  }
}

export async function addMember(req, res, next) {
  try {
    const member = await addOrganizationMember(req.params.id, req.user, req.body);
    return successResponse(res, {
      statusCode: 200,
      message: 'Organization member updated',
      data: { member },
    });
  } catch (error) {
    return next(error);
  }
}
