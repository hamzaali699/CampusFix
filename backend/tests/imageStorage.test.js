import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createApp } from '../app.js';
import { readAuthConfig } from '../config/auth.js';
import { connectDatabase } from '../config/db.js';
import { Category } from '../models/Category.js';
import { Complaint } from '../models/Complaint.js';
import { Location } from '../models/Location.js';
import { User } from '../models/User.js';
import { imageBucketName, readImageStorageMode } from '../services/imageStorage.js';

const uri = 'mongodb://127.0.0.1:27017/campusfix_test';

test('GridFS preserves private complaint and repair photos across writes and restarts', { timeout: 30000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'campusfix-gridfs-test-'));
  const tag = randomBytes(6).toString('hex');
  const id = () => new mongoose.Types.ObjectId();
  const [student, otherStudent, staff, otherStaff, admin, category, location, legacy] = Array.from({ length: 8 }, id);
  const secret = randomBytes(40).toString('hex');
  const origin = 'https://campusfix.example.test';
  const auth = readAuthConfig({ NODE_ENV: 'production', CLIENT_URL: origin, JWT_SECRET: secret });
  const files = () => mongoose.connection.db.collection(imageBucketName + '.files');
  const chunks = () => mongoose.connection.db.collection(imageBucketName + '.chunks');
  let server, base;
  const uploadedIds = [];
  const uploadPrototype = mongoose.mongo.GridFSBucket.prototype;
  const openUpload = uploadPrototype.openUploadStreamWithId;
  t.mock.method(uploadPrototype, 'openUploadStreamWithId', function (fileId, ...args) {
    uploadedIds.push(fileId);
    return openUpload.call(this, fileId, ...args);
  });
  const close = () => server?.listening && new Promise((resolve, reject) =>
    server.close((error) => error ? reject(error) : resolve()));
  t.after(async () => {
    try {
      await close();
      if (mongoose.connection.name === 'campusfix_test') {
        await Complaint.deleteMany({ student });
        await User.deleteMany({ _id: { $in: [student, otherStudent, staff, otherStaff, admin] } });
        await Category.deleteOne({ _id: category });
        await Location.deleteOne({ _id: location });
        await files().deleteMany({ _id: { $in: uploadedIds } });
        await chunks().deleteMany({ files_id: { $in: uploadedIds } });
      }
    } finally {
      await mongoose.disconnect();
      if (process.env.CAMPUSFIX_KEEP_TEST_DIRECTORIES !== '1') {
        await rm(directory, { recursive: true, force: true });
      }
    }
  });
  await connectDatabase(uri);
  assert.equal(mongoose.connection.name, 'campusfix_test');
  await User.insertMany([student, otherStudent, staff, otherStaff, admin].map((_id, i) => ({
    _id, role: ['student', 'student', 'staff', 'staff', 'admin'][i],
    fullName: 'GridFS Tester', email: `gridfs-${tag}-${i}@example.test`, passwordHash: 'unused test hash',
    ...(i < 2 ? { studentId: `GF-${tag}-${i}` } : i < 4 ? { staffId: `GF-${tag}-${i}` } : {}),
  })));
  await Category.create({ _id: category, name: 'GridFS test ' + tag, normalizedName: tag });
  await Location.create({ _id: location, building: 'Test', room: tag, displayName: tag, normalizedKey: tag, locationCode: tag });

  assert.equal(readImageStorageMode(undefined, false), 'local');
  assert.equal(readImageStorageMode('gridfs', false), 'gridfs');
  assert.throws(() => createApp(auth, { imageStorage: 'local' }), /Production requires gridfs/);
  assert.throws(() => createApp(auth, { imageStorage: 'unknown' }), /Production requires gridfs/);
  async function start() {
    server = createApp(auth, { uploadsDirectory: directory, repairsDirectory: directory }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port + '/api/complaints';
  }
  await start();

  const fileCount = () => files().countDocuments({ _id: { $in: uploadedIds } });
  const chunkCount = () => chunks().countDocuments({ files_id: { $in: uploadedIds } });
  const model = (complaintId) => Complaint.findById(complaintId).lean();
  const jpeg = await sharp({ create: { width: 24, height: 24, channels: 3, background: '#123abc' } }).jpeg().toBuffer();
  const otherJpeg = await sharp({ create: { width: 24, height: 24, channels: 3, background: '#009944' } }).jpeg().toBuffer();
  const fields = { title: 'GridFS fixture', description: 'Test evidence', category: String(category), location: String(location) };
  function form(buffer, values = {}) {
    const body = new FormData();
    for (const [key, value] of Object.entries(values)) body.set(key, value);
    body.set('image', new Blob([buffer], { type: 'image/jpeg' }), 'test.jpg');
    return body;
  }
  function request(path, account, method = 'GET', body) {
    const headers = { Origin: origin };
    if (account) {
      const token = jwt.sign({ version: 0 }, secret, {
        subject: String(account), issuer: 'campusfix', audience: 'campusfix-web', expiresIn: '5m',
      });
      headers.Cookie = 'campusfix_session=' + token;
    }
    return fetch(base + path, { method, headers, body });
  }
  async function create(body = form(jpeg, fields)) {
    const response = await request('', student, 'POST', body);
    assert.equal(response.status, 201);
    return (await response.json()).data.id;
  }
  async function photo(path, account, expected) {
    const response = await request(path, account);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/webp');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal((await sharp(bytes).metadata()).format, 'webp');
    if (expected) assert.deepEqual(bytes, expected);
    return bytes;
  }

  const complaintId = await create();
  const path = '/' + complaintId;
  const originalPath = path + '/images/complaint';
  const repairPath = path + '/images/repair';
  const firstFile = (await model(complaintId)).complaintImage.fileId;
  assert.equal(await fileCount(), 1);
  assert.equal(await chunkCount(), 1);
  assert.deepEqual(await readdir(directory), []);
  const original = await photo(originalPath, student);
  await photo(originalPath, admin, original);
  assert.equal((await request(originalPath)).status, 401);
  for (const account of [otherStudent, staff, otherStaff]) assert.equal((await request(originalPath, account)).status, 404);
  assert.equal((await request(originalPath, student, 'HEAD')).status, 200);
  assert.equal((await request('', student, 'POST', form(Buffer.from('not a JPEG'), fields))).status, 400);
  assert.equal((await request('', student, 'POST', form(Buffer.alloc(5 * 1024 * 1024 + 1), fields))).status, 413);
  assert.equal((await request('', student, 'POST', form(jpeg, { ...fields, category: String(id()) }))).status, 400);
  assert.equal((await request(path, student, 'PATCH', form(jpeg, { category: String(id()) }))).status, 400);
  assert.equal(await fileCount(), 1);
  assert.equal(await chunkCount(), 1);

  // Fail after chunks are written but before GridFS creates its file document.
  const prototype = mongoose.mongo.Collection.prototype;
  const insertOne = prototype.insertOne;
  const failedUpload = t.mock.method(prototype, 'insertOne', async function (document, ...options) {
    if (this.collectionName === imageBucketName + '.files') throw new Error('Simulated GridFS metadata failure');
    return insertOne.call(this, document, ...options);
  });
  try {
    assert.equal((await request('', student, 'POST', form(jpeg, fields))).status, 500);
    assert.equal(await fileCount(), 1);
    assert.equal(await chunkCount(), 1);
  } finally {
    failedUpload.mock.restore();
  }

  // Hold the first DB update until the second request has stored its own fresh file.
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const findOneAndUpdate = Complaint.findOneAndUpdate;
  let entersUpdate;
  const ready = new Promise((resolve) => { entersUpdate = resolve; });
  const paused = t.mock.method(Complaint, 'findOneAndUpdate', async function (...args) {
    entersUpdate();
    await gate;
    return findOneAndUpdate.apply(this, args);
  });
  const first = request(path, student, 'PATCH', form(otherJpeg));
  await Promise.race([ready, first.then(() => assert.fail('First replacement never reached the DB update'))]);
  const second = request(path, admin, 'PATCH', form(jpeg));
  try {
    for (let i = 0; i < 100 && await fileCount() !== 3; i++) await delay(30);
    assert.equal(await fileCount(), 3);
  } finally {
    release();
    paused.mock.restore();
    await Promise.all([first, second]);
  }
  assert.deepEqual((await Promise.all([first, second])).map((response) => response.status), [200, 409]);
  assert.equal(await fileCount(), 1);
  assert.equal(await chunkCount(), 1);
  assert.equal(await files().findOne({ _id: firstFile }), null);
  const replaced = await photo(originalPath, student);
  assert.notDeepEqual(replaced, original);

  // A lost acknowledgement can follow a successful write. Its new file must survive.
  const uncertain = t.mock.method(Complaint, 'findOneAndUpdate', async function (...args) {
    await findOneAndUpdate.apply(this, args);
    throw new Error('Simulated lost write acknowledgement');
  });
  try {
    assert.equal((await request(path, student, 'PATCH', form(jpeg))).status, 500);
  } finally {
    uncertain.mock.restore();
  }
  await photo(originalPath, student, original);

  const deletable = await create();
  const deletionFile = (await model(deletable)).complaintImage.fileId;
  const deleteFailure = t.mock.method(Complaint, 'findOneAndDelete', () => { throw new Error('Simulated deletion failure'); });
  try {
    assert.equal((await request('/' + deletable, student, 'DELETE')).status, 500);
    assert.ok(await files().findOne({ _id: deletionFile }));
  } finally {
    deleteFailure.mock.restore();
  }
  assert.equal((await request('/' + deletable, student, 'DELETE')).status, 200);
  assert.equal(await files().findOne({ _id: deletionFile }), null);
  assert.equal(await chunks().countDocuments({ files_id: deletionFile }), 0);

  await Complaint.updateOne({ _id: complaintId }, { $set: { assignedStaff: staff, status: 'In Progress' } });
  await photo(originalPath, staff, original);
  assert.equal((await request(path + '/repair-image', staff, 'POST', form(jpeg))).status, 200);
  const repair = (await model(complaintId)).afterRepairImage;
  await photo(repairPath, student, original);
  assert.equal((await request(repairPath, otherStaff)).status, 404);
  assert.equal((await request(path + '/repair-image', staff, 'POST', form(otherJpeg))).status, 200);
  assert.equal(await files().findOne({ _id: repair.fileId }), null);
  await Complaint.updateOne({ _id: complaintId }, { $set: { status: 'Resolved' } });
  assert.equal((await request(path + '/repair-image', staff, 'POST', form(jpeg))).status, 409);
  assert.equal((await request(path, student, 'PATCH', form(jpeg))).status, 409);
  assert.equal((await request(path, student, 'DELETE')).status, 409);

  const filename = '00000000-0000-0000-0000-000000000001.webp';
  await writeFile(join(directory, filename), original);
  await Complaint.create({
    _id: legacy, student, category, location, complaintId: 'CF-2098-' + tag.slice(0, 6).toUpperCase(),
    title: 'Legacy test', description: 'Legacy local image', complaintImage: { filename, size: original.length },
    statusHistory: [{ toStatus: 'Pending', actor: student }],
  });
  await photo('/' + legacy + '/images/complaint', student, original);
  await close();
  await mongoose.disconnect();
  await connectDatabase(uri);
  await start();
  await photo(originalPath, student, original);
  await photo(repairPath, staff, replaced);
  await photo('/' + legacy + '/images/complaint', student, original);
  assert.deepEqual(await readdir(directory), [filename]);
});
