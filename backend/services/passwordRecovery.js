import { createHash, randomBytes } from 'node:crypto';
import { recoveryFields, User } from '../models/User.js';
import { hashPassword } from '../controllers/auth.js';
import { HttpError } from '../utils/httpError.js';
import { password } from '../validators/accounts.js';

const digest = (token) => createHash('sha256').update(token).digest('hex');
const invalidToken = () => new HttpError(400, 'This password reset link is invalid or expired.');

export async function issueReset(email, recovery, takeDeliverySlot) {
  const token = randomBytes(32).toString('base64url');
  const resetDigest = digest(token);
  const now = new Date();
  const resetResendAt = new Date(now.getTime() + 2 * 60_000);
  const account = await User.findOneAndUpdate({
    email, isActive: true,
    $or: [{ resetResendAt: { $exists: false } }, { resetResendAt: { $lte: now } }],
  }, { $set: { resetResendAt } }).select('_id +sessionVersion');
  if (!account || !await takeDeliverySlot()) return;

  const issued = await User.updateOne({
    _id: account._id, email, isActive: true, resetResendAt, sessionVersion: account.sessionVersion,
  }, { $set: { resetDigest, resetExpiresAt: new Date(Date.now() + 15 * 60_000) } });
  if (!issued.modifiedCount) return;

  const removeIssuedToken = () => User.updateOne(
    { _id: account._id, resetDigest }, { $unset: { resetDigest: 1, resetExpiresAt: 1 } },
  );
  const url = new URL('/reset-password', recovery.origin);
  url.hash = new URLSearchParams({ token }).toString();
  if (await recovery.send(email, url.href) === 'rejected') await removeIssuedToken();
}

export async function consumeReset(token, newPassword) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw invalidToken();
  const filter = { resetDigest: digest(token), isActive: true };
  const account = await User.findOne({ ...filter, resetExpiresAt: { $gt: new Date() } })
    .select('role +sessionVersion');
  if (!account) throw invalidToken();

  const passwordHash = await hashPassword(password(newPassword, account.role === 'student' ? 8 : 12));
  const result = await User.updateOne({
    ...filter, _id: account._id, sessionVersion: account.sessionVersion, resetExpiresAt: { $gt: new Date() },
  }, {
    $set: { passwordHash }, $inc: { sessionVersion: 1 }, $unset: recoveryFields,
  });
  if (!result.modifiedCount) throw invalidToken();
}
