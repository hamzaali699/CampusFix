import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { promisify } from 'node:util';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../app.js';
import { readAuthConfig } from '../config/auth.js';
import { connectDatabase } from '../config/db.js';
import { User } from '../models/User.js';

const uri = 'mongodb://127.0.0.1:27017/campusfix_test';

test('Phase 2 accounts and sessions', async (t) => {
  const suffix = randomBytes(6).toString('hex');
  const secret = randomBytes(40).toString('hex');
  const password = randomBytes(18).toString('hex');
  const adminEmail = `admin-${suffix}@example.test`;
  const studentEmail = `student-${suffix}@example.test`;
  const staffEmail = `staff-${suffix}@example.test`;
  const origin = 'http://localhost:5173';
  const config = readAuthConfig({ JWT_SECRET: secret, CLIENT_URL: origin });
  await connectDatabase(uri);
  t.after(async () => {
    try {
      assert.equal(mongoose.connection.name, 'campusfix_test');
      await User.deleteMany({ email: { $in: [adminEmail, studentEmail, staffEmail] } });
    } finally {
      await mongoose.disconnect();
    }
  });
  await User.init();

  const server = createApp(config).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, options = {}) {
    const { method = 'GET', body, cookie, requestOrigin = origin } = options;
    const response = await fetch(baseUrl + path, {
      method,
      headers: {
        ...(requestOrigin && { Origin: requestOrigin }),
        ...(body && { 'Content-Type': 'application/json' }),
        ...(cookie && { Cookie: cookie }),
      },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json(), setCookie: response.headers.get('set-cookie') };
  }

  const registration = {
    fullName: 'Phase Two Student', studentId: `test-${suffix}`, email: studentEmail,
    password, confirmPassword: password,
  };
  let student;
  let adminCookie;
  let studentCookie;
  let staffCookie;
  let staff;

  async function login(email, credential = password) {
    return request('/auth/login', { method: 'POST', body: { email, password: credential } });
  }

  function checkLogin(result, role) {
    assert.equal(result.status, 200);
    assert.equal(result.body.data.role, role);
    assert.equal('passwordHash' in result.body.data, false);
    assert.equal('sessionVersion' in result.body.data, false);
    assert.match(result.setCookie, /HttpOnly/i);
    assert.match(result.setCookie, /SameSite=Lax/i);
    assert.match(result.setCookie, /Max-Age=86400/i);
    return result.setCookie.split(';')[0];
  }

  await t.test('registration validates inputs, normalizes IDs and protects roles', async () => {
    for (const changes of [{ email: 'missing-at-sign' }, { fullName: '   ' }, { fullName: 'x'.repeat(101) },
      { password: 'short', confirmPassword: 'short' }]) {
      assert.equal((await request('/auth/register', { method: 'POST', body: { ...registration, ...changes } })).status, 400);
    }
    const rejectedRole = await request('/auth/register', { method: 'POST', body: { ...registration, role: 'admin' } });
    assert.equal(rejectedRole.status, 400);
    const mismatch = await request('/auth/register', { method: 'POST', body: { ...registration, confirmPassword: 'different' } });
    assert.equal(mismatch.status, 400);
    const created = await request('/auth/register', { method: 'POST', body: { ...registration, email: studentEmail.toUpperCase() } });
    assert.equal(created.status, 201);
    student = created.body.data;
    assert.equal(student.email, studentEmail);
    assert.equal(student.studentId, registration.studentId.toUpperCase());
    assert.equal(student.role, 'student');
    assert.equal('passwordHash' in student, false);
    const ordinary = await User.findById(student.id);
    assert.equal(ordinary.passwordHash, undefined);
    const stored = await User.findById(student.id).select('+passwordHash');
    assert.match(stored.passwordHash, /^\$2[ab]\$12\$/);
    assert.equal(await bcrypt.compare(password, stored.passwordHash), true);
    const duplicateEmail = await request('/auth/register', { method: 'POST', body: { ...registration, studentId: 'other-id' } });
    assert.equal(duplicateEmail.status, 409);
    assert.match(duplicateEmail.body.message, /Email address/);
    const duplicateStudent = await request('/auth/register', { method: 'POST', body: { ...registration, email: `other-${suffix}@example.test` } });
    assert.equal(duplicateStudent.status, 409);
    assert.match(duplicateStudent.body.message, /Student ID/);
  });

  await t.test('CLI creates the initial admin once and preserves the original password', async () => {
    const runAdmin = (credential) => promisify(execFile)(process.execPath, ['scripts/initAdmin.js'], {
      env: { ...process.env, MONGO_URI: uri, ADMIN_NAME: 'Phase Two Admin', ADMIN_EMAIL: adminEmail, ADMIN_PASSWORD: credential },
    });
    const competingResults = await Promise.all([runAdmin(password), runAdmin(password)]);
    assert.equal(competingResults.filter(({ stdout }) => /administrator created/.test(stdout)).length, 1);
    assert.match((await runAdmin(randomBytes(18).toString('hex'))).stdout, /already exists/);
    assert.equal(await User.countDocuments({ email: adminEmail }), 1);
    adminCookie = checkLogin(await login(adminEmail), 'admin');
  });

  await t.test('invalid logins, protected routes, session restoration and admin-only staff creation', async () => {
    assert.equal((await login(studentEmail, 'wrong-password')).status, 401);
    assert.equal((await login(`unknown-${suffix}@example.test`)).status, 401);
    studentCookie = checkLogin(await login(studentEmail), 'student');
    assert.equal((await request('/auth/me')).status, 401);
    assert.equal((await request('/dashboard/student')).status, 401);
    assert.equal((await request('/auth/me', { cookie: studentCookie })).body.data.id, student.id);
    assert.equal((await request('/dashboard/student', { cookie: studentCookie })).status, 200);
    assert.equal((await request('/dashboard/admin', { cookie: studentCookie })).status, 403);
    const body = { fullName: 'Phase Two Staff', email: staffEmail, staffId: `staff-${suffix}`, password };
    const staffRequest = { method: 'POST', body };
    assert.equal((await request('/admin/staff', { ...staffRequest, cookie: studentCookie })).status, 403);
    assert.equal((await request('/admin/staff', { ...staffRequest, cookie: adminCookie, requestOrigin: 'https://example.test' })).status, 403);
    assert.equal((await request('/admin/staff', { ...staffRequest, cookie: adminCookie, requestOrigin: null })).status, 403);
    const created = await request('/admin/staff', { ...staffRequest, cookie: adminCookie });
    assert.equal(created.status, 201);
    staff = created.body.data;
    assert.equal(staff.role, 'staff');
    assert.equal(staff.specialization, null);
    assert.equal('passwordHash' in staff, false);
    const duplicateStaff = await request('/admin/staff', {
      method: 'POST', cookie: adminCookie, body: { ...body, email: `other-${suffix}@example.test` },
    });
    assert.equal(duplicateStaff.status, 409);
    assert.match(duplicateStaff.body.message, /Staff ID/);
    staffCookie = checkLogin(await login(staffEmail), 'staff');
    assert.equal((await request('/dashboard/staff', { cookie: staffCookie })).status, 200);
    assert.equal((await request('/dashboard/admin', { cookie: adminCookie })).status, 200);
    assert.equal((await request('/admin/students', { cookie: staffCookie })).status, 403);
    const list = await request('/admin/staff', { cookie: adminCookie });
    assert.equal(list.status, 200);
    assert.equal(list.body.data.users.every((user) => !('passwordHash' in user)), true);
  });

  await t.test('QR login only issues a student session', async () => {
    const qrLogin = (email, candidatePassword, cookie) => request('/auth/qr-login', {
      method: 'POST', body: { email, password: candidatePassword }, cookie,
    });
    assert.equal((await qrLogin(adminEmail, 'wrong-password')).status, 401);
    for (const [email, cookie] of [[adminEmail, adminCookie], [staffEmail, staffCookie]]) {
      const rejected = await qrLogin(email, password, cookie);
      assert.equal(rejected.status, 403);
      assert.equal(rejected.body.code, 'QR_STUDENT_ONLY');
      assert.match(rejected.setCookie, /^campusfix_session=;/);
      assert.equal(rejected.body.data, undefined);
    }
    checkLogin(await qrLogin(studentEmail, password), 'student');
  });

  await t.test('invalid sessions and non-decimal account pagination are rejected', async () => {
    const wrongSignature = jwt.sign({ version: 0 }, randomBytes(40).toString('hex'), {
      issuer: 'campusfix', audience: 'campusfix-web', subject: student.id, expiresIn: '5m',
    });
    for (const cookie of ['campusfix_session=invalid', 'campusfix_session=' + wrongSignature]) {
      const result = await request('/auth/me', { cookie });
      assert.equal(result.status, 401);
      assert.match(result.setCookie, /^campusfix_session=;/);
      assert.deepEqual(Object.keys(result.body).sort(), ['message', 'success']);
    }
    for (const page of ['0', '1e1', '0x1', '1.5', '10001', '1&page=2']) {
      assert.equal((await request('/admin/students?page=' + page, { cookie: adminCookie })).status, 400);
    }
    assert.equal((await request('/admin/students?page=1', { cookie: adminCookie })).status, 200);
  });

  await t.test('production configuration adds Secure and only accepts the configured write origin', async (subtest) => {
    const productionOrigin = 'https://campusfix.example.test';
    const productionConfig = readAuthConfig({ JWT_SECRET: secret, NODE_ENV: 'production', CLIENT_URL: productionOrigin });
    const productionApp = createApp(productionConfig).listen(0, '127.0.0.1');
    subtest.after(() => productionApp.close());
    await once(productionApp, 'listening');
    const url = `http://127.0.0.1:${productionApp.address().port}/api/auth/login`;
    const loginFrom = (origin) => fetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: studentEmail, password }) });
    assert.equal((await loginFrom(origin)).status, 403);
    const result = await loginFrom(productionOrigin);
    assert.equal(result.status, 200);
    for (const attribute of ['Secure', 'HttpOnly', 'SameSite=Lax']) {
      assert.ok(result.headers.get('set-cookie').split('; ').includes(attribute));
    }
    assert.ok(result.headers.get('strict-transport-security'));
    const { data } = await result.json();
    assert.deepEqual(Object.keys(data).sort(), ['email', 'fullName', 'id', 'isActive', 'role', 'studentId']);
  });

  await t.test('deactivation, reactivation, expiry and logout revoke protected access', async () => {
    const patch = (body) => request(`/admin/staff/${staff.id}`, { method: 'PATCH', cookie: adminCookie, body });
    assert.equal((await patch({ role: 'admin' })).status, 400);
    assert.equal((await patch({ fullName: 'Updated Staff', isActive: false })).body.data.isActive, false);
    assert.equal((await login(staffEmail)).status, 401);
    assert.equal((await request('/auth/me', { cookie: staffCookie })).status, 401);
    assert.equal((await patch({ isActive: true })).body.data.isActive, true);
    assert.equal((await request('/auth/me', { cookie: staffCookie })).status, 401);
    assert.equal((await login(staffEmail)).body.data.fullName, 'Updated Staff');

    const expired = jwt.sign({ version: 0 }, secret, {
      issuer: 'campusfix', audience: 'campusfix-web', subject: student.id, expiresIn: -60,
    });
    const expiredResult = await request('/auth/me', { cookie: `campusfix_session=${expired}` });
    assert.equal(expiredResult.status, 401);
    assert.match(expiredResult.setCookie, /campusfix_session=;/);
    const logout = await request('/auth/logout', { method: 'POST', cookie: studentCookie });
    assert.equal(logout.status, 200);
    assert.match(logout.setCookie, /campusfix_session=;/);
    assert.equal((await request('/auth/me', { cookie: studentCookie })).status, 401);
    assert.equal((await login(studentEmail)).status, 200);
  });

  await t.test('login and registration enforce independent rate limits', async () => {
    const registrationAttempts = [];
    for (let i = 0; i < 12; i++) registrationAttempts.push(await request('/auth/register', { method: 'POST', body: {} }));
    assert.equal(registrationAttempts.at(-1).status, 429);
    const loginAttempts = [];
    for (let i = 0; i < 32; i++) loginAttempts.push(await login(studentEmail, ''));
    assert.equal(loginAttempts.at(-1).status, 429);
  });
});
