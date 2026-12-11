import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../app.js';
import { readAuthConfig } from '../config/auth.js';
import { connectDatabase } from '../config/db.js';
import { hashPassword } from '../controllers/auth.js';
import { Category } from '../models/Category.js';
import { Complaint } from '../models/Complaint.js';
import { Feedback } from '../models/Feedback.js';
import { Location } from '../models/Location.js';
import { User } from '../models/User.js';

test('Module 7 validates one immutable rating for each owned resolved complaint', async (t) => {
  const objectId = () => new mongoose.Types.ObjectId();
  const [student, another, staff, admin, category, location] = Array.from({ length: 6 }, objectId);
  const users = [student, another, staff, admin];
  const stamp = randomBytes(6).toString('hex');
  const secret = randomBytes(36).toString('hex');
  const origin = 'http://localhost:5173';
  const ids = Array.from({ length: 5 }, objectId);

  await connectDatabase('mongodb://127.0.0.1:27017/campusfix_test');
  t.after(async () => {
    try {
      assert.equal(mongoose.connection.name, 'campusfix_test');
      await Feedback.deleteMany({ complaint: { $in: ids } });
      await Complaint.deleteMany({ _id: { $in: ids } });
      await User.deleteMany({ _id: { $in: users } });
      await Category.deleteOne({ _id: category });
      await Location.deleteOne({ _id: location });
    } finally {
      await mongoose.disconnect();
    }
  });

  await Promise.all([User.init(), Complaint.init(), Category.init(), Location.init(), Feedback.init()]);
  const passwordHash = await hashPassword(randomBytes(18).toString('hex'));
  await User.insertMany(users.map((_id, i) => ({
    _id, fullName: `Feedback Fixture ${i}`, role: ['student', 'student', 'staff', 'admin'][i],
    email: `f7-${stamp}-${i}@example.test`, passwordHash,
    ...(i < 2 ? { studentId: `F7-${stamp}-${i}` } : i === 2 ? { staffId: `F7-${stamp}` } : {}),
  })));
  await Category.create({ _id: category, name: 'Fixture Feedback Category', normalizedName: `feedback-${stamp}` });
  await Location.create({ _id: location, locationCode: 'F7-' + stamp, building: 'Fixture Building', room: 'Feedback Room',
    displayName: 'Feedback Room', normalizedKey: `feedback-${stamp}` });
  const records = await Complaint.insertMany(ids.map((_id, i) => ({
    _id, complaintId: 'CF-2026-' + randomBytes(3).toString('hex').toUpperCase(),
    title: i === 0 ? `Resolved projector [HD] ${stamp}` : `Feedback Fixture ${i} ${stamp}`,
    description: 'Test complaint', student, category, location, assignedStaff: staff,
    status: ['Resolved', 'Resolved', 'Pending', 'Assigned', 'In Progress'][i],
    statusHistory: [{ toStatus: 'Pending', actor: student }],
  })));

  const server = createApp(readAuthConfig({ JWT_SECRET: secret, CLIENT_URL: origin })).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');

  async function call(path, user, method = 'GET', body) {
    const headers = { Origin: origin };
    if (user) {
      const token = jwt.sign({ version: 0 }, secret, { issuer: 'campusfix', audience: 'campusfix-web',
        subject: String(user), expiresIn: '5m' });
      headers.Cookie = `campusfix_session=${token}`;
    }
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: response.status, data: (await response.json()).data };
  }
  const path = (index) => `/complaints/${ids[index]}/feedback`;
  const baseline = (await call('/admin/feedback', admin)).data.stats;

  assert.equal((await call(path(0), student)).data, null);
  assert.equal((await call(path(0), null, 'POST', { rating: 5 })).status, 401);
  for (const role of [admin, staff]) assert.equal((await call(path(0), role, 'POST', { rating: 5 })).status, 403);
  assert.equal((await call(path(0), another, 'POST', { rating: 5 })).status, 404);
  for (const body of [{}, { rating: 0 }, { rating: 6 }, { rating: 2.5 }, { rating: '5' }, { rating: 5, comment: 'x'.repeat(501) },
    { rating: 5, comment: null }, { rating: 5, student: String(another) }]) {
    assert.equal((await call(path(0), student, 'POST', body)).status, 400);
  }
  for (const index of [2, 3, 4]) assert.equal((await call(path(index), student, 'POST', { rating: 5 })).status, 409);
  assert.equal((await call('/complaints/invalid/feedback', student, 'POST', { rating: 5 })).status, 404);

  const simultaneous = await Promise.all([1, 2].map(() => call(path(0), student, 'POST', { rating: 5, comment: '  Great repair.  ' })));
  assert.deepEqual(simultaneous.map((result) => result.status).sort(), [201, 409]);
  assert.equal((await call(path(0), student, 'POST', { rating: 4 })).status, 409);
  assert.equal((await call(path(1), student, 'POST', { rating: 3 })).status, 201);
  assert.equal((await call(path(1), student)).data.comment, '');
  assert.equal((await call(path(0), student)).data.comment, 'Great repair.');
  assert.equal((await call(path(0), admin)).data.rating, 5);
  assert.equal((await call(path(0), staff)).status, 403);
  assert.equal((await call(path(0), another)).status, 404);
  assert.equal((await call(path(0), student, 'PATCH', { rating: 1 })).status, 404);
  assert.equal((await call(path(0), admin, 'DELETE')).status, 404);
  const unchanged = await Complaint.findById(ids[0]);
  assert.equal(unchanged.status, 'Resolved');
  assert.deepEqual(unchanged.statusHistory.map((entry) => entry.toObject()), records[0].statusHistory.map((entry) => entry.toObject()));
  assert.equal(await Feedback.countDocuments({ complaint: ids[0] }), 1);
  assert.ok((await call('/complaints?search=projector', student)).data.items.some((item) => item.feedbackSubmitted));

  assert.equal((await call('/admin/feedback', student)).status, 403);
  assert.equal((await call('/admin/feedback', staff)).status, 403);
  for (const query of ['rating=6', 'rating=2.5', 'page=0', 'category=anything', 'search=x&search=y', 'rating%5B%24ne%5D=5']) {
    assert.equal((await call('/admin/feedback?' + query, admin)).status, 400);
  }
  const combined = new URLSearchParams({ search: '  PROJECTOR [HD] ', rating: '5', category: String(category) });
  const list = (await call('/admin/feedback?' + combined, admin)).data;
  const stats = list.stats;
  assert.equal(list.total, 1);
  assert.equal(list.items[0].complaint.complaintId, records[0].complaintId);
  assert.equal(list.items[0].complaint.assignedStaff.fullName, 'Feedback Fixture 2');
  assert.equal(list.items[0].complaint.location.displayName, 'Feedback Room');
  assert.equal(list.items[0].student.fullName, 'Feedback Fixture 0');
  assert.equal(stats.total, baseline.total + 2);
  assert.equal(stats.distribution[5], baseline.distribution[5] + 1);
  assert.equal(stats.distribution[3], baseline.distribution[3] + 1);
  assert.equal(stats.average, ((baseline.average ?? 0) * baseline.total + 8) / stats.total);
  assert.equal((await call('/admin/feedback?search=' + records[0].complaintId, admin)).data.total, 1);
  assert.equal((await call('/admin/feedback?search=no-such-complaint-fixture', admin)).data.total, 0);
});
