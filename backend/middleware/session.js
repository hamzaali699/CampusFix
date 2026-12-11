import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';

const cookieName = 'campusfix_session';
const jwtScope = { issuer: 'campusfix', audience: 'campusfix-web' };

function cookieOptions(config) {
  return { httpOnly: true, sameSite: 'lax', secure: config.secure, path: '/' };
}

export function setSession(response, user, config) {
  const token = jwt.sign({ version: user.sessionVersion }, config.secret, {
    ...jwtScope, algorithm: 'HS256', subject: user.id, expiresIn: config.expiresIn,
  });
  const { exp, iat } = jwt.decode(token);
  response.cookie(cookieName, token, { ...cookieOptions(config), maxAge: (exp - iat) * 1000 });
}

export function clearSession(response, config) {
  response.clearCookie(cookieName, cookieOptions(config));
}

export function readSession(request, config) {
  try {
    const payload = jwt.verify(request.cookies[cookieName], config.secret, {
      ...jwtScope, algorithms: ['HS256'],
    });
    if (mongoose.isObjectIdOrHexString(payload.sub) && Number.isInteger(payload.version)) return payload;
  } catch {
    // Missing, invalid and expired cookies all require a new sign-in.
  }
  return null;
}

export function requireSession(config) {
  return async (request, response, next) => {
    const session = readSession(request, config);
    const user = session && await User.findOne({
      _id: session.sub, sessionVersion: session.version, isActive: true,
    });
    if (!user) {
      clearSession(response, config);
      throw new HttpError(401, 'Please sign in to continue.');
    }
    request.user = user;
    next();
  };
}

export function requireRole(role) {
  return (request, _response, next) => {
    if (request.user.role !== role) throw new HttpError(403, 'This account cannot access that page.');
    next();
  };
}
