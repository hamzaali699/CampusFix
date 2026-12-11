import mongoose from 'mongoose';

export const complaintStatuses = ['Pending', 'Assigned', 'In Progress', 'Resolved'];

const image = new mongoose.Schema({
  filename: { type: String, required: true },
  size: { type: Number, required: true, min: 1 },
  fileId: mongoose.Schema.Types.ObjectId,
}, { _id: false });

const history = new mongoose.Schema({
  fromStatus: { type: String, enum: complaintStatuses },
  toStatus: { type: String, required: true, enum: complaintStatuses },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  note: { type: String, trim: true, maxlength: 500 },
  eventKey: String,
  notificationPending: Boolean,
  createdAt: { type: Date, default: Date.now },
});

const schema = new mongoose.Schema({
  complaintId: { type: String, required: true, unique: true, immutable: true, match: /^CF-\d{4}-[A-F0-9]{6}$/ },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  location: { type: mongoose.Schema.Types.ObjectId, ref: 'Location', required: true, index: true },
  complaintImage: image,
  assignedStaff: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  assignedAt: Date,
  status: { type: String, enum: complaintStatuses, default: 'Pending', required: true },
  statusHistory: { type: [history], required: true, validate: (entries) => entries.length > 0 },
  afterRepairImage: image,
  resolvedAt: Date,
}, { timestamps: true });

schema.index({ student: 1, createdAt: -1, _id: -1 });
schema.index({ createdAt: -1, _id: -1 });
schema.index({ updatedAt: -1, _id: -1 });
schema.index({ assignedStaff: 1, assignedAt: -1, _id: -1 });
schema.index({ status: 1 });
schema.index({ 'statusHistory.notificationPending': 1 }, {
  partialFilterExpression: { 'statusHistory.notificationPending': true },
});

export const Complaint = mongoose.model('Complaint', schema);
