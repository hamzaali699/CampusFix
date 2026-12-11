import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createApp } from '../app.js';
import { readAuthConfig } from '../config/auth.js';
import { connectDatabase } from '../config/db.js';
import { hashPassword } from '../controllers/auth.js';
import { Category } from '../models/Category.js';
import { Complaint } from '../models/Complaint.js';
import { Location } from '../models/Location.js';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { retryComplaintNotifications } from '../services/complaintNotifications.js';

test('Module 3 assignment, retry and maintenance access', async (t) => {
  const secret = randomBytes(36).toString('hex');
  const suffix = randomBytes(6).toString('hex');
  const objectId = () => new mongoose.Types.ObjectId();
  const [admin, student, staff, other, inactive, unmatched] = Array.from({ length: 6 }, objectId);
  const [category, alternate, inactiveCategory, location] = Array.from({ length: 4 }, objectId);
  const users = [admin, student, staff, other, inactive, unmatched];
  const extraCategories = [];
  const extraLocations = [];
  const directory = await mkdtemp(join(tmpdir(), 'campusfix-assignments-'));
  const repairsDirectory = join(directory, 'repairs');
  await connectDatabase('mongodb://127.0.0.1:27017/campusfix_test');
  t.after(async () => {
    try {
      assert.equal(mongoose.connection.name, 'campusfix_test');
      await Notification.deleteMany({ recipient: student });
      await Complaint.deleteMany({ student });
      await User.deleteMany({ _id: { $in: users } });
      await Category.deleteMany({ _id: { $in: [category, alternate, inactiveCategory, ...extraCategories] } });
      await Location.deleteMany({ _id: { $in: [location, ...extraLocations] } });
    } finally {
      await mongoose.disconnect();
      if (process.env.CAMPUSFIX_KEEP_TEST_DIRECTORIES !== '1') {
        await rm(directory, { recursive: true, force: true });
      }
    }
  });
  await Promise.all([User.init(), Category.init(), Location.init(), Complaint.init(), Notification.init()]);
  const passwordHash = await hashPassword(randomBytes(18).toString('hex'));
  await Category.insertMany([category, alternate, inactiveCategory].map((_id, index) => ({
    _id, name: `Test specialization ${index}`, normalizedName: `a-${suffix}-${index}`, isActive: index !== 2,
  })));
  await Location.create({ _id: location, locationCode: `A-${suffix}`, building: 'Test Building', room: 'Lab',
    displayName: 'Test Building — Lab', normalizedKey: `a-${suffix}` });
  await User.insertMany(users.map((_id, index) => ({
    _id, fullName: `Assignment Tester ${index}`, email: `a-${index}-${suffix}@example.test`, passwordHash,
    role: index === 0 ? 'admin' : index === 1 ? 'student' : 'staff', isActive: index !== 4,
    ...(index === 1 ? { studentId: `A-${suffix}` } : index > 1 ? {
      staffId: `A-${index}-${suffix}`, specialization: index === 5 ? alternate : category,
    } : {}),
  })));
  const origin = 'http://localhost:5173';
  const server = createApp(readAuthConfig({ JWT_SECRET: secret, CLIENT_URL: origin }), { uploadsDirectory: directory, repairsDirectory })
    .listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');

  async function call(path, account, method = 'GET', payload) {
    const token = jwt.sign({ version: 0 }, secret, {
      issuer: 'campusfix', audience: 'campusfix-web', subject: String(account), expiresIn: '5m',
    });
    const headers = { Origin: origin, Cookie: `campusfix_session=${token}` };
    if (payload && !(payload instanceof FormData)) headers['Content-Type'] = 'application/json';
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers, body: payload && (payload instanceof FormData ? payload : JSON.stringify(payload)),
    });
    const data = response.headers.get('content-type')?.includes('application/json')
      ? (await response.json()).data : Buffer.from(await response.arrayBuffer());
    return { status: response.status, data };
  }

  const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#2563eb' } }).jpeg().toBuffer();
  const input = { title: 'Assignment Fixture', description: 'Check the light.', category: String(category), location: String(location) };
  const form = new FormData();
  for (const [key, value] of Object.entries(input)) form.append(key, value);
  form.append('image', new Blob([image], { type: 'image/jpeg' }), 'light.jpg');
  const created = await call('/complaints', student, 'POST', form);
  assert.equal(created.status, 201);
  const path = `/complaints/${created.data.id}`;
  const assign = (candidate, account = admin) => call(path + '/assign', account, 'PATCH', { staffId: String(candidate) });
  const patchStaff = (id, values) => call(`/admin/staff/${id}`, admin, 'PATCH', values);

  await t.test('eligibility, explicit specialization, role checks and atomic assignment', async () => {
    const choices = await call(path + '/eligible-staff', admin);
    assert.deepEqual(choices.data.items.map((item) => item.id), [String(staff), String(other)]);
    assert.equal((await call(path + '/eligible-staff', student)).status, 403);
    assert.equal((await patchStaff(unmatched, { specialization: String(inactiveCategory) })).status, 400);
    assert.equal((await patchStaff(unmatched, { specialization: 'invalid' })).status, 400);
    assert.equal((await patchStaff(unmatched, { specialization: String(alternate) })).status, 200);
    assert.equal((await call(path, staff)).status, 404);
    assert.equal((await call(path + '/images/complaint', staff)).status, 404);
    for (const candidate of [inactive, unmatched, student, 'bad-id', objectId()]) {
      assert.equal((await assign(candidate)).status, 400);
    }
    assert.equal((await assign(staff, student)).status, 403);
    assert.equal((await assign(staff, staff)).status, 403);

    const outcomes = await Promise.all([assign(staff), assign(other)]);
    assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 409]);
    const complaint = await Complaint.findById(created.data.id);
    const winner = complaint.assignedStaff;
    const loser = String(winner) === String(staff) ? other : staff;
    assert.equal(complaint.status, 'Assigned');
    assert.equal(String(complaint.assignedBy), String(admin));
    assert.ok(complaint.assignedAt);
    assert.deepEqual(complaint.statusHistory.map((entry) => entry.toStatus), ['Pending', 'Assigned']);
    assert.equal((await assign(winner)).status, 409);
    assert.equal((await call(path, student, 'PATCH', { title: 'Forbidden edit' })).status, 409);
    assert.equal((await call(path, student, 'DELETE')).status, 409);

    const own = await call(path, winner);
    assert.equal(own.status, 200);
    assert.equal(own.data.student, undefined);
    assert.equal(own.data.statusHistory[1].notificationPending, undefined);
    assert.equal((await call(path + '/images/complaint', winner)).status, 200);
    assert.equal((await call(path + '/images/complaint', loser)).status, 404);
    assert.equal((await call(path, loser)).status, 404);
    assert.equal((await call('/complaints', loser)).data.total, 0);
    assert.equal((await call('/dashboard/staff', winner)).data.complaintStats.byStatus.Assigned, 1);
    assert.equal((await call('/dashboard/staff', winner)).data.recentComplaints[0].id, created.data.id);
    assert.equal((await call('/dashboard/staff', loser)).data.complaintStats.total, 0);
    assert.ok((await call(path, student)).data.assignedStaffName);
    const notification = (await call('/notifications', student)).data.items[0];
    assert.equal(notification.complaint, created.data.id);
    assert.equal(notification.title, 'Complaint Assigned');
    assert.equal((await call('/notifications/unread-count', student)).data.count, 1);
    assert.equal((await patchStaff(winner, { isActive: false })).status, 409);
    assert.equal((await patchStaff(winner, { specialization: String(alternate) })).status, 409);
    assert.equal((await patchStaff(winner, { fullName: 'Updated active staff' })).status, 200);
  });

  await t.test('retry a failed notification and serialize assignment against deactivation', async () => {
    const worker = unmatched;
    const fresh = (await call('/complaints', student, 'POST', { ...input, category: String(alternate) })).data;
    const secondPath = `/complaints/${fresh.id}`;
    assert.equal((await patchStaff(worker, { isActive: false })).status, 409);
    assert.equal((await patchStaff(worker, { specialization: null })).status, 409);
    const mock = t.mock.method(Notification, 'updateOne', async () => { throw new Error('Test notification interruption'); });
    try {
      const outcomes = await Promise.all([
        call(secondPath + '/assign', admin, 'PATCH', { staffId: String(worker) }),
        patchStaff(worker, { isActive: false }),
      ]);
      assert.deepEqual(outcomes.map(({ status }) => status), [200, 409]);
    } finally {
      mock.mock.restore();
    }
    const saved = await Complaint.findById(fresh.id);
    assert.equal(saved.statusHistory[1].notificationPending, true);
    assert.equal(await Notification.countDocuments({ complaint: fresh.id }), 0);
    await retryComplaintNotifications();
    const notice = await Notification.findOne({ complaint: fresh.id });
    assert.ok(notice);
    await call(`/notifications/${notice.id}/read`, student, 'PATCH');
    // Simulate the interval retrying after insertion but before the delivery flag was cleared.
    await Complaint.updateOne({ _id: fresh.id }, { $set: { 'statusHistory.1.notificationPending': true } });
    await Promise.all([retryComplaintNotifications(), retryComplaintNotifications()]);
    assert.equal(await Notification.countDocuments({ complaint: fresh.id }), 1);
    assert.equal((await Notification.findById(notice.id)).isRead, true);
    assert.equal((await Complaint.findById(fresh.id)).statusHistory[1].notificationPending, undefined);
    await call('/notifications/read-all', student, 'PATCH');
    assert.equal((await call('/notifications/unread-count', student)).data.count, 0);
    await Complaint.updateOne({ _id: fresh.id }, { $set: { status: 'In Progress' } });
    assert.equal((await patchStaff(worker, { isActive: false })).status, 409);
  });

  await t.test('tracking lifecycle, private evidence and retry-safe notifications', async () => {
    const createAssigned = async () => {
      const report = (await call('/complaints', student, 'POST', input)).data;
      const path = '/complaints/' + report.id;
      assert.equal((await call(path + '/assign', admin, 'PATCH', { staffId: String(staff) })).status, 200);
      return { path, id: report.id };
    };
    const report = await createAssigned();
    const path = report.path;
    const status = (value, user = staff) => call(path + '/status', user, 'PATCH', { status: value });
    const repairImage = path + '/images/repair';
    function upload(bytes = image, user = staff) {
      const form = new FormData();
      form.append('image', new Blob([bytes], { type: 'image/jpeg' }), 'repair.jpg');
      return call(path + '/repair-image', user, 'POST', form);
    }

    assert.equal((await status('Resolved')).status, 409);
    assert.equal((await status('Pending')).status, 400);
    assert.equal((await status('In Progress', student)).status, 403);
    assert.equal((await status('In Progress', admin)).status, 403);
    assert.equal((await status('In Progress', other)).status, 404);
    assert.equal((await status('In Progress', inactive)).status, 401);
    assert.equal((await upload()).status, 409);
    assert.deepEqual((await Promise.all([status('In Progress'), status('In Progress')]))
      .map((response) => response.status).sort(), [200, 409]);
    assert.equal((await upload(image, other)).status, 404);
    assert.equal((await upload(image, student)).status, 403);
    assert.equal((await upload(Buffer.from('invalid'))).status, 400);
    assert.equal((await upload(Buffer.alloc(5 * 1024 * 1024 + 1))).status, 413);
    assert.equal((await upload()).status, 200);
    const original = await readdir(repairsDirectory);
    assert.equal((await upload()).status, 200);
    const files = await readdir(repairsDirectory);
    assert.equal(files.length, 1);
    assert.notEqual(files[0], original[0]);
    for (const account of [student, staff, admin]) {
      const photo = await call(repairImage, account);
      assert.equal(photo.status, 200);
      assert.equal((await sharp(photo.data).metadata()).format, 'webp');
    }
    assert.equal((await call(repairImage, other)).status, 404);
    assert.equal((await call(path + '/history', other)).status, 404);
    assert.equal((await patchStaff(staff, { isActive: false })).status, 409);

    const noticeFailure = t.mock.method(Notification, 'updateOne', async () => { throw new Error('Test delivery failure'); });
    try {
      const results = await Promise.all([status('Resolved'), status('Resolved')]);
      assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
    } finally {
      noticeFailure.mock.restore();
    }
    const saved = await Complaint.findById(report.id);
    assert.equal(saved.status, 'Resolved');
    assert.ok(saved.resolvedAt);
    assert.equal(+saved.resolvedAt, +saved.statusHistory[3].createdAt);
    assert.equal(String(saved.statusHistory[2].actor), String(staff));
    assert.equal(String(saved.statusHistory[3].actor), String(staff));
    const history = (await call(path + '/history', student)).data;
    assert.deepEqual(history.map((event) => event.toStatus), ['Pending', 'Assigned', 'In Progress', 'Resolved']);
    assert.deepEqual(history.map((event) => event.createdAt), history.map((event) => event.createdAt).sort());
    assert.equal((await status('In Progress')).status, 409);
    assert.equal((await upload()).status, 409);
    assert.deepEqual(await readdir(repairsDirectory), files);
    assert.equal((await call(path, student, 'PATCH', { title: 'Closed report' })).status, 409);
    assert.equal((await call(path, admin, 'DELETE')).status, 409);
    assert.equal((await call(path, student)).data.hasRepairImage, true);
    assert.equal((await call('/dashboard/staff', staff)).data.complaintStats.byStatus.Resolved, 1);
    assert.equal((await call('/dashboard/student', student)).data.complaintStats.byStatus.Resolved, 1);
    assert.equal((await call('/dashboard/admin', admin)).data.recentComplaints[0].id, report.id);

    await retryComplaintNotifications();
    const notices = await Notification.find({ complaint: report.id }).sort({ createdAt: 1 });
    assert.deepEqual(notices.map((notice) => notice.title), ['Complaint Assigned', 'Maintenance Work Started', 'Complaint Resolved']);
    await call(`/notifications/${notices[2].id}/read`, student, 'PATCH');
    await Complaint.updateOne({ _id: report.id }, { $set: { 'statusHistory.3.notificationPending': true } });
    await retryComplaintNotifications();
    assert.equal(await Notification.countDocuments({ complaint: report.id }), 3);
    assert.equal((await Notification.findById(notices[2].id)).isRead, true);

    const noPhoto = await createAssigned();
    assert.equal((await call(noPhoto.path + '/status', staff, 'PATCH', { status: 'In Progress' })).status, 200);
    assert.equal((await call(noPhoto.path + '/status', staff, 'PATCH', { status: 'Resolved' })).status, 200);
    assert.equal((await call(noPhoto.path + '/images/repair', student)).status, 404);
  });

  await t.test('catalog management, stable QR lookup and historical references', async () => {
    const categoryName = `QR Catalog ${suffix}`;
    const code = `QR-${suffix}`.toUpperCase();
    const room = { locationCode: code, building: 'Campus Fixture', floor: 'Ground', room: suffix,
      displayName: 'QR fixture room' };
    assert.equal((await call('/admin/categories', student)).status, 403);
    assert.equal((await call('/admin/locations', staff)).status, 403);
    assert.equal((await call('/categories', student, 'POST', { name: categoryName })).status, 403);
    assert.equal((await call('/locations', staff, 'POST', room)).status, 403);
    const createdCategory = await call('/categories', admin, 'POST', { name: categoryName, description: 'Fixture' });
    assert.equal(createdCategory.status, 201);
    const newCategory = createdCategory.data.id;
    extraCategories.push(newCategory);
    const categoryPath = '/categories/' + newCategory;
    const createdLocation = await call('/locations', admin, 'POST', room);
    assert.equal(createdLocation.status, 201);
    const newLocation = createdLocation.data.id;
    extraLocations.push(newLocation);
    const locationPath = '/locations/' + newLocation;
    const qrPath = '/locations/code/' + code;

    assert.equal((await call('/categories', admin, 'POST', { name: `  qr   catalog ${suffix.toUpperCase()} ` })).status, 409);
    assert.equal((await call('/locations', admin, 'POST', { ...room, locationCode: code.toLowerCase(), room: 'Different' })).status, 409);
    assert.equal((await call('/locations', admin, 'POST', { ...room, locationCode: code + '-2' })).status, 409);
    assert.equal((await call(locationPath, admin, 'PATCH', { locationCode: 'REPLACEMENT' })).status, 400);
    assert.equal((await call(locationPath, admin, 'PATCH', { displayName: 'Renamed QR fixture' })).status, 200);
    assert.deepEqual((await call(qrPath.toLowerCase(), student)).data, { _id: newLocation, displayName: 'Renamed QR fixture' });
    assert.equal((await call('/locations/code/%21bad', student)).status, 400);
    assert.equal((await call('/locations/code/UNKNOWN-TEST-ROOM', student)).status, 404);
    assert.equal((await call(categoryPath, admin, 'PATCH', { name: categoryName + ' Updated' })).status, 200);
    assert.equal((await call(categoryPath, admin, 'PATCH', { isActive: false })).status, 200);
    assert.ok(!(await call('/categories', student)).data.some((item) => item._id === newCategory));
    assert.ok((await call('/admin/categories', admin)).data.some((item) => item._id === newCategory && !item.isActive));
    assert.equal((await patchStaff(inactive, { specialization: newCategory })).status, 400);
    assert.equal((await call(categoryPath, admin, 'PATCH', { isActive: true })).status, 200);
    assert.equal((await patchStaff(inactive, { specialization: newCategory })).status, 200);
    assert.equal((await call(categoryPath, admin, 'DELETE')).status, 409);

    const fresh = await call('/complaints', student, 'POST', { ...input, category: newCategory, location: newLocation });
    assert.equal(fresh.status, 201);
    assert.equal((await call(categoryPath, admin, 'PATCH', { isActive: false })).status, 409);
    assert.equal((await call(locationPath, admin, 'DELETE')).status, 409);
    assert.equal((await call(locationPath, admin, 'PATCH', { isActive: false })).status, 200);
    assert.equal((await call(qrPath, student)).status, 409);
    assert.ok(!(await call('/locations', student)).data.some((item) => item._id === newLocation));
    assert.equal((await call('/complaints', student, 'POST', { ...input, location: newLocation })).status, 400);
    const reportPath = '/complaints/' + fresh.data.id;
    assert.equal((await call(reportPath, student)).data.location.displayName, 'Renamed QR fixture');
    assert.equal((await call(reportPath, student, 'PATCH', { location: newLocation, title: 'Historical location retained' })).status, 200);
    assert.equal((await call(locationPath, admin, 'PATCH', { isActive: true })).status, 200);
    assert.equal((await call(qrPath, student)).status, 200);
    assert.equal((await call(reportPath, student, 'DELETE')).status, 200);
    assert.equal((await call(locationPath, admin, 'DELETE')).status, 200);
    assert.equal((await patchStaff(inactive, { specialization: null })).status, 200);
    assert.equal((await call(categoryPath, admin, 'DELETE')).status, 200);
  });
});
