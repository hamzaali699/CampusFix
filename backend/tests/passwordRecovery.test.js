import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../app.js';
import { readAuthConfig } from '../config/auth.js';
import { connectDatabase } from '../config/db.js';
import { readPasswordRecovery } from '../config/passwordRecovery.js';
import { updateAccount } from '../controllers/adminAccounts.js';
import { hashPassword } from '../controllers/auth.js';
import { User } from '../models/User.js';
import { consumeReset, issueReset } from '../services/passwordRecovery.js';
import { resetAdminPassword } from '../services/resetAdminPassword.js';
import { createResetMailer } from '../services/resetMail.js';

test('the mail adapter awaits a cancellable send and logs only a sanitized outcome', async (t) => {
  const warning = t.mock.method(console, 'warn', () => {});
  const secret = randomBytes(8).toString('hex');
  const url = 'https://example.test/reset-password#token=' + randomBytes(32).toString('base64url');
  let sent;
  const mail = createResetMailer('sender@example.test', secret, (options) => {
    assert.equal(options.pool, false);
    assert.equal(options.port, 465);
    assert.equal(options.tls.rejectUnauthorized, true);
    return { async sendMail(message) {
      sent = message;
      throw Object.assign(new Error(`Private SMTP transcript: ${secret} ${url}`), { code: 'EAUTH' });
    } };
  });
  assert.equal(await mail('recipient@example.test', url), 'rejected');
  assert.ok(sent.signal instanceof AbortSignal);
  assert.ok(sent.text.includes(url));
  assert.ok(sent.html.includes('15 minutes'));
  assert.deepEqual(warning.mock.calls.map(({ arguments: args }) => args), [
    ['Password reset email delivery:', 'rejected'],
  ]);
});

test('recovery accepts the deployer mailbox and rejects malformed sender values', () => {
  const CLIENT_URL = 'https://example.test';
  const auth = readAuthConfig({ CLIENT_URL, NODE_ENV: 'production', JWT_SECRET: randomBytes(32).toString('hex') });
  const env = { CLIENT_URL, PASSWORD_RESET_ENABLED: 'true', SMTP_PASS: randomBytes(8).toString('hex') };
  assert.equal(typeof readPasswordRecovery({ ...env, SMTP_USER: 'demo+recovery@gmail.com' }, auth)?.send, 'function');
  for (const SMTP_USER of ['', 'Demo <sender@example.test>', 'two@@example.test',
    'one@example.test,two@example.test', ' leading@example.test', 'two..dots@example.test',
    'sender@example.test\r\nBcc: next@example.test', 'sender@example.test\n']) {
    assert.equal(readPasswordRecovery({ ...env, SMTP_USER }, auth), undefined);
  }
});

