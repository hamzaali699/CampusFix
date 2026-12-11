import { Notification } from '../models/Notification.js';

export async function notifyStudent({ recipient, complaint, title, message, type, eventKey }) {
  const now = new Date();
  const notification = new Notification({ recipient, complaint, title, message, type, eventKey, createdAt: now, updatedAt: now });
  await notification.validate();
  const fields = notification.toObject();
  try {
    // Replaying an event must preserve the original content, timestamps and read state.
    await Notification.updateOne({ eventKey: fields.eventKey }, { $setOnInsert: fields }, {
      upsert: true, timestamps: false,
    });
  } catch (error) {
    // A concurrent delivery may have inserted the same key first.
    if (error.code !== 11000 || !error.keyPattern?.eventKey) throw error;
  }
}
