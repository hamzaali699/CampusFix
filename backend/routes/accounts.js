import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { currentUser, login, logout, register } from '../controllers/auth.js';
import { createStaff, listAccounts, updateAccount } from '../controllers/adminAccounts.js';
import { requireRole, requireSession } from '../middleware/session.js';
import { roles } from '../models/User.js';
import { updateStudentProfile } from '../controllers/student.js';
import { notificationRoutes } from './notifications.js';
import { registerCatalogRoutes } from './catalogs.js';
import { complaintRoutes } from './complaints.js';
import { complaintDashboard } from '../controllers/complaints.js';
import { listFeedback } from '../controllers/feedback.js';
import { hostedAuthLimit, takeRecoveryDeliverySlot } from '../services/hostedRateLimit.js';
import { forgotPassword, resetPassword } from '../controllers/passwordRecovery.js';

function authLimit(limit) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, message: 'Too many attempts. Please try again later.' },
  });
}

export function accountRoutes(config, images, repairs, maxFileSizeMb, hosted, recovery) {
  const router = Router();
  const authenticated = requireSession(config);

  const limit = (policy, count) => hosted
    ? hostedAuthLimit(config.secret, hosted.onVercel, policy, count) : authLimit(count);
  router.post('/auth/register', limit('register', 10), register);
  const loginLimit = limit('login', 30);
  router.post('/auth/login', loginLimit, login(config));
  router.post('/auth/qr-login', loginLimit, login(config, { studentOnly: true }));
  if (recovery) {
    const recoveryLimit = (policy, count) => hosted
      ? hostedAuthLimit(config.secret, hosted.onVercel, policy, count, { countAccount: false }) : authLimit(count);
    router.post('/auth/forgot-password', recoveryLimit('forgot-password', 5), forgotPassword(recovery, takeRecoveryDeliverySlot));
    router.post('/auth/reset-password', recoveryLimit('reset-password', 10), resetPassword(config));
  }
  router.post('/auth/logout', logout(config));
  router.get('/auth/me', authenticated, currentUser);
  router.get('/users/profile', authenticated, currentUser);
  router.patch('/users/profile', authenticated, requireRole('student'), updateStudentProfile);
  router.use('/notifications', notificationRoutes(authenticated, hosted));
  router.use('/complaints', complaintRoutes(authenticated, images, repairs, maxFileSizeMb, hosted));
  registerCatalogRoutes(router, authenticated);

  for (const role of roles) router.get(`/dashboard/${role}`, authenticated, requireRole(role), complaintDashboard);

  const admin = Router();
  admin.use(authenticated, requireRole('admin'));
  admin.get('/students', listAccounts('student'));
  admin.patch('/students/:id', updateAccount('student'));
  admin.get('/staff', listAccounts('staff'));
  admin.post('/staff', createStaff);
  admin.patch('/staff/:id', updateAccount('staff'));
  admin.get('/feedback', listFeedback);
  router.use('/admin', admin);
  return router;
}
