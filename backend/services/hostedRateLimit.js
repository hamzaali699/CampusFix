import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { ipKeyGenerator } from 'express-rate-limit';
import mongoose from 'mongoose';
import { HttpError } from '../utils/httpError.js';

export const authCounters = 'auth_attempt_counters';
const windowMs = 15 * 60 * 1000;

export function hostedClientKey(headers, onVercel) {
  const ip = onVercel && headers['x-vercel-forwarded-for'];
  return typeof ip === 'string' && !ip.includes('%') && isIP(ip) ? ipKeyGenerator(ip) : 'unknown-client';
}

export async function countAuthAttempt(collection, key, limit, now = Date.now(), duration = windowMs) {
  const window = Math.floor(now / duration);
  const expiresAt = new Date((window + 1) * duration);
  const filter = { _id: `${key}:${window}` };
  const update = [{ $set: {
    expiresAt, hits: { $min: [limit + 1, { $add: [{ $ifNull: ['$hits', 0] }, 1] }] },
  } }];
  let counter;
  try {
    counter = await collection.findOneAndUpdate(filter, update, { upsert: true, returnDocument: 'after' });
  } catch (error) {
    if (error.code !== 11000) throw error;
    counter = await collection.findOneAndUpdate(filter, update, { returnDocument: 'after' });
  }
  return { allowed: counter.hits <= limit, retryAfter: Math.max(1, Math.ceil((expiresAt - now) / 1000)) };
}

export function hostedAuthLimit(secret, onVercel, policy, limit, { countAccount = true } = {}) {
  return async (request, response, next) => {
    let result;
    try {
      const db = mongoose.connection.db;
      const collection = db.collection(authCounters);
      const count = (kind, id) => countAuthAttempt(collection,
        createHmac('sha256', secret).update(JSON.stringify([policy, kind, id])).digest('hex'), limit);
      result = await count('client', hostedClientKey(request.headers, onVercel));
      const email = request.body?.email;
      if (countAccount && result.allowed && typeof email === 'string' && email.length <= 254 && email.trim()) {
        result = await count('account', email.trim().toLowerCase());
      }
    } catch {
      throw new HttpError(503, 'Sign-in protection is temporarily unavailable.');
    }
    if (!result.allowed) {
      response.set('Retry-After', String(result.retryAfter));
      throw new HttpError(429, 'Too many attempts. Please try again later.');
    }
    next();
  };
}

export async function takeRecoveryDeliverySlot() {
  // Bound both bursts and daily volume across instances, including failed sends.
  const collection = mongoose.connection.db.collection(authCounters);
  const now = Date.now();
  const burst = await countAuthAttempt(collection, 'password-recovery-delivery', 5, now);
  if (!burst.allowed) return false;
  const daily = await countAuthAttempt(collection, 'password-recovery-delivery-daily', 40, now, 24 * 60 * 60_000);
  return daily.allowed;
}
