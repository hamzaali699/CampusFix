import { Complaint } from '../models/Complaint.js';
import { notifyStudent } from './notifications.js';

const notices = {
  Assigned: ['assigned', 'Complaint Assigned', 'has been assigned to maintenance staff'],
  'In Progress': ['in-progress', 'Maintenance Work Started', 'is now In Progress'],
  Resolved: ['resolved', 'Complaint Resolved', 'has been resolved'],
};

export async function deliverComplaintNotification(complaint, status, eventKey) {
  const [type, title, description] = notices[status];
  await notifyStudent({
    recipient: complaint.student,
    complaint: complaint._id,
    title,
    message: `Your complaint ${complaint.complaintId} ${description}.`,
    type,
    eventKey,
  });

  // A retry after notification insertion uses the same key and preserves its read state.
  await Complaint.updateOne(
    { _id: complaint._id, 'statusHistory.eventKey': eventKey },
    { $unset: { 'statusHistory.$.notificationPending': '' } },
    { timestamps: false },
  );
}

export async function tryComplaintNotification(complaint, status, eventKey) {
  try {
    await deliverComplaintNotification(complaint, status, eventKey);
  } catch (error) {
    console.error('Complaint notice will be retried.', error.name);
  }
}

export async function retryComplaintNotifications() {
  const pending = Complaint.find({ 'statusHistory.notificationPending': true })
    .select('student complaintId statusHistory').cursor();
  for await (const complaint of pending) {
    for (const entry of complaint.statusHistory) {
      if (!entry.notificationPending || !Object.hasOwn(notices, entry.toStatus)) continue;
      await tryComplaintNotification(complaint, entry.toStatus, entry.eventKey);
    }
  }
}

export async function recoverStudentNotifications(student, maximum = 8) {
  try {
    const complaints = await Complaint.find({ student, 'statusHistory.notificationPending': true })
      .select('student complaintId statusHistory').limit(maximum).lean();
    let remaining = maximum;
    for (const complaint of complaints) {
      for (const entry of complaint.statusHistory) {
        if (!entry.notificationPending || !Object.hasOwn(notices, entry.toStatus)) continue;
        await tryComplaintNotification(complaint, entry.toStatus, entry.eventKey);
        if (--remaining === 0) return;
      }
    }
  } catch (error) {
    console.error('Could not check pending student notices.', error.name);
  }
}

export function startComplaintNotificationRetry() {
  let running = false;
  async function retry() {
    if (running) return;
    running = true;
    try {
      await retryComplaintNotifications();
    } catch (error) {
      console.error('Could not check pending complaint notices.', error.name);
    } finally {
      running = false;
    }
  }

  void retry();
  const timer = setInterval(retry, 30000);
  timer.unref();
  return () => clearInterval(timer);
}
