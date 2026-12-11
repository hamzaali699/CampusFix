import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { User, userData } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';
import { clearSession, readSession, setSession } from '../middleware/session.js';
import { campusId, email, name, password, requireFields } from '../validators/accounts.js';

const hashRounds = 12;
let dummyHash;

export function hashPassword(value) {
  return bcrypt.hash(value, hashRounds);
}

export async function register(request, response) {
  const body = request.body;
  requireFields(body, ['fullName', 'email', 'studentId', 'password', 'confirmPassword']);
  const fullName = name(body.fullName);
  const normalizedEmail = email(body.email);
  const studentId = campusId(body.studentId, 'Student ID');
  const secret = password(body.password);
  if (secret !== body.confirmPassword) throw new HttpError(400, 'Passwords must match.');
  const user = await User.create({
    fullName, email: normalizedEmail, studentId, role: 'student', passwordHash: await hashPassword(secret),
  });
  response.status(201).json({ success: true, data: userData(user) });
}

export function login(config, { studentOnly = false } = {}) {
  return async (request, response) => {
    const body = request.body;
    requireFields(body, ['email', 'password']);
    const normalizedEmail = email(body.email);
    if (typeof body.password !== 'string' || !body.password || Buffer.byteLength(body.password) > 72) {
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash +sessionVersion');
    const hash = user?.passwordHash ?? await (dummyHash ??= hashPassword(randomBytes(24).toString('hex')));
    const valid = await bcrypt.compare(body.password, hash);
    if (!user?.isActive || !valid) throw new HttpError(401, 'Email or password is incorrect.');
    if (studentOnly && user.role !== 'student') {
      clearSession(response, config);
      return response.status(403).json({
        success: false, code: 'QR_STUDENT_ONLY', message: 'Only student accounts can submit campus reports through QR codes.',
      });
    }
    setSession(response, user, config);
    response.json({ success: true, data: userData(user) });
  };
}

export function logout(config) {
  return async (request, response) => {
    const session = readSession(request, config);
    if (session) {
      await User.updateOne({ _id: session.sub, sessionVersion: session.version }, { $inc: { sessionVersion: 1 } });
    }
    clearSession(response, config);
    response.json({ success: true });
  };
}

export function currentUser(request, response) {
  response.json({ success: true, data: userData(request.user) });
}
