import mongoose from 'mongoose';

export const Category = mongoose.model('Category', new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  normalizedName: { type: String, required: true, trim: true, lowercase: true, unique: true },
  description: { type: String, trim: true, maxlength: 300 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true }));
