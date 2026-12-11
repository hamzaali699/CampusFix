import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { resetAdminPassword } from '../services/resetAdminPassword.js';

test('administrator reset preserves account data and revokes the old session version', async (t) => {
  await connectDatabase('mongodb://127.0.0.1:27017/campusfix_test');
  t.after(() => mongoose.disconnect());
  // Keep repeatable fixtures separate from the users shared by other tests.
  const accounts = mongoose.model('ResetTestAccount', User.schema, 'admin_password_reset_fixtures');
  await accounts.init();
  const adminEmail = 'reset-admin@example.test';
  const staffEmail = 'reset-staff@example.test';
  const oldPassword = randomBytes(18).toString('hex');
  const newPassword = randomBytes(18).toString('hex');
  const passwordHash = await bcrypt.hash(oldPassword, 12);

  await accounts.updateOne({ email: adminEmail }, {
    $set: { passwordHash },
    $setOnInsert: { fullName: 'Reset Test Admin', role: 'admin' },
  }, { upsert: true });
  await accounts.updateOne({ email: staffEmail }, {
    $setOnInsert: { passwordHash, fullName: 'Reset Test Staff', role: 'staff', staffId: 'RESET-STAFF' },
  }, { upsert: true });

  const before = await accounts.findOne({ email: adminEmail }).select('+sessionVersion').lean();
  await assert.rejects(resetAdminPassword({ ADMIN_EMAIL: adminEmail, ADMIN_PASSWORD: 'short' }, accounts), { status: 400 });
  await assert.rejects(resetAdminPassword({ ADMIN_EMAIL: staffEmail, ADMIN_PASSWORD: newPassword }, accounts), { status: 404 });
  await assert.rejects(resetAdminPassword({ ADMIN_EMAIL: 'missing@example.test', ADMIN_PASSWORD: newPassword }, accounts), { status: 404 });

  await resetAdminPassword({ ADMIN_EMAIL: adminEmail.toUpperCase(), ADMIN_PASSWORD: newPassword }, accounts);
  const after = await accounts.findById(before._id).select('+sessionVersion').lean();
  assert.equal(after.sessionVersion, before.sessionVersion + 1);
  assert.equal(await accounts.exists({ _id: before._id, sessionVersion: before.sessionVersion, isActive: true }), null);
  const { updatedAt, sessionVersion, ...preserved } = after;
  assert.deepEqual(preserved, Object.fromEntries(Object.entries(before)
    .filter(([key]) => !['updatedAt', 'sessionVersion'].includes(key))));
  const credential = await accounts.findById(before._id).select('+passwordHash');
  assert.equal(await bcrypt.compare(newPassword, credential.passwordHash), true);
  assert.equal(await bcrypt.compare(oldPassword, credential.passwordHash), false);
  assert.equal(await accounts.countDocuments(), 2);
});
