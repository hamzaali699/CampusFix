import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  complaint: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint', required: true, unique: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
  comment: { type: String, trim: true, maxlength: 500 },
}, { timestamps: true, collection: 'feedback' });

schema.index({ createdAt: -1, _id: -1 });

export const Feedback = mongoose.model('Feedback', schema);
