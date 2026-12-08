import { Router } from 'express';
import { authenticate, authRateLimiter } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  forgotPassword,
  getMe,
  getMyPermissions,
  login,
  logout,
  refresh,
  register,
  resetPassword,
  updateMe,
} from './auth.controller.js';
import {
  forgotPasswordBodySchema,
  loginBodySchema,
  refreshBodySchema,
  registerBodySchema,
  resetPasswordBodySchema,
  updateProfileBodySchema,
} from './auth.validator.js';

const router = Router();

router.post(
  '/register',
  authRateLimiter,
  validateRequest({ body: registerBodySchema }),
  register
);
router.post(
  '/login',
  authRateLimiter,
  validateRequest({ body: loginBodySchema }),
  login
);
router.post('/refresh', validateRequest({ body: refreshBodySchema }), refresh);
router.post('/logout', logout);
router.post(
  '/forgot-password',
  authRateLimiter,
  validateRequest({ body: forgotPasswordBodySchema }),
  forgotPassword
);
router.post(
  '/reset-password',
  authRateLimiter,
  validateRequest({ body: resetPasswordBodySchema }),
  resetPassword
);

router.get('/me', authenticate, getMe);
router.get('/permissions', authenticate, getMyPermissions);
router.patch(
  '/me',
  authenticate,
  validateRequest({ body: updateProfileBodySchema }),
  updateMe
);

export default router;
