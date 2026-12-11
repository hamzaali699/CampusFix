import mongoose from 'mongoose';

export const Location = mongoose.model('Location', new mongoose.Schema({
  locationCode: { type: String, required: true, trim: true, uppercase: true, unique: true, immutable: true, match: /^[A-Z0-9][A-Z0-9_-]{0,39}$/ },
  building: { type: String, required: true, trim: true, maxlength: 100 },
  floor: { type: String, trim: true, maxlength: 40 },
  room: { type: String, required: true, trim: true, maxlength: 100 },
  displayName: { type: String, required: true, trim: true, maxlength: 160 },
  normalizedKey: { type: String, required: true, unique: true },
  isActive: { type: Boolean, default: true },
}, { timestamps: true }));
