import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Location } from '../models/Location.js';
import { Complaint } from '../models/Complaint.js';
import { User } from '../models/User.js';
import { requireRole } from '../middleware/session.js';
import { withEligibilityWrite } from '../services/staffEligibility.js';
import { HttpError } from '../utils/httpError.js';
import { requireFields } from '../validators/accounts.js';

const locationFields = { building: 100, floor: 40, room: 100, displayName: 160 };

function catalogText(value, label, max, required = true) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw new HttpError(400, `Enter a valid ${label} of at most ${max} characters.`);
  }
  return value.trim().replace(/\s+/gu, ' ');
}

function locationCode(value) {
  if (typeof value !== 'string' || !/^[A-Z0-9][A-Z0-9_-]{0,39}$/i.test(value.trim())) {
    throw new HttpError(400, 'Location codes must use up to 40 letters, numbers, hyphens or underscores, starting with a letter or number.');
  }
  return value.trim().toUpperCase();
}

function catalogChanges(body, isLocation, existing) {
  const allowed = isLocation
    ? [...Object.keys(locationFields), 'isActive', ...(!existing ? ['locationCode'] : [])]
    : ['name', 'description', 'isActive'];
  requireFields(body, allowed);
  if (!Object.keys(body).length) throw new HttpError(400, 'Provide a catalog change.');
  const changes = {};
  if ('isActive' in body) {
    if (typeof body.isActive !== 'boolean') throw new HttpError(400, 'Status must be active or inactive.');
    changes.isActive = body.isActive;
  }
  if (isLocation) {
    if (!existing) changes.locationCode = locationCode(body.locationCode);
    for (const [field, max] of Object.entries(locationFields)) {
      if (!existing || field in body) changes[field] = catalogText(body[field], field === 'room' ? 'room or area' : field, max);
    }
    if (!existing || ['building', 'floor', 'room'].some((field) => field in changes)) {
      changes.normalizedKey = JSON.stringify(['building', 'floor', 'room'].map((field) =>
        (changes[field] ?? existing?.[field] ?? '').toLowerCase()));
    }
  } else {
    if (!existing || 'name' in body) {
      changes.name = catalogText(body.name, 'category name', 100);
      changes.normalizedName = changes.name.toLowerCase();
    }
    if ('description' in body) changes.description = catalogText(body.description, 'description', 300, false);
  }
  return changes;
}

async function checkReferences(kind, id, action) {
  if (action === 'delete') {
    if (await Complaint.exists({ [kind]: id })) {
      throw new HttpError(409, `This ${kind} is referenced by complaints and cannot be deleted.`);
    }
    if (kind === 'category' && await User.exists({ role: 'staff', specialization: id })) {
      throw new HttpError(409, 'This category is used by maintenance staff and cannot be deleted.');
    }
  } else if (kind === 'category' && await Complaint.exists({ category: id, status: { $ne: 'Resolved' } })) {
    throw new HttpError(409, 'Resolve the open complaints in this category before deactivating it.');
  }
}

export function registerCatalogRoutes(router, authenticated) {
  const admin = requireRole('admin');
  router.get('/locations/code/:code', authenticated, async (request, response) => {
    const record = await Location.findOne({ locationCode: locationCode(request.params.code) }).select('displayName isActive');
    if (!record) throw new HttpError(404, 'No campus location matches this QR code.');
    if (!record.isActive) throw new HttpError(409, 'This QR location is inactive.');
    response.json({ success: true, data: { _id: record.id, displayName: record.displayName } });
  });

  for (const { path, Model, kind, sort, publicFields } of [
    { path: '/categories', Model: Category, kind: 'category', sort: 'name', publicFields: 'name' },
    { path: '/locations', Model: Location, kind: 'location', sort: 'displayName', publicFields: 'locationCode building floor room displayName' },
  ]) {
    router.get(path, authenticated, async (_request, response) => {
      const data = await Model.find({ isActive: true }).select(publicFields).sort({ [sort]: 1, _id: 1 });
      response.json({ success: true, data });
    });
    router.get('/admin' + path, authenticated, admin, async (_request, response) => {
      const data = await Model.find().select('-normalizedKey -normalizedName -__v').sort({ [sort]: 1, _id: 1 });
      response.json({ success: true, data });
    });
    router.post(path, authenticated, admin, async (request, response) => {
      const changes = catalogChanges(request.body, kind === 'location');
      const record = await withEligibilityWrite(() => Model.create(changes));
      response.status(201).json({ success: true, data: { id: record.id } });
    });
    router.patch(path + '/:id', authenticated, admin, async (request, response) => {
      await withEligibilityWrite(async () => {
        const record = await findCatalogRecord(Model, request.params.id);
        const changes = catalogChanges(request.body, kind === 'location', record);
        if (record.isActive && changes.isActive === false) await checkReferences(kind, record.id, 'deactivate');
        record.set(changes);
        await record.save();
      });
      response.json({ success: true });
    });
    router.delete(path + '/:id', authenticated, admin, async (request, response) => {
      await withEligibilityWrite(async () => {
        const record = await findCatalogRecord(Model, request.params.id);
        await checkReferences(kind, record.id, 'delete');
        await record.deleteOne();
      });
      response.json({ success: true });
    });
  }
}

async function findCatalogRecord(Model, id) {
  const record = mongoose.isObjectIdOrHexString(id) && await Model.findById(id);
  if (!record) throw new HttpError(404, 'Catalog entry not found.');
  return record;
}
