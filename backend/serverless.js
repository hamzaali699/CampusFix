import { createApp } from './app.js';
import { readAuthConfig, readMaxFileSizeMb } from './config/auth.js';
import { readPasswordRecovery } from './config/passwordRecovery.js';
import { createServerlessConnection } from './config/db.js';
import mongoose from 'mongoose';
import { createIndexReadiness, manageIndexes } from './services/databaseIndexes.js';

export function createServerlessHandler(env) {
  let app;
  return function handler(request, response) {
    if (!app) {
      try {
        const auth = readAuthConfig(env);
        if (!auth.secure || !env.MONGO_URI) throw new Error('Hosted configuration is incomplete.');
        app = createApp(auth, {
          imageStorage: env.IMAGE_STORAGE,
          maxFileSizeMb: readMaxFileSizeMb(env),
          serveFrontend: false,
          recovery: readPasswordRecovery(env, auth),
          ensureDatabase: createServerlessConnection(env.MONGO_URI),
          hosted: {
            onVercel: env.VERCEL === '1',
            ensureIndexes: createIndexReadiness(() => manageIndexes(mongoose.connection.db)),
          },
        });
      } catch {
        response.writeHead(503, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        response.end(JSON.stringify({ success: false, message: 'Service unavailable' }));
        return;
      }
    }
    return app(request, response);
  };
}
