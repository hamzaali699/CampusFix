import { Router } from 'express';
import mongoose from 'mongoose';
import { Notification } from '../models/Notification.js';
import { requireRole } from '../middleware/session.js';
import { HttpError } from '../utils/httpError.js';
import { recoverStudentNotifications } from '../services/complaintNotifications.js';

export function notificationRoutes(authenticated, hosted) {
  const router = Router();
  router.use(authenticated, requireRole('student'));

  router.get('/', async (request, response) => {
    const page = positiveInteger(request.query.page, 1, 10000);
    const limit = positiveInteger(request.query.limit, 20, 50);
    const filter = { recipient: request.user.id };
    if (hosted) await recoverStudentNotifications(request.user.id);
    const [items, total] = await Promise.all([
      Notification.find(filter).select('complaint title message type isRead createdAt')
        .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Notification.countDocuments(filter),
    ]);
    response.json({ success: true, data: { items, total, page, limit } });
  });

  router.get('/unread-count', async (request, response) => {
    if (hosted) await recoverStudentNotifications(request.user.id);
    const count = await Notification.countDocuments({ recipient: request.user.id, isRead: false });
    response.json({ success: true, data: { count } });
  });

  router.patch('/read-all', async (request, response) => {
    await Notification.updateMany({ recipient: request.user.id, isRead: false }, { $set: { isRead: true } });
    response.json({ success: true });
  });

  router.patch('/:id/read', async (request, response) => {
    if (!mongoose.isObjectIdOrHexString(request.params.id)) throw new HttpError(404, 'Notification not found.');
    const filter = { _id: request.params.id, recipient: request.user.id };
    const result = await Notification.updateOne({ ...filter, isRead: false }, { $set: { isRead: true } });
    if (!result.matchedCount && !await Notification.exists(filter)) throw new HttpError(404, 'Notification not found.');
    response.json({ success: true });
  });
  return router;
}

function positiveInteger(value, fallback, max) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max) {
    throw new HttpError(400, 'Invalid notification page or limit.');
  }
  return Number(value);
}
