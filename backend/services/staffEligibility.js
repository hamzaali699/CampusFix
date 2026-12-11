import mongoose from 'mongoose';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Category } from '../models/Category.js';
import { Complaint } from '../models/Complaint.js';
import { User } from '../models/User.js';
import { HttpError } from '../utils/httpError.js';

let lastWrite = Promise.resolve();
const hostedContext = new AsyncLocalStorage();
export const eligibilityGuards = 'eligibility_guards';

export function hostedEligibility(request, response, next) {
  hostedContext.run(true, next);
}

export function withEligibilityWrite(write) {
  if (hostedContext.getStore()) return coordinatedWrite(write);
  // The local server runs one process. Queue writes that can affect assignment eligibility.
  const next = lastWrite.then(write);
  lastWrite = next.catch(() => {});
  return next;
}

export async function coordinatedWrite(write) {
  // Mongoose attaches the transaction session to queries inside this callback.
  mongoose.set('transactionAsyncLocalStorage', true);
  try {
    return await mongoose.connection.transaction(async (session) => {
      const guard = await mongoose.connection.db.collection(eligibilityGuards)
        .updateOne({ _id: 'complaint-eligibility' }, { $inc: { version: 1 } }, { session });
      if (guard.matchedCount !== 1) throw new HttpError(503, 'Assignment coordination is unavailable.');
      return write();
    }, { timeoutMS: 5000, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.code === 20) throw new HttpError(503, 'Assignment coordination requires a replica set.');
    if (error.code === 50 || error.name === 'MongoOperationTimeoutError' ||
        error.hasErrorLabel?.('UnknownTransactionCommitResult') || error.hasErrorLabel?.('TransientTransactionError')) {
      throw new HttpError(503, 'The change could not be confirmed. Refresh before retrying.', { cause: error });
    }
    throw error;
  }
}

export async function validateSpecialization(value) {
  if (value === null) return null;
  if (!mongoose.isObjectIdOrHexString(value) || !await Category.exists({ _id: value, isActive: true })) {
    throw new HttpError(400, 'Choose an active category for the specialization.');
  }
  return value;
}

export async function protectStaffAssignments(staff, changes) {
  const previous = staff.specialization ? String(staff.specialization) : null;
  const changesCategory = 'specialization' in changes && changes.specialization !== previous;
  const deactivates = changes.isActive === false && staff.isActive;
  if (!changesCategory && !deactivates) return;

  if (await Complaint.exists({
    assignedStaff: staff.id,
    status: { $in: ['Assigned', 'In Progress'] },
    ...(deactivates ? {} : { category: { $ne: changes.specialization } }),
  })) {
    throw new HttpError(409, 'This staff member has active assignments that would be affected by this change.');
  }
  if (!staff.isActive || !previous || !await Category.exists({ _id: previous, isActive: true })) return;
  const pending = await Complaint.exists({ category: previous, status: 'Pending' });
  const anotherSpecialist = pending && await User.exists({
    _id: { $ne: staff.id }, role: 'staff', specialization: previous, isActive: true,
  });
  if (pending && !anotherSpecialist) {
    throw new HttpError(409, 'Keep an active specialist for Pending complaints in this category before making this change.');
  }
}
