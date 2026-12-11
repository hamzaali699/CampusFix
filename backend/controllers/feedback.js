import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Complaint } from '../models/Complaint.js';
import { Feedback } from '../models/Feedback.js';
import { HttpError } from '../utils/httpError.js';
import { requireFields } from '../validators/accounts.js';
import { literalMatch } from '../services/complaintSearch.js';

function feedbackData(record) {
  return { rating: record.rating, comment: record.comment ?? '', createdAt: record.createdAt };
}

export function requireFeedbackViewer(request, _response, next) {
  if (request.user.role === 'staff') throw new HttpError(403, 'This account cannot view student feedback.');
  next();
}

export async function getFeedback(request, response) {
  const record = await Feedback.findOne({ complaint: request.complaint.id });
  response.json({ success: true, data: record ? feedbackData(record) : null });
}

export async function submitFeedback(request, response) {
  requireFields(request.body, ['rating', 'comment']);
  const { rating, comment = '' } = request.body;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'Select a whole rating from 1 to 5 stars.');
  if (typeof comment !== 'string' || comment.length > 500) throw new HttpError(400, 'Feedback comments must be at most 500 characters.');
  if (request.complaint.status !== 'Resolved') throw new HttpError(409, 'Feedback is available once the complaint is resolved.');

  // Ownership comes from the scoped complaint lookup. The database index handles simultaneous submissions.
  try {
    const record = await Feedback.create({
      complaint: request.complaint.id, student: request.user.id, rating, comment: comment.trim(),
    });
    response.status(201).json({ success: true, data: feedbackData(record) });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.complaint) {
      throw new HttpError(409, 'Feedback has already been submitted for this complaint.');
    }
    throw error;
  }
}

export async function feedbackStats() {
  const groups = await Feedback.aggregate([{ $group: { _id: '$rating', count: { $sum: 1 } } }]);
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let weightedSum = 0;
  for (const { _id: rating, count } of groups) {
    distribution[rating] = count;
    total += count;
    weightedSum += rating * count;
  }
  return { total, average: total ? weightedSum / total : null, distribution };
}

export async function listFeedback(request, response) {
  const limits = { search: 120, category: 24, rating: 1, page: 5 };
  const query = {};
  for (const [key, raw] of Object.entries(request.query)) {
    if (!Object.hasOwn(limits, key) || typeof raw !== 'string' || raw.trim().length > limits[key]) {
      throw new HttpError(400, 'Invalid feedback search or filter parameter.');
    }
    query[key] = raw.trim();
  }
  const pageText = query.page ?? '1';
  const page = Number(pageText);
  if (!/^\d+$/.test(pageText) || page < 1 || page > 10000) throw new HttpError(400, 'Invalid feedback page.');
  if (query.rating && !/^[1-5]$/.test(query.rating)) throw new HttpError(400, 'Invalid feedback rating.');
  if (query.category && !mongoose.isObjectIdOrHexString(query.category)) throw new HttpError(400, 'Invalid feedback category.');

  const filter = {};
  if (query.rating) filter.rating = Number(query.rating);
  if (query.search || query.category) {
    const complaints = {};
    if (query.category) complaints.category = query.category;
    if (query.search) {
      const search = literalMatch(query.search);
      complaints.$or = [{ complaintId: search }, { title: search }];
    }
    filter.complaint = { $in: await Complaint.distinct('_id', complaints) };
  }

  const limit = 20;
  const [records, total, stats, categories] = await Promise.all([
    Feedback.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('student', 'fullName')
      .populate({ path: 'complaint', select: 'complaintId title category location assignedStaff', populate: [
        { path: 'category', select: 'name' },
        { path: 'location', select: 'displayName' },
        { path: 'assignedStaff', select: 'fullName' },
      ] }),
    Feedback.countDocuments(filter),
    feedbackStats(),
    Category.find().select('name').sort({ name: 1, _id: 1 }).lean(),
  ]);
  response.json({ success: true, data: {
    items: records.map((record) => ({ id: record.id, ...feedbackData(record), student: record.student, complaint: record.complaint })),
    total, stats, categories, page, limit,
  } });
}
