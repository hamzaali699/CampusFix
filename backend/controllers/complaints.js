import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Complaint, complaintStatuses } from '../models/Complaint.js';
import { Location } from '../models/Location.js';
import { Feedback } from '../models/Feedback.js';
import { feedbackStats } from './feedback.js';
import { userData } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';
import { requireFields } from '../validators/accounts.js';
import { withEligibilityWrite } from '../services/staffEligibility.js';
import { complaintFilterMetadata, complaintListOptions, complaintSearchFilter } from '../services/complaintSearch.js';

const fields = ['title', 'description', 'category', 'location'];

function scope(user) {
  if (user.role === 'student') return { student: user._id };
  if (user.role === 'staff') return { assignedStaff: user._id };
  return {};
}

function publicHistory(record) {
  return record.statusHistory.map(({ fromStatus, toStatus, createdAt, note }) => ({ fromStatus, toStatus, createdAt, note }));
}

export function complaintHistory(request, response) {
  response.json({ success: true, data: publicHistory(request.complaint) });
}

function complaintData(record, detailed = false) {
  return {
    id: record.id, complaintId: record.complaintId, title: record.title,
    category: record.category, location: record.location, status: record.status, createdAt: record.createdAt,
    assignedAt: record.assignedAt,
    updatedAt: record.updatedAt,
    ...(record.populated('student') && { student: record.student }),
    ...(detailed && {
      description: record.description, hasImage: Boolean(record.complaintImage),
      hasRepairImage: Boolean(record.afterRepairImage), resolvedAt: record.resolvedAt,
      assignedStaffName: record.assignedStaff?.fullName,
      statusHistory: publicHistory(record),
    }),
  };
}

function populate(query, user) {
  query.populate('category', 'name').populate('location', 'building floor room displayName');
  if (user.role === 'admin') query.populate('student', 'fullName email studentId');
  return query;
}

function text(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new HttpError(400, `${label} is required and must be at most ${max} characters.`);
  }
  return value.trim();
}

function complaintInput(body, existing) {
  requireFields(body, fields);
  const result = {};
  if (!existing || 'title' in body) result.title = text(body.title, 120, 'Title');
  if (!existing || 'description' in body) result.description = text(body.description, 2000, 'Description');
  for (const key of ['category', 'location']) {
    if (existing && (!(key in body) || body[key] === String(existing[key]))) continue;
    if (!mongoose.isObjectIdOrHexString(body[key])) {
      throw new HttpError(400, `Choose an active ${key}.`);
    }
    result[key] = body[key];
  }
  return result;
}

async function checkCatalogSelections(input) {
  for (const [key, Model] of [['category', Category], ['location', Location]]) {
    if (input[key] && !await Model.exists({ _id: input[key], isActive: true })) {
      throw new HttpError(400, `Choose an active ${key}.`);
    }
  }
}

export async function listComplaints(request, response) {
  const options = complaintListOptions(request.query, request.user.role);
  const { page } = options;
  const limit = 20;
  const accountScope = scope(request.user);
  const filter = await complaintSearchFilter(accountScope, options);
  const [records, total, filters] = await Promise.all([
    populate(Complaint.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit), request.user),
    Complaint.countDocuments(filter),
    options.includeFilters ? complaintFilterMetadata(accountScope) : undefined,
  ]);
  const isStudent = request.user.role === 'student';
  const resolved = isStudent ? records.filter((record) => record.status === 'Resolved').map((record) => record._id) : [];
  const rated = new Set(resolved.length
    ? (await Feedback.distinct('complaint', { complaint: { $in: resolved }, student: request.user._id })).map(String)
    : []);
  const items = records.map((row) => ({
    ...complaintData(row),
    ...(isStudent && row.status === 'Resolved' && { feedbackSubmitted: rated.has(row.id) }),
  }));
  response.json({ success: true, data: { items, page, limit, total, filters } });
}

export async function loadComplaint(request, _response, next) {
  if (!mongoose.isObjectIdOrHexString(request.params.id)) throw new HttpError(404, 'Complaint not found.');
  const complaint = await Complaint.findOne({ _id: request.params.id, ...scope(request.user) });
  if (!complaint) throw new HttpError(404, 'Complaint not found.');
  request.complaint = complaint;
  next();
}

