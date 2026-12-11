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
import { User } from '../models/User.js';
import { Notification } from '../models/Notification.js';
import { notifyStudent } from '../services/notifications.js';

test('Module 1 profile and private notifications', async (t) => {
  const suffix = randomBytes(6).toString('hex');
  const ids = ['student', 'student', 'staff'].map(() => new mongoose.Types.ObjectId());
  const secret = randomBytes(40).toString('hex');
  const origin = 'http://localhost:5173';
  const uri = 'mongodb://127.0.0.1:27017/campusfix_test';
  await connectDatabase(uri);
  t.after(async () => {
    try {
      assert.equal(mongoose.connection.name, 'campusfix_test');
      await Notification.deleteMany({ recipient: { $in: ids } });
      await User.deleteMany({ _id: { $in: ids } });
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([User.init(), Notification.init()]);
  const passwordHash = await hashPassword(randomBytes(18).toString('hex'));
  await User.insertMany(ids.map((_id, index) => ({
    _id, fullName: `Test account ${index}`, email: `module-one-${index}-${suffix}@example.test`,
    passwordHash, role: index === 2 ? 'staff' : 'student',
    ...(index === 2 ? { staffId: `M1-${suffix}` } : { studentId: `M1-${index}-${suffix}` }),
  })));

  function cookie(id) {
    const token = jwt.sign({ version: 0 }, secret, {
      subject: String(id), issuer: 'campusfix', audience: 'campusfix-web', expiresIn: '5m',
    });
    return `campusfix_session=${token}`;
  }

  const server = createApp(readAuthConfig({ JWT_SECRET: secret, CLIENT_URL: origin })).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, account, body, method = 'GET') {
    const response = await fetch(base + path, {
      method,
      headers: { Origin: origin, 'Content-Type': 'application/json', ...(account && { Cookie: cookie(account) }) },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, data: (await response.json()).data };
  }

  await t.test('only the current student can update a valid full name', async () => {
    const path = '/users/profile';
    const before = await request(path, ids[0]);
    assert.equal(before.status, 200);
    assert.equal(before.data.id, String(ids[0]));
    assert.equal(before.data.role, 'student');
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, ids[2], { fullName: 'Staff attempt' }, 'PATCH')).status, 403);

    for (const body of [
      {}, { fullName: '   ' }, { fullName: 'a'.repeat(101) },
      { fullName: 'Valid', email: 'other@example.test' }, { fullName: 'Valid', role: 'admin' },
      { fullName: 'Valid', studentId: 'other' }, { fullName: 'Valid', id: String(ids[1]) },
    ]) assert.equal((await request(path, ids[0], body, 'PATCH')).status, 400);

    const after = await request(path, ids[0], { fullName: '  Updated Student  ' }, 'PATCH');
    assert.equal(after.status, 200);
    assert.deepEqual(after.data, { ...before.data, fullName: 'Updated Student' });
    assert.equal((await User.findById(ids[0])).fullName, 'Updated Student');
    assert.equal((await User.findById(ids[1])).fullName, 'Test account 1');
    assert.equal((await request('/auth/me', ids[0])).data.fullName, 'Updated Student');
  });

  await t.test('notification list, count and read actions are scoped and event delivery is idempotent', async () => {
    const first = {
      recipient: ids[0], complaint: new mongoose.Types.ObjectId(), title: 'Assigned', message: 'Test notice',
      type: 'assigned', eventKey: `${suffix}:assigned`,
    };
    await Promise.all([notifyStudent(first), notifyStudent(first), notifyStudent(first)]);
    await notifyStudent({ ...first, eventKey: `${suffix}:started`, title: 'Started', type: 'started' });
    await notifyStudent({ ...first, eventKey: `${suffix}:other`, recipient: ids[1] });

    const path = '/notifications';
    const count = (account) => request(path + '/unread-count', account);
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, ids[2])).status, 403);
    assert.equal((await count(ids[0])).data.count, 2);
    assert.equal((await count(ids[1])).data.count, 1);
    assert.equal((await request(path + '?limit=0', ids[0])).status, 400);
    const own = await request(path + '?limit=1', ids[0]);
    assert.equal(own.data.items.length, 1);
    assert.equal(own.data.total, 2);
    const other = (await request(path, ids[1])).data.items[0];
    assert.ok(other._id);
    assert.equal((await request(`${path}/${other._id}/read`, ids[0], {}, 'PATCH')).status, 404);
    assert.equal((await request(`${path}/invalid/read`, ids[0], {}, 'PATCH')).status, 404);
    const item = await Notification.findOne({ eventKey: first.eventKey });
    assert.equal((await Notification.countDocuments({ eventKey: first.eventKey })), 1);
    assert.equal((await request(`${path}/${item.id}/read`, ids[0], {}, 'PATCH')).status, 200);
    assert.equal((await request(`${path}/${item.id}/read`, ids[0], {}, 'PATCH')).status, 200);
    const readItem = await Notification.findById(item.id);
    await notifyStudent({ ...first, title: 'Replay must not replace title' });
    const replayed = await Notification.findById(item.id);
    assert.equal(replayed.isRead, true);
    assert.equal(replayed.title, first.title);
    assert.equal(+replayed.updatedAt, +readItem.updatedAt);
    assert.equal((await count(ids[0])).data.count, 1);
    assert.equal((await request(path + '/read-all', ids[2], {}, 'PATCH')).status, 403);
    assert.equal((await request(path + '/read-all', ids[0], {}, 'PATCH')).status, 200);
    assert.equal((await count(ids[0])).data.count, 0);
    assert.equal((await count(ids[1])).data.count, 1);
  });
});
