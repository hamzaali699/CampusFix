import mongoose from 'mongoose';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { createApp, frontendDirectory } from './app.js';
import { connectDatabase, pingDatabase } from './config/db.js';
import { readAuthConfig, readMaxFileSizeMb } from './config/auth.js';
import { readPasswordRecovery } from './config/passwordRecovery.js';
import { User } from './models/User.js';
import { Notification } from './models/Notification.js';
import { Category } from './models/Category.js';
import { Location } from './models/Location.js';
import { Complaint } from './models/Complaint.js';
import { Feedback } from './models/Feedback.js';
import { startComplaintNotificationRetry } from './services/complaintNotifications.js';
import { readImageStorageMode } from './services/imageStorage.js';

try {
  try {
    process.loadEnvFile();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const authConfig = readAuthConfig(process.env);
  const imageStorage = readImageStorageMode(process.env.IMAGE_STORAGE, authConfig.secure);
  if (authConfig.secure) await access(join(frontendDirectory, 'index.html'));
  const maxFileSizeMb = readMaxFileSizeMb(process.env);
  await connectDatabase(process.env.MONGO_URI);
  await pingDatabase();
  await Promise.all([User.init(), Notification.init(), Category.init(), Location.init(), Complaint.init(), Feedback.init()]);
  const port = Number(process.env.PORT || 5000);
  const host = process.env.HOST || (authConfig.secure ? '0.0.0.0' : '127.0.0.1');
  const trustProxy = authConfig.secure && process.env.TRUST_PROXY === '1';
  const recovery = readPasswordRecovery(process.env, authConfig);
  const server = createApp(authConfig, { trustProxy, maxFileSizeMb, imageStorage, recovery }).listen(port, host, () => {
    console.log(`CampusFix API listening on http://${host}:${port}. MongoDB ping succeeded.`);
  });
  const stopRetry = startComplaintNotificationRetry();

  server.on('error', async (error) => {
    stopRetry();
    console.error('API listener failed.', error.code || error.name);
    await mongoose.disconnect();
    process.exitCode = 1;
  });

  async function shutdown() {
    stopRetry();
    server.close(async () => {
      await mongoose.disconnect();
    });
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  console.error('CampusFix startup failed.', error.name);
  await mongoose.disconnect();
  process.exitCode = 1;
}
