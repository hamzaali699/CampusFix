import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createApp, frontendDirectory } from '../app.js';
import { readAuthConfig } from '../config/auth.js';
import { connectDatabase } from '../config/db.js';
import { hashPassword } from '../controllers/auth.js';
import { Complaint } from '../models/Complaint.js';
import { User } from '../models/User.js';

test('single-origin production frontend, API and private images', async (t) => {
  const origin = 'https://campusfix.example.test';
  const secret = randomBytes(36).toString('hex');
  const password = randomBytes(18).toString('hex');
  const tag = randomBytes(3).toString('hex');
  const config = { NODE_ENV: 'production', JWT_SECRET: secret, CLIENT_URL: origin };
  for (const invalid of ['http://localhost', origin + '/report', origin + '?location=123']) {
    assert.throws(() => readAuthConfig({ ...config, CLIENT_URL: invalid }), /HTTPS origin/);
  }
  const index = await readFile(join(frontendDirectory, 'index.html'), 'utf8');
  const directory = await mkdtemp(join(tmpdir(), 'campusfix-production-'));
  const roles = ['student', 'staff', 'admin'];
  const users = roles.map((role) => ({
    _id: new mongoose.Types.ObjectId(), role, fullName: 'Production Test',
    email: `${role}-${tag}@example.test`,
    ...(role === 'student' && { studentId: `P7-${tag}` }),
    ...(role === 'staff' && { staffId: `P7-${tag}` }),
  }));
  const complaintId = new mongoose.Types.ObjectId();
  t.after(async () => {
    try {
      if (mongoose.connection.name === 'campusfix_test') {
        await Complaint.deleteOne({ _id: complaintId });
        await User.deleteMany({ _id: { $in: users.map((user) => user._id) } });
      }
    } finally {
      await mongoose.disconnect();
      if (process.env.CAMPUSFIX_KEEP_TEST_DIRECTORIES !== '1') {
        await rm(directory, { recursive: true, force: true });
      }
    }
  });
  await connectDatabase('mongodb://127.0.0.1:27017/campusfix_test');
  assert.equal(mongoose.connection.name, 'campusfix_test');
  const passwordHash = await hashPassword(password);
  await User.insertMany(users.map((user) => ({ ...user, passwordHash })));
  const filename = randomUUID() + '.webp';
  const photo = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#2563eb' } }).webp().toBuffer();
  await writeFile(join(directory, filename), photo);
  await Complaint.create({
    _id: complaintId, complaintId: `CF-2099-${tag.toUpperCase()}`,
    student: users[0]._id, title: 'Production test', description: 'Isolated fixture.',
    category: new mongoose.Types.ObjectId(), location: new mongoose.Types.ObjectId(),
    complaintImage: { filename, size: photo.length }, afterRepairImage: { filename, size: photo.length },
    statusHistory: [{ toStatus: 'Pending', actor: users[0]._id }],
  });
  const server = createApp(readAuthConfig(config), {
    trustProxy: true, uploadsDirectory: directory, repairsDirectory: directory,
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  for (const path of ['/', '/about', '/student/complaints', '/report?location=BLDG-01']) {
    const response = await fetch(base + path, { headers: { Accept: 'text/html' } });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), index);
    assert.match(response.headers.get('content-security-policy'), /img-src 'self' data: blob:/);
  }
  const asset = index.match(/src="(\/assets\/[^"]+)"/)[1];
  assert.equal((await fetch(base + asset)).status, 200);
  for (const name of await readdir(join(frontendDirectory, 'assets'))) {
    const contents = await readFile(join(frontendDirectory, 'assets', name), 'utf8');
    assert.equal(/JWT_SECRET|MONGO_URI|mongodb(?:\+srv)?:\/\//.test(contents), false);
  }
  assert.equal((await (await fetch(base + '/api/health')).json()).data.database, 'connected');
  for (const path of ['/api', '/api/missing', '/assets/missing.js', `/uploads/complaints/${filename}`,
    `/backend/uploads/repairs/${filename}`]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type'), /application\/json/);
  }
  function login(role, requestOrigin = origin, qr = false, forwardedFor = '203.0.113.7') {
    return fetch(base + '/api/auth/' + (qr ? 'qr-login' : 'login'), {
      method: 'POST', headers: { Origin: requestOrigin, 'Content-Type': 'application/json',
        'X-Forwarded-For': forwardedFor, 'X-Forwarded-Proto': 'https' },
      body: JSON.stringify({ email: users[roles.indexOf(role)].email, password }),
    });
  }
  assert.equal((await login('student', 'https://other.example.test')).status, 403);
  const cookies = {};
  for (const role of roles) {
    const response = await login(role);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('ratelimit'));
    const cookie = response.headers.get('set-cookie');
    for (const attribute of ['Secure', 'HttpOnly', 'SameSite=Lax']) assert.ok(cookie.split('; ').includes(attribute));
    cookies[role] = cookie.split(';')[0];
    assert.equal((await (await fetch(base + '/api/auth/me', { headers: { Cookie: cookies[role] } })).json()).data.role, role);
  }
  assert.equal((await fetch(base + '/api/dashboard/admin', { headers: { Cookie: cookies.student } })).status, 403);
  assert.equal((await login('student', origin, true)).status, 200);
  for (const role of ['admin', 'staff']) {
    const response = await login(role, origin, true);
    assert.equal(response.status, 403);
    assert.match(response.headers.get('set-cookie'), /^campusfix_session=;/);
  }
  for (const type of ['complaint', 'repair']) {
    const url = base + `/api/complaints/${complaintId}/images/${type}`;
    assert.equal((await fetch(url)).status, 401);
    assert.ok([403, 404].includes((await fetch(url, { headers: { Cookie: cookies.staff } })).status));
    const authorized = await fetch(url, { headers: { Cookie: cookies.student } });
    assert.equal(authorized.status, 200);
    assert.deepEqual(Buffer.from(await authorized.arrayBuffer()), photo);
  }
  function invalidLogin(forwardedFor) {
    return fetch(base + '/api/auth/login', { method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Forwarded-For': forwardedFor },
      body: '{}',
    });
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    assert.equal((await invalidLogin('203.0.113.20')).status, 400);
  }
  assert.equal((await invalidLogin('192.0.2.99, 203.0.113.20')).status, 429);
  assert.equal((await invalidLogin('203.0.113.21')).status, 400);
});
