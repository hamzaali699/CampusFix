import mongoose from 'mongoose';
import { assertMaintenanceDatabase, connectMaintenanceDatabase, indexMaintenanceTarget } from '../config/maintenanceTarget.js';
import { manageIndexes } from '../services/databaseIndexes.js';

try {
  const target = indexMaintenanceTarget(process.argv.slice(2), process.env);
  await connectMaintenanceDatabase(target);
  assertMaintenanceDatabase(mongoose.connection, target);
  await manageIndexes(mongoose.connection.db, target.provision);
  console.log('Required MongoDB indexes and coordination guard verified.');
} catch (error) {
  const safe = /^(Missing index:|Conflicting index:|Missing complaint eligibility guard\.)/.test(error.message);
  console.error(safe ? error.message : 'Index check failed. Confirm the authorized target, permissions and existing index constraints.');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
