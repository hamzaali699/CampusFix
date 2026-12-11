import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Complaint, complaintStatuses } from '../models/Complaint.js';
import { Location } from '../models/Location.js';
import { HttpError } from '../utils/httpError.js';

const limits = { search: 120, status: 20, category: 24, building: 100, room: 100, page: 5, includeFilters: 1 };

export function complaintListOptions(query, role) {
  const values = {};
  for (const [key, value] of Object.entries(query)) {
    if (!Object.hasOwn(limits, key) || typeof value !== 'string' || value.trim().length > limits[key]) {
      throw new HttpError(400, 'Invalid complaint search or filter parameter.');
    }
    values[key] = value.trim();
  }

  const pageText = values.page ?? '1';
  const page = Number(pageText);
  if (!/^\d+$/.test(pageText) || page < 1 || page > 10000) throw new HttpError(400, 'Invalid complaint page.');
  if (values.category && !mongoose.isObjectIdOrHexString(values.category)) throw new HttpError(400, 'Invalid complaint category.');
  if (values.status && (!complaintStatuses.includes(values.status) || (role === 'staff' && values.status === 'Pending'))) {
    throw new HttpError(400, 'Invalid complaint status for this account.');
  }
  if (values.includeFilters !== undefined && !['0', '1'].includes(values.includeFilters)) {
    throw new HttpError(400, 'Invalid filter metadata option.');
  }
  return { ...values, page, includeFilters: values.includeFilters === '1' };
}

function escapeSearch(text) {
  return text.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
}

export function literalMatch(text, exact = false) {
  const escaped = escapeSearch(text);
  return new RegExp(exact ? '^' + escaped + '$' : escaped, 'i');
}

function wordPrefixMatch(text) {
  const word = '\\p{L}\\p{N}\\p{M}';
  const terms = text.split(/\s+/u);
  // Each term starts a consecutive word. Quoted punctuation remains literal.
  const pattern = terms.map((term, index) => {
    const separator = index === 0 ? '(?:^|[^' + word + '])'
      : /^[\p{L}\p{N}\p{M}]/u.test(term) ? '[' + word + ']*[^' + word + ']+'
      : '[' + word + ']*\\s+';
    return separator + escapeSearch(term);
  }).join('');
  return new RegExp(pattern, 'iu');
}

export async function complaintSearchFilter(scope, options) {
  const { search, status, category, building, room } = options;
  const filter = { ...scope };
  if (status) filter.status = status;
  if (category) filter.category = category;
  if (!search && !building && !room) return filter;

  const locationFilter = {};
  if (building) locationFilter.building = literalMatch(building, true);
  if (room) locationFilter.room = literalMatch(room, true);

  if (!search) {
    filter.location = { $in: await Location.distinct('_id', locationFilter) };
    return filter;
  }

  const words = wordPrefixMatch(search);
  const code = new RegExp('^' + escapeSearch(search), 'i');
  const matchingLocations = await Location.distinct('_id', {
    ...locationFilter, $or: [{ displayName: words }, { locationCode: code }],
  });
  filter.$or = [{ complaintId: code }, { title: words }, { location: { $in: matchingLocations } }];
  if (building || room) filter.location = { $in: await Location.distinct('_id', locationFilter) };
  return filter;
}

export async function complaintFilterMetadata(scope) {
  // Collect catalog IDs from authorized complaints, including historical records.
  const [references] = await Complaint.aggregate([
    { $match: scope },
    { $group: { _id: null, categories: { $addToSet: '$category' }, locations: { $addToSet: '$location' } } },
  ]);
  if (!references) return { categories: [], locations: [] };
  const [categories, locations] = await Promise.all([
    Category.find({ _id: { $in: references.categories } }).select('name').sort({ name: 1, _id: 1 }).lean(),
    Location.find({ _id: { $in: references.locations } }).select('building room').sort({ building: 1, room: 1, _id: 1 }).lean(),
  ]);
  return { categories, locations };
}
