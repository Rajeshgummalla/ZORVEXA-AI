import { Router } from 'express';
import { PERMISSIONS } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  branches,
  commits,
  connect,
  getById,
  list,
  pulls,
  remove,
} from './repositories.controller.js';
import {
  commitsQuerySchema,
  connectRepoBodySchema,
  listReposQuerySchema,
  repoIdParamSchema,
} from './repositories.validator.js';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  requirePermission(PERMISSIONS.REPOSITORIES_READ),
  validateRequest({ query: listReposQuerySchema }),
  list
);
router.post(
  '/connect',
  requirePermission(PERMISSIONS.REPOSITORIES_WRITE),
  validateRequest({ body: connectRepoBodySchema }),
  connect
);
router.get(
  '/:id',
  requirePermission(PERMISSIONS.REPOSITORIES_READ),
  validateRequest({ params: repoIdParamSchema }),
  getById
);
router.get(
  '/:id/branches',
  requirePermission(PERMISSIONS.REPOSITORIES_READ),
  validateRequest({ params: repoIdParamSchema }),
  branches
);
router.get(
  '/:id/commits',
  requirePermission(PERMISSIONS.REPOSITORIES_READ),
  validateRequest({ params: repoIdParamSchema, query: commitsQuerySchema }),
  commits
);
router.get(
  '/:id/pulls',
  requirePermission(PERMISSIONS.REPOSITORIES_READ),
  validateRequest({ params: repoIdParamSchema }),
  pulls
);
router.delete(
  '/:id',
  requirePermission(PERMISSIONS.REPOSITORIES_WRITE),
  validateRequest({ params: repoIdParamSchema }),
  remove
);

export default router;
