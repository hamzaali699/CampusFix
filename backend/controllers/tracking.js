import { Complaint } from '../models/Complaint.js';
import { User } from '../models/User.js';
import { tryComplaintNotification } from '../services/complaintNotifications.js';
import { withEligibilityWrite } from '../services/staffEligibility.js';
import { HttpError } from '../utils/httpError.js';
import { requireFields } from '../validators/accounts.js';

const priorStatus = new Map([['In Progress', 'Assigned'], ['Resolved', 'In Progress']]);

export function requireWorkInProgress(request, _response, next) {
  if (request.complaint.status !== 'In Progress') throw new HttpError(409, 'Repair photos can only be changed while work is In Progress.');
  next();
}

async function requireActiveStaff(user) {
  if (!await User.exists({ _id: user.id, role: 'staff', isActive: true })) {
    throw new HttpError(403, 'An active maintenance staff account is required.');
  }
}

export async function updateComplaintStatus(request, response) {
  requireFields(request.body, ['status']);
  const { status } = request.body;
  const fromStatus = priorStatus.get(status);
  if (!fromStatus) throw new HttpError(400, 'Choose In Progress or Resolved.');
  const complaint = request.complaint;
  if (complaint.status !== fromStatus) throw new HttpError(409, 'This complaint cannot move to that status.');
  const eventKey = `complaint:${complaint.id}:${status === 'Resolved' ? 'resolved' : 'in-progress'}`;
  const updated = await withEligibilityWrite(async () => {
    await requireActiveStaff(request.user);
    const now = new Date();
    // Status and notification history are committed on the same document.
    const result = await Complaint.findOneAndUpdate(
      { _id: complaint.id, assignedStaff: request.user.id, status: fromStatus },
      {
        $set: { status, ...(status === 'Resolved' && { resolvedAt: now }) },
        $push: { statusHistory: { fromStatus, toStatus: status, actor: request.user.id, createdAt: now,
          eventKey, notificationPending: true } },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after', runValidators: true },
    );
    if (!result) throw new HttpError(409, 'This complaint cannot move to that status. Refresh and check its current status.');
    return result;
  });
  await tryComplaintNotification(updated, status, eventKey);
  response.json({ success: true, data: { id: updated.id, status, resolvedAt: updated.resolvedAt } });
}

export function uploadRepairImage(repairs) {
  return async (request, response) => {
    requireFields(request.body ?? {}, []);
    if (!request.file) throw new HttpError(400, 'Choose a repair photograph.');
    const previous = request.complaint;
    const afterRepairImage = await repairs.store(request.file);
    try {
      const updated = await withEligibilityWrite(async () => {
        await requireActiveStaff(request.user);
        return Complaint.findOneAndUpdate(
          { _id: previous.id, assignedStaff: request.user.id, status: 'In Progress', __v: previous.__v },
          { $set: { afterRepairImage }, $inc: { __v: 1 } },
          { returnDocument: 'after', runValidators: true },
        );
      });
      if (!updated) throw new HttpError(409, 'The complaint changed. Refresh before uploading again.');
    } catch (error) {
      await repairs.discard(afterRepairImage, error);
      throw error;
    }
    await repairs.discard(previous.afterRepairImage);
    response.json({ success: true, data: { hasRepairImage: true } });
  };
}
