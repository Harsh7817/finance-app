const express = require('express');
const prisma = require('../config/prisma');
const { authenticate } = require('../middlewares/authMiddleware');
const { successResponse, errorResponse } = require('../utils/response');

const router = express.Router();
router.use(authenticate);

/**
 * GET /api/v1/notifications
 * List user notifications with unread count
 */
router.get('/', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { accountId } = req.query;
    const limit = parseInt(req.query.limit, 10) || 50;
    const offset = parseInt(req.query.offset, 10) || 0;

    const where = { userId };
    if (accountId) {
      where.OR = [
        { accountId },
        { payload: { path: ['accountId'], equals: accountId } },
      ];
    }

    const [notifications, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { ...where, isRead: false } }),
    ]);

    return successResponse(res, {
      status: 200,
      message: 'Notifications retrieved',
      data: {
        notifications,
        total,
        unreadCount,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/v1/notifications/:id/read
 * Mark a single notification as read
 */
router.patch('/:id/read', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const notif = await prisma.notification.findFirst({
      where: { id, userId },
    });

    if (!notif) {
      return errorResponse(res, { status: 404, message: 'Notification not found' });
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: { isRead: true, readAt: new Date() },
    });

    return successResponse(res, {
      status: 200,
      message: 'Notification marked as read',
      data: updated,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/notifications/read-all
 * Mark all user notifications as read
 */
router.post('/read-all', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { accountId } = req.body || req.query || {};

    const where = { userId, isRead: false };
    if (accountId) {
      where.OR = [
        { accountId },
        { payload: { path: ['accountId'], equals: accountId } },
      ];
    }

    await prisma.notification.updateMany({
      where,
      data: { isRead: true, readAt: new Date() },
    });

    return successResponse(res, {
      status: 200,
      message: 'All notifications marked as read',
      data: null,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

