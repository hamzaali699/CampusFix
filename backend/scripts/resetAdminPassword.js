import mongoose from 'mongoose';
import { assertMaintenanceDatabase, connectMaintenanceDatabase, localMaintenanceTarget } from '../config/maintenanceTarget.js';
import { resetAdminPassword } from '../services/resetAdminPassword.js';
import { HttpError } from '../utils/httpError.js';

try {
  // Read credentials only from the current process. The env file supplies the database URI.
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  process.loadEnvFile();
  const target = localMaintenanceTarget(process.env.MONGO_URI);
  await connectMaintenanceDatabase(target);
  assertMaintenanceDatabase(mongoose.connection, target);
  await resetAdminPassword({ ADMIN_EMAIL, ADMIN_PASSWORD });
  console.log('Administrator password reset. Previous sessions have been invalidated.');
} catch (error) {
  if (error instanceof HttpError) console.error(error.message);
  else console.error('Administrator password reset failed.', error.name);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
