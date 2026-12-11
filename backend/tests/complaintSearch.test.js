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
import { Location } from '../models/Location.js';
import { User } from '../models/User.js';

test('Module 6 complaint search combines filters and preserves role scope', async (t) => {
  const secret = randomBytes(36).toString('hex');
  const stamp = randomBytes(5).toString('hex');
  const objectId = () => new mongoose.Types.ObjectId();
  const [student, otherStudent, staff, otherStaff, admin] = Array.from({ length: 5 }, objectId);
  const [category, otherCategory, west, east, hidden] = Array.from({ length: 5 }, objectId);
  const users = [student, otherStudent, staff, otherStaff, admin];

  await connectDatabase('mongodb://127.0.0.1:27017/campusfix_test');
  t.after(async () => {
    try {
      assert.equal(mongoose.connection.name, 'campusfix_test');
      await Complaint.deleteMany({ student: { $in: [student, otherStudent] } });
      await User.deleteMany({ _id: { $in: users } });
      await Category.deleteMany({ _id: { $in: [category, otherCategory] } });
      await Location.deleteMany({ _id: { $in: [west, east, hidden] } });
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([User.init(), Complaint.init(), Category.init(), Location.init()]);
  const passwordHash = await hashPassword(randomBytes(18).toString('hex'));
  await User.insertMany(users.map((_id, i) => ({
    _id, fullName: `Search Fixture ${i}`, email: `s6-${stamp}-${i}@example.test`, passwordHash,
    role: ['student', 'student', 'staff', 'staff', 'admin'][i],
    ...(i < 2 ? { studentId: `S6-${stamp}-${i}` } : i < 4 ? { staffId: `S6-${stamp}-${i}` } : {}),
  })));
  await Category.insertMany([
    { _id: category, name: 'Historical Projectors', normalizedName: `projectors-${stamp}`, isActive: false },
    { _id: otherCategory, name: 'Private Fixture Category', normalizedName: `private-${stamp}` },
  ]);
  await Location.insertMany([west, east, hidden].map((_id, i) => ({
    _id, locationCode: `S6-${stamp}-${i}`, building: ['West Building', 'East Building', 'Private Building'][i],
    room: ['Room [17]', 'Room [17]', 'Private Room'][i], displayName: ['West Media Laboratory', 'East Studio', 'Private Laboratory'][i],
    normalizedKey: `search-${stamp}-${i}`, isActive: i !== 0,
  })));

  const ids = Array.from({ length: 3 }, () => 'CF-2026-' + randomBytes(3).toString('hex').toUpperCase());
  await Complaint.insertMany([
    { title: 'Projector [HD] flickers .*', student, assignedStaff: staff, status: 'Resolved', location: west, category },
    { title: 'Projector power issue', student, status: 'Pending', location: east, category },
    { title: 'Projector hidden fixture', student: otherStudent, assignedStaff: otherStaff, status: 'Assigned', location: hidden,
      category: otherCategory },
  ].map((record, i) => ({ ...record, complaintId: ids[i], description: 'Fixture',
    statusHistory: [{ toStatus: 'Pending', actor: record.student }] })));

  const server = createApp(readAuthConfig({ JWT_SECRET: secret })).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  async function get(user, query = '') {
    const token = jwt.sign({ version: 0 }, secret, {
      issuer: 'campusfix', audience: 'campusfix-web', subject: String(user), expiresIn: '5m',
    });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/complaints?${query}`, {
      headers: { Cookie: `campusfix_session=${token}` },
    });
    return { status: response.status, data: (await response.json()).data };
  }
  const params = (value) => new URLSearchParams(value).toString();

  for (const search of [ids[0].toLowerCase(), ids[0].slice(0, -1), 'Projector [HD] flickers .*', '  PROJECTOR [hd] ',
    'West Media', 'west media laboratory', 'Me La', `S6-${stamp}-0`, '.*', '[HD]']) {
    const { data } = await get(student, params({ search }));
    assert.deepEqual(data.items.map((item) => item.complaintId), [ids[0]], search);
    assert.equal(data.total, 1);
  }
  for (const search of [ids[0].slice(3), `${stamp}-0`, 'edia', 'jector', 'Laboratory Media']) {
    assert.equal((await get(student, params({ search }))).data.total, 0, search);
  }

  for (const filter of [
    { category: String(category), status: 'Resolved' }, { building: 'west building' }, { room: 'Room [17]', building: 'West Building' },
    { search: 'projector', category: String(category), status: 'Resolved', building: 'West Building', room: 'Room [17]' },
    { search: 'West Media', building: 'West Building', room: 'Room [17]' },
  ]) assert.deepEqual((await get(student, params(filter))).data.items.map((item) => item.complaintId), [ids[0]]);
  assert.equal((await get(student, params({ room: 'Room [17]' }))).data.total, 2);
  assert.equal((await get(student, params({ search: 'West Media', building: 'East Building' }))).data.total, 0);
  assert.equal((await get(student, params({ search: 'not a real fixture' }))).data.total, 0);
  assert.equal((await get(student, 'search=%20%20')).data.total, 2);
  assert.equal((await get(student, 'page=2')).data.total, 2);
  assert.equal((await get(student, 'page=2')).data.items.length, 0);

  for (const query of ['status=Unknown', 'category=invalid', 'page=1&page=2', 'page=0',
    'search=x&search=y', 'status%5B%24ne%5D=Resolved', 'includeFilters=true', 'search=' + 'x'.repeat(121)]) {
    assert.equal((await get(student, query)).status, 400, query);
  }
  assert.equal((await get(staff, 'status=Pending')).status, 400);
  assert.equal((await get(student, params({ search: ids[2] }))).data.total, 0);
  assert.equal((await get(staff, params({ search: ids[2] }))).data.total, 0);
  assert.equal((await get(staff, 'search=Projector')).data.total, 1);
  assert.equal((await get(otherStaff, params({ search: ids[0] }))).data.total, 0);

  const studentData = (await get(student, 'includeFilters=1&search=impossible-match')).data;
  assert.equal(studentData.total, 0);
  assert.deepEqual(studentData.filters.categories.map((entry) => entry._id), [String(category)]);
  assert.deepEqual(studentData.filters.locations.map((entry) => entry.building), ['East Building', 'West Building']);
  const staffData = (await get(staff, 'includeFilters=1')).data;
  assert.deepEqual(staffData.filters.locations.map((entry) => entry.building), ['West Building']);
  const adminData = (await get(admin, params({ search: ids[2], includeFilters: '1' }))).data;
  assert.equal(adminData.total, 1);
  assert.ok(adminData.filters.locations.some((entry) => entry.building === 'Private Building'));

  await t.test('title prefixes match whole-word beginnings and consecutive terms across roles', async () => {
    const titles = ['Door Break', 'Door Broke', 'Window Broke', 'Fan Damage'];
    const examples = await Complaint.insertMany(titles.map((title) => ({
      title, student: otherStudent, assignedStaff: otherStaff, category: otherCategory, location: hidden,
      complaintId: 'CF-2026-' + randomBytes(3).toString('hex').toUpperCase(), description: 'Prefix fixture',
      status: 'Assigned', statusHistory: [{ toStatus: 'Pending', actor: otherStudent }],
    })));
    const fixtureIds = new Set(examples.map((item) => item.id));
    const cases = [
      ['D', [0, 1, 3]], ['Do', [0, 1]], ['Door', [0, 1]], ['Door Br', [0, 1]],
      ['Door Bro', [1]], ['F', [3]], ['Fan', [3]], ['FAN', [3]], ['Da', [3]], ['Damage', [3]],
      ['DAMAGE', [3]], ['fan damage', [3]], ['fAn DaMaGe', [3]], ['Fan   Da', [3]], ['Do Br', [0, 1]],
      ['Broke', [1, 2]], ['W', [2]], ['Window Bro', [2]], ['E', []], ['N', []], ['mage', []],
      ['Damage Fan', []], ['Door Fan', []], ['  ', [0, 1, 2, 3]],
    ];
    for (const [search, expected] of cases) {
      const { data } = await get(otherStudent, params({ search }));
      const matches = data.items.filter((item) => fixtureIds.has(item.id)).map((item) => item.title).sort();
      assert.deepEqual(matches, expected.map((index) => titles[index]).sort(), search);
    }
    for (const role of [otherStudent, otherStaff, admin]) {
      const result = await get(role, params({ search: 'fAn Da', status: 'Assigned', category: String(otherCategory) }));
      assert.deepEqual(result.data.items.map((item) => item.title), ['Fan Damage']);
      assert.equal(result.data.total, 1);
    }
    for (const role of [student, staff]) assert.equal((await get(role, 'search=fan+da')).data.total, 0);
  });
});
