import { User, userData } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';
import { name, requireFields } from '../validators/accounts.js';

export async function updateStudentProfile(request, response) {
  requireFields(request.body, ['fullName']);
  const fullName = name(request.body.fullName);
  const user = await User.findOneAndUpdate(
    { _id: request.user.id, role: 'student', isActive: true },
    { $set: { fullName } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!user) throw new HttpError(401, 'Please sign in to continue.');
  response.json({ success: true, data: userData(user) });
}
