import { Router } from 'express';
import { PERMISSIONS } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import { create, getById, list, remove, update } from './projects.controller.js';
import {
  createProjectBodySchema,
  listProjectsQuerySchema,
  projectIdParamSchema,
  updateProjectBodySchema,
} from './projects.validator.js';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  requirePermission(PERMISSIONS.PROJECTS_READ),
  validateRequest({ query: listProjectsQuerySchema }),
  list
);
router.post(
  '/',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ body: createProjectBodySchema }),
  create
);
router.get(
  '/:id',
  requirePermission(PERMISSIONS.PROJECTS_READ),
  validateRequest({ params: projectIdParamSchema }),
  getById
);
router.patch(
  '/:id',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ params: projectIdParamSchema, body: updateProjectBodySchema }),
  update
);
router.delete(
  '/:id',
  requirePermission(PERMISSIONS.PROJECTS_WRITE),
  validateRequest({ params: projectIdParamSchema }),
  remove
);

export default router;
