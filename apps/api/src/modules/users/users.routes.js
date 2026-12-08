import { Router } from 'express';
import { PERMISSIONS } from '@devcrew/shared-types';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import { getUserById, listUsers, updateUserAccess } from './users.controller.js';
import {
  listUsersQuerySchema,
  updateUserAccessBodySchema,
  userIdParamSchema,
} from './users.validator.js';

const router = Router();

router.use(authenticate, requirePermission(PERMISSIONS.USERS_MANAGE));

router.get('/', validateRequest({ query: listUsersQuerySchema }), listUsers);
router.get('/:id', validateRequest({ params: userIdParamSchema }), getUserById);
router.patch(
  '/:id/role',
  validateRequest({ params: userIdParamSchema, body: updateUserAccessBodySchema }),
  updateUserAccess
);

export default router;
