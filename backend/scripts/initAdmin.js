import mongoose from 'mongoose';
import { assertMaintenanceDatabase, connectMaintenanceDatabase, localMaintenanceTarget } from '../config/maintenanceTarget.js';
import { User } from '../models/User.js';
import { initializeAdmin } from '../services/initialAdmin.js';
import { HttpError } from '../utils/httpError.js';

try {
  process.loadEnvFile();
  const target = localMaintenanceTarget(process.env.MONGO_URI);
  await connectMaintenanceDatabase(target);
  assertMaintenanceDatabase(mongoose.connection, target);
  await User.createIndexes();
  const created = await initializeAdmin(process.env);
  console.log(created ? 'Initial administrator created.' : 'An administrator already exists.');
} catch (error) {
  if (error instanceof HttpError) console.error(error.message);
  else if (error.code === 11000) console.error('The administrator email is already in use.');
  else console.error('Administrator setup failed.', error.name);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
