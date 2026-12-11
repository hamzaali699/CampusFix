import mongoose from 'mongoose';

export async function connectDatabase(uri, options = {}) {
  if (!uri) throw new Error('MONGO_URI is required');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, ...options });
}

export function createServerlessConnection(uri, connect = connectDatabase) {
  let connection;
  return function ensureDatabase() {
    connection ??= Promise.resolve().then(() => connect(uri, {
      maxPoolSize: 5,
      minPoolSize: 0,
      maxIdleTimeMS: 60000,
      autoCreate: false,
      autoIndex: false,
    })).catch((error) => {
      connection = undefined;
      throw error;
    });
    // After connection, the MongoDB driver's pool handles transient connection loss.
    return connection;
  };
}

export async function pingDatabase() {
  if (mongoose.connection.readyState !== 1) throw new Error('Database is disconnected');
  await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
}
