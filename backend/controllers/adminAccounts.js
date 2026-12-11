import mongoose from 'mongoose';
import { recoveryFields, User, userData } from '../models/User.js';
import { hashPassword } from './auth.js';
import { HttpError } from '../utils/httpError.js';
import { campusId, email, name, password, requireFields } from '../validators/accounts.js';
import { protectStaffAssignments, validateSpecialization, withEligibilityWrite } from '../services/staffEligibility.js';

export function listAccounts(role) {
  return async (request, response) => {
    const pageText = request.query.page ?? '1';
    const page = Number(pageText);
    if (typeof pageText !== 'string' || !/^\d{1,5}$/.test(pageText) || page < 1 || page > 10000) {
      throw new HttpError(400, 'Invalid page number.');
    }
    const limit = 25;
    const query = User.find({ role }).sort({ fullName: 1, _id: 1 }).skip((page - 1) * limit).limit(limit);
    if (role === 'staff') query.populate('specialization', 'name isActive');
    const [users, total] = await Promise.all([
      query,
      User.countDocuments({ role }),
    ]);
    response.json({ success: true, data: { users: users.map((user) => ({
      ...userData(user),
      ...(role === 'staff' && {
        specialization: user.populated('specialization') ?? null,
        specializationName: user.specialization?.name ?? null,
      }),
    })), page, total, limit } });
  };
}

export async function createStaff(request, response) {
  const body = request.body;
  requireFields(body, ['fullName', 'email', 'staffId', 'password', 'specialization']);
  const fullName = name(body.fullName);
  const normalizedEmail = email(body.email);
  const staffId = campusId(body.staffId, 'Staff ID');
  const passwordHash = await hashPassword(password(body.password, 12));
  const user = await withEligibilityWrite(async () => {
    const specialization = await validateSpecialization(body.specialization ?? null);
    return User.create({ fullName, email: normalizedEmail, staffId, specialization, role: 'staff', passwordHash });
  });
  response.status(201).json({ success: true, data: userData(user) });
}

export function updateAccount(role) {
  return async (request, response) => {
    const { id } = request.params;
    if (!mongoose.isObjectIdOrHexString(id)) throw new HttpError(404, 'Account not found.');
    const idField = role === 'student' ? 'studentId' : 'staffId';
    const body = request.body;
    requireFields(body, ['fullName', 'email', idField, 'isActive', ...(role === 'staff' ? ['specialization'] : [])]);
    const changes = {};
    if ('fullName' in body) changes.fullName = name(body.fullName);
    if ('email' in body) changes.email = email(body.email);
    if (idField in body) changes[idField] = campusId(body[idField], role === 'student' ? 'Student ID' : 'Staff ID');
    if ('specialization' in body) changes.specialization = body.specialization;
    if ('isActive' in body) {
      if (typeof body.isActive !== 'boolean') throw new HttpError(400, 'Account status must be a boolean.');
      changes.isActive = body.isActive;
    }
    if (!Object.keys(changes).length) throw new HttpError(400, 'Provide an account change.');

    async function save() {
      const updateFields = { ...changes };
      if (role === 'staff' && ('isActive' in updateFields || 'specialization' in updateFields)) {
        const staff = await User.findOne({ _id: id, role });
        if (!staff) throw new HttpError(404, 'Account not found.');
        if ('specialization' in updateFields) {
          const current = staff.specialization ? String(staff.specialization) : null;
          if (updateFields.specialization === current) delete updateFields.specialization;
          else updateFields.specialization = await validateSpecialization(updateFields.specialization);
        }
        await protectStaffAssignments(staff, updateFields);
        if (!Object.keys(updateFields).length) return staff;
      }
      const update = { $set: updateFields };
      if (updateFields.isActive === false || 'email' in updateFields) {
        update.$inc = { sessionVersion: 1 };
        update.$unset = recoveryFields;
      }
      return User.findOneAndUpdate({ _id: id, role }, update, { returnDocument: 'after', runValidators: true });
    }
    const user = role === 'staff' ? await withEligibilityWrite(save) : await save();
    if (!user) throw new HttpError(404, 'Account not found.');
    response.json({ success: true, data: userData(user) });
  };
}
