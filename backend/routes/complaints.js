import { Router } from 'express';
import {
  complaintDetails, complaintHistory, createComplaint, deleteComplaint, editComplaint, listComplaints,
  loadComplaint, requirePending, showComplaintImage,
} from '../controllers/complaints.js';
import { receiveComplaintImage } from '../services/complaintImages.js';
import { HttpError } from '../utils/httpError.js';
import { requireRole } from '../middleware/session.js';
import { assignComplaint, eligibleStaff } from '../controllers/assignments.js';
import { requireWorkInProgress, updateComplaintStatus, uploadRepairImage } from '../controllers/tracking.js';
import { getFeedback, requireFeedbackViewer, submitFeedback } from '../controllers/feedback.js';

export function complaintRoutes(authenticated, images, repairs, maxFileSizeMb, hosted) {
  const router = Router();
  const upload = receiveComplaintImage(maxFileSizeMb, hosted);
  function ownerOrAdmin(request, _response, next) {
    if (request.user.role === 'staff') throw new HttpError(403, 'This account cannot change complaints.');
    next();
  }

  router.use(authenticated);
  router.get('/', listComplaints);
  router.post('/', requireRole('student'), upload, createComplaint(images));
  router.get('/:id', loadComplaint, complaintDetails);
  router.get('/:id/images/complaint', loadComplaint, showComplaintImage(images));
  router.get('/:id/images/repair', loadComplaint, showComplaintImage(repairs, 'afterRepairImage'));
  router.get('/:id/history', loadComplaint, complaintHistory);
  router.get('/:id/feedback', requireFeedbackViewer, loadComplaint, getFeedback);
  router.post('/:id/feedback', requireRole('student'), loadComplaint, submitFeedback);
  router.patch('/:id/status', requireRole('staff'), loadComplaint, updateComplaintStatus);
  router.post('/:id/repair-image', requireRole('staff'), loadComplaint, requireWorkInProgress, upload, uploadRepairImage(repairs));
  router.get('/:id/eligible-staff', requireRole('admin'), loadComplaint, requirePending, eligibleStaff);
  router.patch('/:id/assign', requireRole('admin'), loadComplaint, assignComplaint);
  router.patch('/:id', ownerOrAdmin, loadComplaint, requirePending, upload, editComplaint(images));
  router.delete('/:id', ownerOrAdmin, loadComplaint, requirePending, deleteComplaint(images, repairs));
  return router;
}