test('password recovery defaults off and incomplete configuration is rejected', async (t) => {
  const CLIENT_URL = 'https://example.test';
  const auth = readAuthConfig({ CLIENT_URL, NODE_ENV: 'production', JWT_SECRET: randomBytes(32).toString('hex') });
  assert.equal(readPasswordRecovery({}, auth), undefined);
  assert.equal(readPasswordRecovery({ PASSWORD_RESET_ENABLED: 'true', CLIENT_URL }, auth), undefined);
  const server = createApp(auth, { serveFrontend: false, ensureDatabase() {
    assert.fail('Disabled recovery must not require a database connection.');
  } }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  for (const action of ['forgot', 'reset']) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/${action}-password`, {
      method: 'POST', headers: { Origin: CLIENT_URL },
    });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await response.json()).message, 'Password recovery is temporarily unavailable.');
  }
});

test('private recovery state, concurrent use and existing account lifecycle', async (t) => {
  await connectDatabase('mongodb://127.0.0.1:27017/campusfix_test');
  assert.equal(mongoose.connection.name, 'campusfix_test');
  const suffix = randomBytes(6).toString('hex');
  const roles = ['student', 'staff', 'admin'];
  const addresses = roles.map((role) => `recovery-${role}-${suffix}@example.test`);
  t.after(async () => {
    try {
      await User.deleteMany({ email: { $in: [...addresses, `changed-${suffix}@example.test`] } });
    } finally {
      await mongoose.disconnect();
    }
  });
  await User.init();
  const originalPassword = randomBytes(16).toString('hex');
  const passwordHash = await hashPassword(originalPassword);
  const accounts = await Promise.all(roles.map((role, index) => User.create({
    fullName: 'Fictional recovery account', email: addresses[index], passwordHash, role,
    ...(role === 'student' && { studentId: `STUDENT-${suffix}` }),
    ...(role === 'staff' && { staffId: `STAFF-${suffix}` }),
  })));

  const origin = 'https://example.test';
  const messages = [];
  let outcome = 'sent';
  const recovery = { origin, async send(recipient, url) {
    messages.push({ recipient, url });
    return outcome;
  } };
  const allow = async () => true;
  const latestToken = () => {
    const url = new URL(messages.at(-1).url);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, '/reset-password');
    assert.equal(url.search, '');
    return new URLSearchParams(url.hash.slice(1)).get('token');
  };
  const set = (_id, fields) => User.updateOne({ _id }, { $set: fields });
  const clearCooldown = (_id) => set(_id, { resetResendAt: new Date(0) });

  const config = readAuthConfig({ CLIENT_URL: origin, JWT_SECRET: randomBytes(32).toString('hex') });
  const server = createApp(config, { recovery, serveFrontend: false }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const request = (path, body, cookie) => fetch(base + path, {
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
    headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
  });
  const login = (email, password) => request('/auth/login', { email, password });

  for (const account of accounts) {
    const old = await login(account.email, originalPassword);
    assert.equal(old.status, 200);
    const cookie = old.headers.get('set-cookie').split(';')[0];
    const count = messages.length;
    await Promise.all([issueReset(account.email, recovery, allow), issueReset(account.email, recovery, allow)]);
    assert.equal(messages.length, count + 1);
    const token = latestToken();
    const state = await User.findById(account.id).select('+resetDigest +resetExpiresAt +resetResendAt');
    assert.equal(state.resetDigest, createHash('sha256').update(token).digest('hex'));
    assert.equal(state.toJSON().resetDigest, undefined);
    assert.equal((await User.findById(account.id)).resetExpiresAt, undefined);
    await assert.rejects(consumeReset(token, 'é'.repeat(37)), { status: 400 });
    const newPassword = account.role === 'student' ? 'a'.repeat(8) : 'a'.repeat(12);
    await assert.rejects(consumeReset(token, newPassword.slice(1)), { status: 400 });
    const body = { token, password: newPassword, confirmPassword: newPassword };
    const results = await Promise.all([request('/auth/reset-password', body), request('/auth/reset-password', body)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 400]);
    const success = results.find(({ status }) => status === 200);
    assert.match(success.headers.get('set-cookie'), /^campusfix_session=;/);
    assert.equal(JSON.stringify(await success.json()).includes(token), false);
    assert.equal((await request('/auth/me', undefined, cookie)).status, 401);
    assert.equal((await login(account.email, originalPassword)).status, 401);
    assert.equal((await login(account.email, newPassword)).status, 200);
    await assert.rejects(consumeReset(token, newPassword), { status: 400 });
  }

  const [student, , admin] = accounts;
  const unknown = await request('/auth/forgot-password', { email: `unknown-${suffix}@example.test` });
  assert.equal(unknown.status, 202);
  const generic = await unknown.json();
  const accepted = await request('/auth/forgot-password', { email: student.email.toUpperCase() });
  assert.equal(accepted.status, 202);
  assert.deepEqual(await accepted.json(), generic);
  const replaced = latestToken();
  await clearCooldown(student.id);
  await issueReset(student.email, recovery, allow);
  const expiring = latestToken();
  await assert.rejects(consumeReset(replaced, originalPassword), { status: 400 });
  await set(student.id, { resetExpiresAt: new Date(0) });
  await assert.rejects(consumeReset(expiring, originalPassword), { status: 400 });
  await assert.rejects(consumeReset('invalid', originalPassword), { status: 400 });

  for (const state of ['rejected', 'ambiguous']) {
    outcome = state;
    await clearCooldown(student.id);
    await issueReset(student.email, recovery, allow);
    const stored = await User.findById(student.id).select('+resetDigest +resetResendAt');
    assert.equal(Boolean(stored.resetDigest), state === 'ambiguous');
    assert.ok(stored.resetResendAt.getTime() > Date.now());
  }
  const beforeBudgetDenial = messages.length;
  const previousDigest = (await User.findById(student.id).select('+resetDigest')).resetDigest;
  await clearCooldown(student.id);
  await issueReset(student.email, recovery, async () => false);
  assert.equal(messages.length, beforeBudgetDenial);
  assert.equal((await User.findById(student.id).select('+resetDigest')).resetDigest, previousDigest);

  const updateStudent = (body) => updateAccount('student')({ params: { id: student.id }, body }, { json() {} });
  await clearCooldown(student.id);
  await issueReset(student.email, recovery, allow);
  const deactivatedToken = latestToken();
  await updateStudent({ isActive: false });
  const beforeInactive = messages.length;
  const inactive = await request('/auth/forgot-password', { email: student.email });
  assert.equal(inactive.status, 202);
  assert.deepEqual(await inactive.json(), generic);
  assert.equal(messages.length, beforeInactive);
  await updateStudent({ isActive: true });
  await assert.rejects(consumeReset(deactivatedToken, originalPassword), { status: 400 });

  await issueReset(student.email, recovery, allow);
  const changedEmailToken = latestToken();
  await updateStudent({ email: `changed-${suffix}@example.test` });
  await assert.rejects(consumeReset(changedEmailToken, originalPassword), { status: 400 });
  await issueReset(admin.email, recovery, allow);
  const terminalResetToken = latestToken();
  await resetAdminPassword({ ADMIN_EMAIL: admin.email, ADMIN_PASSWORD: originalPassword });
  await assert.rejects(consumeReset(terminalResetToken, originalPassword), { status: 400 });

  const limited = await Promise.all(Array.from({ length: 8 }, () =>
    request('/auth/reset-password', { token: 'invalid', password: 'bad', confirmPassword: 'bad' })));
  assert.ok(limited.some(({ status }) => status === 429));
});