export function requirePending(request, _response, next) {
  if (request.complaint.status !== 'Pending') throw new HttpError(409, 'Only Pending complaints can be changed.');
  next();
}

export async function complaintDetails(request, response) {
  const record = await populate(Complaint.findOne({ _id: request.complaint.id, ...scope(request.user) }), request.user)
    .populate('assignedStaff', 'fullName');
  if (!record) throw new HttpError(404, 'Complaint not found.');
  response.json({ success: true, data: complaintData(record, true) });
}

export function createComplaint(images) {
  return async (request, response) => {
    const input = complaintInput(request.body ?? {});
    const complaintImage = await images.store(request.file);
    let record;
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const complaintId = `CF-${new Date().getFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`;
        try {
          record = await withEligibilityWrite(async () => {
            await checkCatalogSelections(input);
            return Complaint.create({
              ...input, complaintId, complaintImage, student: request.user.id,
              statusHistory: [{ toStatus: 'Pending', actor: request.user.id }],
            });
          });
          break;
        } catch (error) {
          if (error.code !== 11000 || !error.keyPattern?.complaintId) throw error;
        }
      }
      if (!record) throw new HttpError(503, 'Could not reserve a complaint ID. Please try again.');
    } catch (error) {
      await images.discard(complaintImage, error);
      throw error;
    }
    response.status(201).json({ success: true, data: { id: record.id, complaintId: record.complaintId } });
  };
}

export function editComplaint(images) {
  return async (request, response) => {
    const previous = request.complaint;
    const input = complaintInput(request.body ?? {}, previous);
    if (request.file) input.complaintImage = await images.store(request.file);
    if (!Object.keys(input).length) throw new HttpError(400, 'Provide a complaint change.');
    let updated;
    try {
      // Match the version as well as the status so overlapping photo replacements cannot orphan files.
      updated = await withEligibilityWrite(async () => {
        await checkCatalogSelections(input);
        return Complaint.findOneAndUpdate(
        { _id: previous.id, ...scope(request.user), status: 'Pending', __v: previous.__v },
        { $set: input, $inc: { __v: 1 } },
        { returnDocument: 'after', runValidators: true },
        );
      });
      if (!updated) throw new HttpError(409, 'The complaint changed. Refresh it before trying again.');
    } catch (error) {
      await images.discard(input.complaintImage, error);
      throw error;
    }
    if (input.complaintImage) await images.discard(previous.complaintImage);
    response.json({ success: true, data: { id: updated.id, complaintId: updated.complaintId } });
  };
}

export function deleteComplaint(images, repairs) {
  return async (request, response) => {
    const deleted = await withEligibilityWrite(() =>
      Complaint.findOneAndDelete({ _id: request.complaint.id, ...scope(request.user), status: 'Pending' }));
    if (!deleted) throw new HttpError(409, 'The complaint changed. Refresh it before trying again.');
    await Promise.all([images.discard(deleted.complaintImage), repairs.discard(deleted.afterRepairImage)]);
    response.json({ success: true });
  };
}

export function showComplaintImage(images, field = 'complaintImage') {
  return (request, response, next) => images.send(request.complaint[field], response, next);
}

export async function complaintDashboard(request, response) {
  const filter = scope(request.user);
  const recentField = request.user.role === 'admin' ? 'updatedAt' : request.user.role === 'staff' ? 'assignedAt' : 'createdAt';
  const [counts, records, ratings] = await Promise.all([
    Complaint.aggregate([{ $match: filter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    populate(Complaint.find(filter).sort({ [recentField]: -1, _id: -1 }).limit(5), request.user),
    request.user.role === 'admin' ? feedbackStats() : undefined,
  ]);
  const statuses = request.user.role === 'staff' ? complaintStatuses.filter((status) => status !== 'Pending') : complaintStatuses;
  const byStatus = Object.fromEntries(statuses.map((status) => [status, 0]));
  for (const { _id, count } of counts) if (Object.hasOwn(byStatus, _id)) byStatus[_id] = count;
  response.json({ success: true, data: {
    ...userData(request.user), complaintStats: { total: counts.reduce((sum, item) => sum + item.count, 0), byStatus },
    recentComplaints: records.map((row) => complaintData(row)),
    feedbackStats: ratings,
  } });
}
