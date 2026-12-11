import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import { authCounters, countAuthAttempt, hostedAuthLimit, hostedClientKey } from '../services/hostedRateLimit.js';
import { createIndexReadiness, manageIndexes } from '../services/databaseIndexes.js';
import { compressPhoto, preparePhoto } from '../../frontend/src/services/photoUpload.js';

test('auth counters are atomic across callers and expired windows reset before TTL cleanup', async (t) => {
  const key = randomBytes(16).toString('hex');
  await mongoose.connect('mongodb://127.0.0.1:27017/campusfix_test', { autoIndex: false, autoCreate: false });
  assert.equal(mongoose.connection.name, 'campusfix_test');
  const a = mongoose.connection.db.collection(authCounters);
  const b = mongoose.connection.db.collection(authCounters);
  const now = Date.now();
  const window = Math.floor(now / 900000);
  t.after(async () => {
    try {
      await a.deleteMany({ _id: { $in: [key + ':' + window, key + ':' + (window + 1)] } });
    } finally { await mongoose.disconnect(); }
  });
  const attempts = await Promise.all(Array.from({ length: 24 }, (_, i) => countAuthAttempt(i % 2 ? a : b, key, 10, now)));
  assert.equal(attempts.filter((attempt) => attempt.allowed).length, 10);
  assert.ok(attempts.every((attempt) => attempt.retryAfter >= 1 && attempt.retryAfter <= 900));
  assert.equal((await countAuthAttempt(b, key, 10, now + 900000)).allowed, true);
  assert.equal(await a.countDocuments({ _id: key + ':' + window }), 1);
});

test('hosted ingress uses only the platform client field and fails closed when counters are unavailable', async () => {
  assert.equal(hostedClientKey({ 'x-forwarded-for': '203.0.113.1' }, true), 'unknown-client');
  assert.equal(hostedClientKey({ 'x-vercel-forwarded-for': '203.0.113.1, 203.0.113.2' }, true), 'unknown-client');
  assert.equal(hostedClientKey({ 'x-vercel-forwarded-for': '203.0.113.1' }, false), 'unknown-client');
  assert.equal(hostedClientKey({ 'x-vercel-forwarded-for': '203.0.113.1', 'x-forwarded-for': '198.51.100.2' }, true), '203.0.113.1');
  await assert.rejects(hostedAuthLimit('test-only', false, 'login', 30)({ headers: {} }, {}, assert.fail),
    { status: 503 });
});

test('index readiness shares work, caches failure briefly and rechecks successful results', async () => {
  let time = 0;
  let attempts = 0;
  const ready = createIndexReadiness(async () => {
    if (++attempts === 1) throw new Error('Missing index');
  }, () => time);
  await Promise.all([assert.rejects(ready(), /Missing/), assert.rejects(ready(), /Missing/)]);
  assert.equal(attempts, 1);
  time = 5000;
  await Promise.all([ready(), ready()]);
  assert.equal(attempts, 2);
  time += 60000;
  await ready();
  assert.equal(attempts, 3);
});

test('index verification reports a conflicting unique index without mutating it', async () => {
  const db = {
    collection: () => ({
      listIndexes: () => ({ toArray: async () => [{ name: '_id_', key: { _id: 1 } }, { name: 'email_1', key: { email: 1 } }] }),
      createIndex: assert.fail, dropIndex: assert.fail,
    }),
  };
  await assert.rejects(manageIndexes(db, true), /Conflicting index: users.email_1/);
});

test('browser photo preparation leaves compliant files alone and bounds re-encoded WebP dimensions', async (t) => {
  const source = new File([new Uint8Array(4100000)], 'source.jpg', { type: 'image/jpeg' });
  const compliant = new File(['photo'], 'small.jpg', { type: 'image/jpeg' });
  assert.equal(await preparePhoto(compliant), compliant);
  await assert.rejects(preparePhoto(new File(['text'], 'source.txt')), /Choose a JPEG/);
  let closed = false;
  const dimensions = [];
  const canvas = {
    getContext: () => ({ drawImage: (_image, _x, _y, width, height) => dimensions.push([width, height]) }),
    toBlob: (callback, type) => callback(new Blob([new Uint8Array(dimensions.length === 1 ? 4100000 : 3500000)], { type })),
  };
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ data: { maxImageBytes: 4000000 } })));
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: async () => ({
    width: 4000, height: 2000, close: () => { closed = true; },
  }) });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } });
  try {
    const prepared = await preparePhoto(source);
    assert.equal(prepared.type, 'image/webp');
    assert.equal(prepared.size, 3500000);
    assert.deepEqual(dimensions, [[2400, 1200], [1920, 960]]);
    assert.equal(closed, true);
    assert.equal(await compressPhoto(source, 5242880), source);
  } finally {
    delete globalThis.createImageBitmap;
    delete globalThis.document;
  }
});
