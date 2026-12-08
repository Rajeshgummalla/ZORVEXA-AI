import { Router } from 'express';
import { PERMISSIONS } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  addMember,
  createOrg,
  getOrg,
  listOrganizations,
} from './organizations.controller.js';
import {
  addMemberBodySchema,
  createOrgBodySchema,
  orgIdParamSchema,
} from './organizations.validator.js';

const router = Router();

router.use(authenticate);

router.get('/', requirePermission(PERMISSIONS.PROJECTS_READ), listOrganizations);
router.post(
  '/',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ body: createOrgBodySchema }),
  createOrg
);
router.get(
  '/:id',
  requirePermission(PERMISSIONS.PROJECTS_READ),
  validateRequest({ params: orgIdParamSchema }),
  getOrg
);
router.post(
  '/:id/members',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ params: orgIdParamSchema, body: addMemberBodySchema }),
  addMember
);

export default router;
