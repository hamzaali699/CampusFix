import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import mongoose from 'mongoose';
import sharp from 'sharp';
import jwt from 'jsonwebtoken';
import { createServerlessConnection } from '../config/db.js';
import { createServerlessHandler } from '../serverless.js';
import { Category } from '../models/Category.js';
import { Complaint } from '../models/Complaint.js';
import { Location } from '../models/Location.js';
import { User } from '../models/User.js';
import { Notification } from '../models/Notification.js';
import { coordinatedWrite } from '../services/staffEligibility.js';
import { imageBucketName } from '../services/imageStorage.js';
import { manageIndexes } from '../services/databaseIndexes.js';
import { startTestReplica } from '../testSupport/testReplica.js';

const uri = 'mongodb://127.0.0.1:27017/campusfix_test';
const origin = 'https://campusfix.example.test';
const root = fileURLToPath(new URL('../../', import.meta.url));

test('importing the Vercel entry point does not start a listener, timers or signal handlers', async () => {
  await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { Server } from 'node:net';
    const signals = ['SIGINT', 'SIGTERM'];
    const before = signals.map((event) => process.listenerCount(event));
    Server.prototype.listen = () => { throw Error('Unexpected listener'); };
    globalThis.setInterval = () => { throw Error('Unexpected timer'); };
    const handler = (await import('./api/index.mjs')).default;
    assert.equal(typeof handler, 'function');
    assert.deepEqual(signals.map((event) => process.listenerCount(event)), before);
  `], { cwd: root, timeout: 10000 });
});

test('concurrent requests share connection attempts and retry a failed initialization', async () => {
  let attempts = 0;
  const connect = createServerlessConnection(uri, async (input, options) => {
    assert.equal(input, uri);
    assert.equal(options.maxPoolSize, 5);
    assert.equal(options.minPoolSize, 0);
    assert.equal(options.autoIndex, false);
    assert.equal(options.autoCreate, false);
    if (++attempts === 1) throw new Error('Simulated connection failure');
  });
  const failed = connect();
  assert.equal(connect(), failed);
  await assert.rejects(failed, /Simulated connection failure/);
  const recovered = connect();
  assert.equal(connect(), recovered);
  await recovered;
  assert.equal(connect(), recovered);
  assert.equal(attempts, 2);
});

async function listen(t, handler) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('unavailable hosted configuration and failed connections return sanitized 503 responses', async (t) => {
  const env = { NODE_ENV: 'production', CLIENT_URL: origin, JWT_SECRET: randomBytes(40).toString('hex') };
  const missing = await listen(t, createServerlessHandler(env));
  // Unsupported URI scheme fails during parsing before any network connection.
  const invalid = await listen(t, createServerlessHandler({ ...env, MONGO_URI: 'invalid-test-uri' }));
  for (const [url, expected] of [
    [missing + '/api/health', { success: false, message: 'Service unavailable' }],
    [invalid + '/api/auth/me', { success: false, message: 'Database unavailable' }],
    [invalid + '/api/health', { success: false, message: 'Database unavailable', data: { database: 'unavailable' } }],
  ]) {
    const response = await fetch(url);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), expected);
  }
  await mongoose.disconnect();
});

test('serverless HTTP preserves API paths, cookies, role checks and private GridFS images', async (t) => {
  const replica = await startTestReplica();
  const tag = randomBytes(6).toString('hex');
  const email = `serverless-${tag}@example.test`;
  const password = randomBytes(18).toString('hex');
  const category = new mongoose.Types.ObjectId();
  const location = new mongoose.Types.ObjectId();
  const secret = randomBytes(40).toString('hex');
  const env = { NODE_ENV: 'production', CLIENT_URL: origin, JWT_SECRET: secret, MONGO_URI: replica.uri };
  const base = await listen(t, createServerlessHandler(env));
  const replicaApp = await listen(t, createServerlessHandler(env));
  t.after(async () => {
    try {
      if (mongoose.connection.name === 'campusfix_test') {
        for await (const complaint of Complaint.find({ category }).cursor()) {
          await complaint.deleteOne();
          const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: imageBucketName });
          for (const image of [complaint.complaintImage, complaint.afterRepairImage]) {
            if (image?.fileId) await bucket.delete(image.fileId);
          }
        }
        await User.deleteOne({ email });
        await Category.deleteOne({ _id: category });
        await Location.deleteOne({ _id: location });
      }
    } finally {
      await mongoose.disconnect();
      await replica.stop();
    }
  });
  const api = (path, options) => fetch(base + '/api' + path, options);
  const [health, repeated] = await Promise.all([api('/health'), api('/health')]);
  assert.equal(health.status, 200);
  assert.equal((await repeated.json()).data.database, 'connected');
  assert.equal(mongoose.connection.name, 'campusfix_test');
  assert.equal(mongoose.connection.getClient().options.maxPoolSize, 5);
  await assert.rejects(manageIndexes(mongoose.connection.db), /Missing index/);
  assert.equal((await api('/auth/logout', { method: 'POST', headers: { Origin: origin } })).status, 503);
  await manageIndexes(mongoose.connection.db, true);
  await manageIndexes(mongoose.connection.db, true);
  // The first instance briefly remembers the failed readiness check.
  const writeBase = replicaApp + '/api';
  const unknown = await api('/missing?marker=stage-c', { headers: { Accept: 'text/html' } });
  assert.equal(unknown.status, 404);
  assert.deepEqual(await unknown.json(), { success: false, message: 'Route not found' });
  assert.equal((await fetch(base + '/', { headers: { Accept: 'text/html' } })).status, 404);

  await Category.create({ _id: category, name: 'Serverless test ' + tag, normalizedName: tag });
  await Location.create({ _id: location, building: 'Test', room: tag, displayName: tag, normalizedKey: tag, locationCode: tag });
  const registration = JSON.stringify({ email, fullName: 'Serverless Test Student', studentId: 'SC-' + tag, password, confirmPassword: password });
  const request = (path, body, requestOrigin) => fetch(writeBase + path, {
    method: 'POST', headers: { Origin: requestOrigin, 'Content-Type': 'application/json' }, body,
  });
  assert.equal((await request('/auth/register', registration, 'https://other.example.test')).status, 403);
  assert.equal((await request('/auth/register', registration, origin)).status, 201);
  const login = await request('/auth/login', JSON.stringify({ email, password }), origin);
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax']) assert.ok(setCookie.split('; ').includes(flag));
  const headers = { Cookie: setCookie.split(';')[0] };
  assert.equal((await api('/dashboard/admin', { headers })).status, 403);
  assert.equal((await api('/complaints?page=invalid', { headers })).status, 400);

  const jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#123abc' } }).jpeg().toBuffer();
  const form = new FormData();
  for (const [key, value] of Object.entries({
    title: 'Serverless photo test', description: 'Isolated GridFS fixture', category: String(category), location: String(location),
  })) form.set(key, value);
  form.set('image', new Blob([jpeg], { type: 'image/jpeg' }), 'fixture.jpg');
  const created = await fetch(writeBase + '/complaints', { method: 'POST', headers: { ...headers, Origin: origin }, body: form });
  assert.equal(created.status, 201);
  const { id } = (await created.json()).data;
  const image = '/complaints/' + id + '/images/complaint';
  assert.ok((await Complaint.findById(id)).complaintImage.fileId);
  assert.equal((await api(image)).status, 401);
  const photo = await api(image, { headers });
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('cache-control'), 'no-store');
  assert.equal((await sharp(Buffer.from(await photo.arrayBuffer())).metadata()).format, 'webp');

  const [admin, staff, alternate, invalidStaff] = await User.insertMany([
    { email: 'admin@example.test', role: 'admin' },
    { email: 'staff@example.test', role: 'staff', staffId: 'SCSTAFF', specialization: category },
    { email: 'alternate@example.test', role: 'staff', staffId: 'SCOTHER', specialization: category },
    { email: 'invalid@example.test', role: 'staff', staffId: 'SCINVALID' },
  ].map((account) => ({ ...account, fullName: 'Test account', passwordHash: 'unused fixture hash' })));
  const as = (user) => 'campusfix_session=' + jwt.sign({ version: 0 }, secret, {
    subject: user.id, issuer: 'campusfix', audience: 'campusfix-web', expiresIn: '5m',
  });
  const patch = (target, path, data, user = admin) => fetch(target + '/api' + path, {
    method: 'PATCH', headers: { Cookie: as(user), Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const assign = (target, complaint, worker) => patch(target, '/complaints/' + complaint + '/assign', { staffId: worker.id });
  const independent = await listen(t, createServerlessHandler(env));
  assert.equal((await assign(replicaApp, id, invalidStaff)).status, 400);
  const failed = t.mock.method(Notification, 'updateOne', async () => { throw new Error('Simulated delivery interruption'); });
  try {
    const competitors = await Promise.all([assign(replicaApp, id, staff), assign(independent, id, staff)]);
    assert.deepEqual(competitors.map((response) => response.status).sort(), [200, 409]);
    assert.equal(await Notification.countDocuments({ complaint: id }), 0);
    assert.equal((await Complaint.findById(id)).statusHistory.filter((entry) => entry.toStatus === 'Assigned').length, 1);
  } finally {
    failed.mock.restore();
  }
  const notices = await Promise.all([replicaApp, independent].map((target) =>
    fetch(target + '/api/notifications/unread-count', { headers })));
  for (const response of notices) assert.equal(response.status, 200);
  assert.equal(await Notification.countDocuments({ complaint: id }), 1);
  assert.equal((await Complaint.findById(id)).statusHistory.at(-1).notificationPending, undefined);
  assert.equal((await patch(independent, '/admin/staff/' + staff.id, { specialization: null })).status, 409);
  assert.equal((await patch(replicaApp, '/admin/staff/' + staff.id, { isActive: false })).status, 409);

  const newComplaint = async () => {
    const response = await fetch(writeBase + '/complaints', {
      method: 'POST', headers: { ...headers, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Race test', description: 'Test only', category: String(category), location: String(location) }),
    });
    assert.equal(response.status, 201);
    return (await response.json()).data.id;
  };
  const competingComplaint = await newComplaint();
  const [assignment, deactivation] = await Promise.all([
    assign(replicaApp, competingComplaint, alternate),
    patch(independent, '/admin/staff/' + alternate.id, { isActive: false }),
  ]);
  assert.ok([[200, 409], [400, 200]].some(([a, b]) => a === assignment.status && b === deactivation.status));
  assert.equal((await Complaint.findById(competingComplaint)).status, assignment.ok ? 'Assigned' : 'Pending');

  await assert.rejects(coordinatedWrite(async () => {
    await Complaint.updateOne({ _id: id }, { $set: { title: 'Rollback fixture' } });
    throw Error('Simulated abort');
  }), /Simulated abort/);
  assert.equal((await Complaint.findById(id)).title, 'Serverless photo test');
  assert.equal((await patch(replicaApp, '/complaints/' + id + '/status', { status: 'In Progress' }, staff)).status, 200);
  const repair = new FormData();
  repair.set('image', new Blob([jpeg], { type: 'image/jpeg' }), 'repair.jpg');
  const repairUrl = writeBase + '/complaints/' + id + '/repair-image';
  const repairHeaders = { Cookie: as(staff), Origin: origin };
  assert.equal((await fetch(repairUrl, { method: 'POST', headers: repairHeaders, body: repair })).status, 200);
  const largePhoto = (size) => {
    const data = new FormData();
    data.set('image', new Blob([new Uint8Array(size)], { type: 'image/jpeg' }), 'oversized.jpg');
    return data;
  };
  for (const [size, expected] of [[4000001, /4000000 bytes/], [4250000, /complete photograph upload/]]) {
    const response = await fetch(repairUrl, { method: 'POST', headers: repairHeaders, body: largePhoto(size) });
    assert.equal(response.status, 413);
    assert.match((await response.json()).message, expected);
  }
  const repairPhoto = await api('/complaints/' + id + '/images/repair', { headers });
  assert.equal(repairPhoto.status, 200);
  assert.equal((await sharp(Buffer.from(await repairPhoto.arrayBuffer())).metadata()).format, 'webp');
  const repairId = (await Complaint.findById(id)).afterRepairImage.fileId;
  const chunks = mongoose.connection.db.collection(imageBucketName + '.chunks');
  const chunk = await chunks.findOne({ files_id: repairId });
  await chunks.deleteOne({ _id: chunk._id });
  try {
    await assert.rejects(async () => {
      const response = await api('/complaints/' + id + '/images/repair', { headers });
      await response.arrayBuffer();
    });
  } finally {
    await chunks.insertOne(chunk);
  }
  assert.equal((await api('/complaints/' + id + '/images/repair', { headers })).status, 200);
  const student = await User.findOne({ email });
  await assert.rejects(User.create({
    email, role: 'student', studentId: 'duplicate-fixture', passwordHash: 'unused fixture hash', fullName: 'Test duplicate',
  }), { code: 11000 });
  await Complaint.insertMany(Array.from({ length: 9 }, (_, i) => ({
    complaintId: `CF-2097-${tag.slice(0, 5).toUpperCase()}${i}`,
    title: 'Recovery fixture', description: 'Test only', category, location, student: student.id,
    statusHistory: [{ toStatus: 'Assigned', actor: admin.id, eventKey: 'recovery-' + tag + i, notificationPending: true }],
  })));
  assert.equal((await fetch(replicaApp + '/api/notifications/unread-count', { headers })).status, 200);
  assert.equal(await Complaint.countDocuments({ title: 'Recovery fixture', 'statusHistory.notificationPending': true }), 1);
  assert.equal((await fetch(independent + '/api/notifications/unread-count', { headers })).status, 200);
  assert.equal(await Complaint.countDocuments({ title: 'Recovery fixture', 'statusHistory.notificationPending': true }), 0);
  assert.equal(await Notification.countDocuments({ eventKey: new RegExp('^recovery-' + tag) }), 9);

  const attempts = await Promise.all(Array.from({ length: 11 }, (_, i) => fetch(
    [replicaApp, independent][i % 2] + '/api/auth/register', {
      method: 'POST', body: '{}', headers: {
        Origin: origin, 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.' + (i + 1),
      },
    },
  )));
  assert.equal(attempts.filter((response) => response.status === 400).length, 9);
  assert.equal(attempts.filter((response) => response.status === 429).length, 2);
  for (const response of attempts.filter((attempt) => attempt.status === 429)) {
    assert.ok(Number(response.headers.get('Retry-After')) > 0);
  }
});

test('standalone development entry point still starts with an isolated assigned port', async (t) => {
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise((resolve) => reservation.close(resolve));
  const child = spawn(process.execPath, ['backend/server.js'], {
    cwd: root,
    env: {
      ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(port), MONGO_URI: uri,
      CLIENT_URL: 'http://localhost:5173', JWT_SECRET: randomBytes(40).toString('hex'),
      IMAGE_STORAGE: 'local', MAX_FILE_SIZE_MB: '5', CLIENT_LAN_URL: '',
    },
    stdio: 'ignore',
  });
  const exited = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  });
  const url = 'http://127.0.0.1:' + port + '/api/health';
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null || child.signalCode !== null) assert.fail('Standalone server exited before health was ready');
    const response = await fetch(url).catch(() => null);
    if (response?.ok) {
      assert.equal((await response.json()).data.database, 'connected');
      return;
    }
    await delay(100);
  }
  assert.fail('Standalone health endpoint did not become ready');
});
