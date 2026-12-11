import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../app.js';
import { connectDatabase } from '../config/db.js';
import { readAuthConfig } from '../config/auth.js';

test('health reports unavailable, then reports a successful MongoDB ping', async (t) => {
  const server = createApp(readAuthConfig({ JWT_SECRET: randomBytes(32).toString('hex') })).listen(0, '127.0.0.1');
  t.after(async () => {
    server.close();
    await mongoose.disconnect();
  });
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const unavailable = await fetch(`${baseUrl}/api/health`);
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).data.database, 'unavailable');

  await connectDatabase('mongodb://127.0.0.1:27017/campusfix_test');
  assert.equal(mongoose.connection.name, 'campusfix_test');
  const ready = await fetch(`${baseUrl}/api/health`);
  assert.equal(ready.status, 200);
  assert.equal(ready.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await ready.json(), {
    success: true,
    message: 'CampusFix is ready',
    data: { database: 'connected' },
  });

  const unknown = await fetch(`${baseUrl}/api/unknown`);
  assert.equal(unknown.status, 404);
});
