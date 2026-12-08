import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { hasPermission, PERMISSIONS, USER_ROLES } from '@devcrew/shared-types';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { verifyAccessToken } from '../utils/authTokens.js';
import { User } from '../modules/users/user.model.js';
import { Review } from '../modules/reviews/review.model.js';
import { Membership } from '../modules/organizations/membership.model.js';

let io = null;

export function createSocketAuthMiddleware({ userModel = User } = {}) {
  return async (socket, next) => {
    const token = socket.handshake?.auth?.token;
    if (!token || typeof token !== 'string') {
      return next(new Error('Authentication required'));
    }
    try {
      const payload = verifyAccessToken(token.trim());
      if (userModel && typeof userModel.findById === 'function' && mongoose.connection.readyState === 1) {
        const user = await userModel.findById(payload.sub);
        if (!user || !user.isActive) {
          return next(new Error('Invalid or inactive user session'));
        }
        socket.user = {
          id: String(user._id),
          role: user.role,
          email: user.email,
          name: user.name,
        };
      } else if (userModel && typeof userModel.findById === 'function' && mongoose.connection.readyState === 0 && userModel !== User) {
        // Allow injected mock userModel during unit tests even without Mongoose connection
        const user = await userModel.findById(payload.sub);
        if (!user || !user.isActive) {
          return next(new Error('Invalid or inactive user session'));
        }
        socket.user = {
          id: String(user._id),
          role: user.role,
          email: user.email,
          name: user.name,
        };
      } else {
        socket.user = { id: String(payload.sub), role: payload.role };
      }
      return next();
    } catch {
      return next(new Error('Invalid authentication token'));
    }
  };
}

export function createReviewSubscribeHandler({
  userModel = User,
  reviewModel = Review,
  membershipModel = Membership,
} = {}) {
  return async (socket, rawReviewId, ack) => {
    const reject = (code, message) => {
      const errPayload = {
        reviewId: typeof rawReviewId === 'string' ? rawReviewId.trim() : '',
        code,
        message,
      };
      logger.warn(
        {
          socketId: socket.id,
          userId: socket.user?.id || null,
          ...errPayload,
        },
        'Unauthorized or invalid Socket.IO review subscription rejected'
      );
      socket.emit?.('review:subscription_error', errPayload);
      if (typeof ack === 'function') {
        ack({ ok: false, ...errPayload });
      }
      return { ok: false, ...errPayload };
    };

    try {
      if (!socket.user?.id) {
        return reject('UNAUTHORIZED', 'Authentication required');
      }

      const reviewId = typeof rawReviewId === 'string' ? rawReviewId.trim() : '';
      if (!reviewId || !mongoose.Types.ObjectId.isValid(reviewId)) {
        return reject('INVALID_REVIEW_ID', 'Invalid review identifier');
      }

      const user = await userModel.findById(socket.user.id);
      if (!user || user.isActive === false) {
        return reject('UNAUTHORIZED', 'User account is inactive or no longer exists');
      }

      if (!hasPermission(user.role, PERMISSIONS.REVIEWS_READ)) {
        return reject('FORBIDDEN', 'Your role lacks permission to view reviews');
      }

      const review = await reviewModel.findById(reviewId);
      if (!review) {
        return reject('REVIEW_NOT_FOUND', 'Review not found');
      }

      if (user.role !== USER_ROLES.ADMIN) {
        const membership = await membershipModel.findOne({
          organizationId: review.organizationId,
          userId: user._id || user.id,
        });
        if (!membership) {
          return reject('FORBIDDEN', 'Access to this organization review is denied');
        }
        const effectiveRole = membership.role || user.role;
        if (!hasPermission(effectiveRole, PERMISSIONS.REVIEWS_READ)) {
          return reject('FORBIDDEN', 'Your organization role cannot subscribe to reviews');
        }
      }

      await socket.join(`review:${reviewId}`);
      const okPayload = { ok: true, reviewId };
      socket.emit?.('review:subscribed', { reviewId });
      if (typeof ack === 'function') {
        ack(okPayload);
      }
      return okPayload;
    } catch (error) {
      logger.error({ socketId: socket.id, err: error.message }, 'Socket review:subscribe failed');
      return reject('SUBSCRIPTION_CHECK_FAILED', 'Unable to verify review subscription access');
    }
  };
}

export function createReviewUnsubscribeHandler() {
  return async (socket, rawReviewId, ack) => {
    const reviewId = typeof rawReviewId === 'string' ? rawReviewId.trim() : '';
    if (reviewId && mongoose.Types.ObjectId.isValid(reviewId)) {
      await socket.leave(`review:${reviewId}`);
    }
    if (typeof ack === 'function') {
      ack({ ok: true, reviewId });
    }
  };
}

/**
 * Initialize Socket.IO with JWT authentication and authorized per-review room subscriptions.
 */
export function initSocketServer(httpServer, deps = {}) {
  io = new Server(httpServer, {
    cors: {
      origin: env.corsOrigins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  const handleSubscribe = createReviewSubscribeHandler(deps);
  const handleUnsubscribe = createReviewUnsubscribeHandler();

  io.use(createSocketAuthMiddleware(deps));

  io.on('connection', (socket) => {
    logger.debug({ socketId: socket.id, userId: socket.user?.id }, 'Socket client connected');

    socket.on('review:subscribe', (reviewId, ack) => {
      handleSubscribe(socket, reviewId, ack);
    });

    socket.on('review:unsubscribe', (reviewId, ack) => {
      handleUnsubscribe(socket, reviewId, ack);
    });

    socket.on('disconnect', (reason) => {
      logger.debug({ socketId: socket.id, reason }, 'Socket client disconnected');
    });
  });

  return io;
}

export function getSocketServer() {
  return io;
}

export function emitReviewUpdate(reviewId, eventName, payload) {
  if (!io || !reviewId) {
    return;
  }
  io.to(`review:${String(reviewId)}`).emit(eventName, payload);
}
