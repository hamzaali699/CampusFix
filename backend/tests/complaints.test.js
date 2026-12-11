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
import { User } from '../models/User.js';

test('Module 2 complaint lifecycle, permissions, and images', async (t) => {
  const secret = randomBytes(36).toString('hex');
  const stamp = randomBytes(6).toString('hex');
  const id = () => new mongoose.Types.ObjectId();
  const [student, other, admin, staff, category, inactiveCategory, location, inactiveLocation] = Array.from({ length: 8 }, id);
  const directory = await mkdtemp(join(tmpdir(), 'campusfix-complaints-'));
  await connectDatabase('mongodb://127.0.0.1:27017/campusfix_test');
  t.after(async () => {
    try {
      assert.equal(mongoose.connection.name, 'campusfix_test');
      await Complaint.deleteMany({ student: { $in: [student, other] } });
      await Category.deleteMany({ _id: { $in: [category, inactiveCategory] } });
      await Location.deleteMany({ _id: { $in: [location, inactiveLocation] } });
      await User.deleteMany({ _id: { $in: [student, other, admin, staff] } });
    } finally {
      await mongoose.disconnect();
      // Remove only this test's private upload directory.
      if (process.env.CAMPUSFIX_KEEP_TEST_DIRECTORIES !== '1') {
        await rm(directory, { recursive: true, force: true });
      }
    }
  });
  await Promise.all([User.init(), Category.init(), Location.init(), Complaint.init()]);
  const passwordHash = await hashPassword(randomBytes(18).toString('hex'));
  await User.insertMany([student, other, admin, staff].map((_id, i) => ({
    _id, fullName: `Complaint Tester ${i}`, email: `m2-${i}-${stamp}@example.test`, passwordHash,
    role: ['student', 'student', 'admin', 'staff'][i],
    ...(i < 2 ? { studentId: `M2-${i}-${stamp}` } : i === 3 ? { staffId: `M2-${stamp}` } : {}),
  })));
  await Category.insertMany([category, inactiveCategory].map((_id, i) => ({
    _id, name: `Category ${i}`, normalizedName: `${stamp}-${i}`, isActive: i === 0,
  })));
  await Location.insertMany([location, inactiveLocation].map((_id, i) => ({
    _id, building: 'Fixture building', room: String(i), locationCode: `M2-${stamp}-${i}`,
    displayName: `Fixture location ${i}`, normalizedKey: `${stamp}-${i}`, isActive: i === 0,
  })));

  const origin = 'http://localhost:5173';
  const server = createApp(readAuthConfig({ JWT_SECRET: secret, CLIENT_URL: origin }), { uploadsDirectory: directory })
    .listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;

  async function request(path, account, method = 'GET', payload) {
    const headers = { Origin: origin };
    if (account) {
      const token = jwt.sign({ version: 0 }, secret, {
        subject: String(account), issuer: 'campusfix', audience: 'campusfix-web', expiresIn: '5m',
      });
      headers.Cookie = `campusfix_session=${token}`;
    }
    let body = payload;
    if (payload && !(payload instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(payload);
    }
    const response = await fetch(base + path, { method, headers, body });
    const data = response.headers.get('content-type')?.includes('application/json') ? (await response.json()).data
      : Buffer.from(await response.arrayBuffer());
    return { status: response.status, data, headers: response.headers };
  }

  const jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#123abc' } }).jpeg().toBuffer();
  const png = await sharp(jpeg).png().toBuffer();
  const webp = await sharp(jpeg).webp().toBuffer();
  const input = { title: ' Broken lamp ', description: 'The lamp is out.', category: String(category), location: String(location) };
  function multipart(fields, buffer, type = 'image/jpeg', filename = 'photo.jpg') {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    form.append('image', new Blob([buffer], { type }), filename);
    return form;
  }

  let plain;
  let photo;
  let adminStartCount;
  await t.test('catalogs, validation, submissions and initial status history', async () => {
    adminStartCount = (await request('/dashboard/admin', admin)).data.complaintStats.total;
    assert.equal((await request('/categories')).status, 401);
    const categories = (await request('/categories', student)).data;
    const locations = (await request('/locations', student)).data;
    assert.ok(categories.some((item) => item._id === String(category)));
    assert.ok(!categories.some((item) => item._id === String(inactiveCategory)));
    assert.ok(locations.some((item) => item._id === String(location)));
    assert.ok(!locations.some((item) => item._id === String(inactiveLocation)));

    for (const fields of [
      { title: '' }, { description: '' }, { category: 'invalid' }, { location: 'invalid' }, { category: String(id()) },
      { location: String(id()) }, { category: String(inactiveCategory) }, { location: String(inactiveLocation) }, { status: 'Resolved' },
    ]) assert.equal((await request('/complaints', student, 'POST', { ...input, ...fields })).status, 400);
    assert.equal((await request('/complaints', staff, 'POST', input)).status, 403);
    assert.equal((await request('/complaints', student, 'POST', multipart(input, Buffer.from('not an image')))).status, 400);
    assert.equal((await request('/complaints', student, 'POST', multipart(input, jpeg, 'image/png', 'different.png'))).status, 400);
    assert.equal((await request('/complaints', student, 'POST', multipart(input, Buffer.alloc(5 * 1024 * 1024 + 1)))).status, 413);
    assert.equal((await request('/complaints', student, 'POST', multipart({ ...input, location: 'invalid' }, jpeg))).status, 400);
    assert.deepEqual(await readdir(directory), []);

    const collision = t.mock.method(Complaint, 'create', async () => {
      throw Object.assign(new Error('Fixture ID collision'), { code: 11000, keyPattern: { complaintId: 1 } });
    });
    try {
      assert.equal((await request('/complaints', student, 'POST', multipart(input, jpeg))).status, 503);
      assert.equal(collision.mock.callCount(), 5);
      assert.deepEqual(await readdir(directory), []);
    } finally {
      collision.mock.restore();
    }

    const one = await request('/complaints', student, 'POST', input);
    const two = await request('/complaints', student, 'POST', multipart(input, jpeg));
    assert.equal(one.status, 201);
    assert.equal(two.status, 201);
    plain = one.data;
    photo = two.data;
    assert.match(plain.complaintId, /^CF-\d{4}-[A-F0-9]{6}$/);
    assert.notEqual(plain.complaintId, photo.complaintId);
    const doc = await Complaint.findById(photo.id);
    assert.equal(doc.status, 'Pending');
    assert.equal(doc.statusHistory.length, 1);
    assert.equal(doc.statusHistory[0].toStatus, 'Pending');
    assert.equal(String(doc.statusHistory[0].actor), String(student));
    assert.equal((await request('/complaints/' + plain.id, student)).data.hasImage, false);
    assert.equal((await readdir(directory)).length, 1);
  });

  await t.test('ownership, admin management, dashboards and private photo cleanup', async () => {
    const path = '/complaints/' + photo.id;
    const image = path + '/images/complaint';
    const owner = await request(image, student);
    assert.equal(owner.status, 200);
    assert.equal(owner.headers.get('content-type'), 'image/webp');
    assert.equal(owner.headers.get('cache-control'), 'no-store');
    assert.equal((await sharp(owner.data).metadata()).format, 'webp');
    assert.equal((await request(image)).status, 401);
    assert.equal((await request(image, other)).status, 404);
    assert.equal((await request(image, staff)).status, 404);
    assert.equal((await request(image, admin)).status, 200);
    assert.equal((await request(path, other)).status, 404);
    assert.equal((await request(path, admin)).data.student.studentId, `M2-0-${stamp}`);
    assert.equal((await request('/complaints', other)).data.total, 0);
    assert.equal((await request('/complaints', staff)).data.total, 0);
    assert.equal((await request('/complaints', student)).data.total, 2);
    assert.equal((await request('/dashboard/student', student)).data.complaintStats.byStatus.Pending, 2);
    assert.equal((await request('/dashboard/student', other)).data.complaintStats.total, 0);
    assert.equal((await request('/dashboard/admin', admin)).data.complaintStats.total, adminStartCount + 2);
    assert.equal((await request('/dashboard/student', student)).data.recentComplaints.length, 2);
    assert.equal((await request(path, other, 'PATCH', { title: 'Other' })).status, 404);
    assert.equal((await request(path, other, 'DELETE')).status, 404);
    assert.equal((await request(path, staff, 'PATCH', { title: 'Staff' })).status, 403);
    for (const field of ['student', 'complaintId', 'status', 'statusHistory', 'assignedStaff']) {
      assert.equal((await request(path, student, 'PATCH', { [field]: 'forbidden' })).status, 400);
    }
    const [originalFile] = await readdir(directory);
    for (const account of [student, admin]) {
      const editWithoutPhoto = new FormData();
      editWithoutPhoto.set('description', 'Edited without a replacement photograph.');
      assert.equal((await request(path, account, 'PATCH', editWithoutPhoto)).status, 200);
      assert.deepEqual(await readdir(directory), [originalFile]);
      assert.equal((await request(path, account)).data.hasImage, true);
      assert.deepEqual((await request(image, account)).data, owner.data);
    }
    assert.equal((await request(path, student, 'PATCH', multipart({ title: 'Updated lamp' }, png, 'image/png', 'photo.png'))).status, 200);
    assert.equal((await request(path, admin, 'PATCH', multipart({ description: 'Administrator correction' }, webp, 'image/webp', 'photo.webp'))).status, 200);
    assert.equal((await request(path, student)).data.title, 'Updated lamp');
    assert.equal((await request(path, student)).data.description, 'Administrator correction');
    const files = await readdir(directory);
    assert.equal(files.length, 1);
    assert.notEqual(files[0], originalFile);

    const update = Complaint.findOneAndUpdate;
    const concurrentAssignment = t.mock.method(Complaint, 'findOneAndUpdate', async function (...args) {
      await Complaint.updateOne({ _id: photo.id }, { $set: { status: 'Assigned' } });
      return update.apply(this, args);
    });
    try {
      assert.equal((await request(path, student, 'PATCH', multipart({ title: 'Stale edit' }, jpeg))).status, 409);
      assert.deepEqual(await readdir(directory), files);
      assert.equal((await Complaint.findById(photo.id)).title, 'Updated lamp');
    } finally {
      concurrentAssignment.mock.restore();
      await Complaint.updateOne({ _id: photo.id }, { $set: { status: 'Pending' } });
    }

    for (const status of ['Assigned', 'In Progress', 'Resolved']) {
      await Complaint.updateOne({ _id: plain.id }, { $set: { status } });
      const locked = '/complaints/' + plain.id;
      assert.equal((await request(locked, student, 'PATCH', { title: 'Locked' })).status, 409);
      assert.equal((await request(locked, admin, 'DELETE')).status, 409);
      assert.equal((await request(locked, student, 'DELETE')).status, 409);
    }
    assert.equal((await request(path, admin, 'DELETE')).status, 200);
    assert.deepEqual(await readdir(directory), []);
    assert.equal((await request(path, student)).status, 404);
    const extra = await request('/complaints', student, 'POST', input);
    assert.equal((await request('/complaints/' + extra.data.id, student, 'DELETE')).status, 200);
  });
});
