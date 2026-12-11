import { hashPassword } from '../controllers/auth.js';
import { recoveryFields, User } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';
import { email, password } from '../validators/accounts.js';

export async function resetAdminPassword(env, accounts = User) {
  const adminEmail = email(env.ADMIN_EMAIL);
  const newPassword = password(env.ADMIN_PASSWORD, 12);
  const result = await accounts.updateOne(
    { email: adminEmail, role: 'admin' },
    { $set: { passwordHash: await hashPassword(newPassword) }, $inc: { sessionVersion: 1 }, $unset: recoveryFields },
  );
  if (!result.matchedCount) throw new HttpError(404, 'No administrator matches that email address.');
}
