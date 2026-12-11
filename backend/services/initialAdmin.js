import { User } from '../models/User.js';
import { hashPassword } from '../controllers/auth.js';
import { email, name, password } from '../validators/accounts.js';

const initialAdminId = 'cafef1000000000000000001';

export async function initializeAdmin(env) {
  const existing = await User.exists({ role: 'admin' });
  if (existing) return false;
  const fullName = name(env.ADMIN_NAME);
  const normalizedEmail = email(env.ADMIN_EMAIL);
  const passwordHash = await hashPassword(password(env.ADMIN_PASSWORD, 12));
  try {
    await User.create({ _id: initialAdminId, fullName, email: normalizedEmail, passwordHash, role: 'admin' });
    return true;
  } catch (error) {
    if (error.code === 11000 && await User.exists({ _id: initialAdminId, role: 'admin' })) return false;
    throw error;
  }
}
