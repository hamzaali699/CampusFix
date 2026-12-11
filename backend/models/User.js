import mongoose from 'mongoose';

export const roles = ['student', 'staff', 'admin'];
export const recoveryFields = { resetDigest: 1, resetExpiresAt: 1, resetResendAt: 1 };

const userSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, required: true, enum: roles, immutable: true },
  studentId: { type: String, required() { return this.role === 'student'; } },
  staffId: { type: String, required() { return this.role === 'staff'; } },
  specialization: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
  isActive: { type: Boolean, default: true },
  sessionVersion: { type: Number, default: 0, min: 0, select: false },
  resetDigest: { type: String, select: false },
  resetExpiresAt: { type: Date, select: false },
  resetResendAt: { type: Date, select: false },
}, { timestamps: true });

userSchema.index({ resetDigest: 1 }, {
  unique: true,
  partialFilterExpression: { resetDigest: { $type: 'string' } },
});

userSchema.set('toJSON', { transform(_document, value) {
  for (const field of Object.keys(recoveryFields)) delete value[field];
  return value;
} });

for (const [field, role] of [['studentId', 'student'], ['staffId', 'staff']]) {
  userSchema.index({ [field]: 1 }, {
    unique: true,
    partialFilterExpression: { role, [field]: { $type: 'string' } },
  });
}

userSchema.pre('validate', function () {
  if (this.role !== 'student' && this.studentId != null) this.invalidate('studentId', 'Student ID requires a student account.');
  if (this.role !== 'staff') {
    if (this.staffId != null) this.invalidate('staffId', 'Staff ID requires a staff account.');
    if (this.specialization != null) this.invalidate('specialization', 'Specialization requires a staff account.');
  }
});

userSchema.index({ role: 1, specialization: 1, isActive: 1 });

export const User = mongoose.model('User', userSchema);

export function userData(user) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    ...(user.role === 'student' && { studentId: user.studentId }),
    ...(user.role === 'staff' && { staffId: user.staffId, specialization: user.specialization ?? null }),
  };
}
