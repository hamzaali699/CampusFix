import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Complaint } from '../models/Complaint.js';
import { User } from '../models/User.js';
import { tryComplaintNotification } from '../services/complaintNotifications.js';
import { withEligibilityWrite } from '../services/staffEligibility.js';
import { HttpError } from '../utils/httpError.js';
import { requireFields } from '../validators/accounts.js';

export async function eligibleStaff(request, response) {
  const category = await Category.findOne({ _id: request.complaint.category, isActive: true }).select('name');
  const staff = category ? await User.find({ role: 'staff', isActive: true, specialization: category.id })
    .select('fullName staffId').sort({ fullName: 1, _id: 1 }) : [];
  response.json({ success: true, data: { categoryActive: Boolean(category), items: staff.map((user) => ({
    id: user.id, fullName: user.fullName, staffId: user.staffId, specialization: category.name,
  })) } });
}

export async function assignComplaint(request, response) {
  requireFields(request.body, ['staffId']);
  const { staffId } = request.body;
  if (!mongoose.isObjectIdOrHexString(staffId)) throw new HttpError(400, 'Choose a valid maintenance staff account.');

  const eventKey = `complaint:${request.complaint.id}:assigned`;
  const assigned = await withEligibilityWrite(async () => {
    const complaint = await Complaint.findById(request.complaint.id);
    if (!complaint || complaint.status !== 'Pending') throw new HttpError(409, 'Only Pending complaints can be assigned.');
    const category = await Category.exists({ _id: complaint.category, isActive: true });
    const staff = await User.findOne({ _id: staffId, role: 'staff', isActive: true });
    if (!category) throw new HttpError(409, 'The complaint category must be active before assignment.');
    if (!staff || String(staff.specialization) !== String(complaint.category)) {
      throw new HttpError(400, 'Choose an active staff member who specializes in this complaint category.');
    }

    const now = new Date();
    // Store the notification work with the status change so a restart can finish delivery.
    const updated = await Complaint.findOneAndUpdate(
      { _id: complaint.id, status: 'Pending', category: complaint.category },
      {
        $set: { status: 'Assigned', assignedStaff: staff.id, assignedBy: request.user.id, assignedAt: now },
        $push: { statusHistory: {
          fromStatus: 'Pending', toStatus: 'Assigned', actor: request.user.id, createdAt: now,
          eventKey, notificationPending: true,
        } },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after', runValidators: true },
    );
    if (!updated) throw new HttpError(409, 'The complaint changed. Refresh it before assigning.');
    return updated;
  });

  await tryComplaintNotification(assigned, 'Assigned', eventKey);
  response.json({ success: true, data: { id: assigned.id, status: assigned.status } });
}
