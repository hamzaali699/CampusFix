import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pingDatabase } from './config/db.js';
import { accountRoutes } from './routes/accounts.js';
import { apiError, HttpError } from './utils/httpError.js';
import { complaintUploadsDirectory, createImageStore, readImageStorageMode, repairUploadsDirectory } from './services/imageStorage.js';
import { hostedImageBytes } from './services/complaintImages.js';
import { hostedEligibility } from './services/staffEligibility.js';

export const frontendDirectory = fileURLToPath(new URL('../frontend/dist/', import.meta.url));

export function createApp(authConfig, {
  uploadsDirectory = complaintUploadsDirectory, repairsDirectory = repairUploadsDirectory,
  trustProxy = false, maxFileSizeMb = 5, imageStorage,
  serveFrontend = authConfig.secure, ensureDatabase, hosted, recovery,
} = {}) {
  const mode = readImageStorageMode(imageStorage, authConfig.secure);
  const images = createImageStore(mode, uploadsDirectory, hosted ? hostedImageBytes : Infinity);
  const repairs = createImageStore(mode, repairsDirectory, hosted ? hostedImageBytes : Infinity);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy ? 1 : false);
  app.use(helmet({
    strictTransportSecurity: authConfig.secure,
    contentSecurityPolicy: { directives: { imgSrc: ["'self'", 'data:', 'blob:'] } },
  }));

  app.get('/api/health', async (_request, response) => {
    response.set('Cache-Control', 'no-store');
    try {
      if (ensureDatabase) await ensureDatabase();
      await pingDatabase();
      response.json({ success: true, message: 'CampusFix is ready', data: { database: 'connected' } });
    } catch {
      response.status(503).json({
        success: false,
        message: 'Database unavailable',
        data: { database: 'unavailable' },
      });
    }
  });

  app.get('/api/upload-policy', (_request, response) => {
    response.set('Cache-Control', 'no-store').json({ success: true, data: {
      maxImageBytes: Math.min(maxFileSizeMb * 1024 * 1024, hosted ? hostedImageBytes : Infinity),
    } });
  });

  app.use('/api', (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method) &&
        !authConfig.allowedOrigins.has(request.get('Origin'))) {
      throw new HttpError(403, 'Request origin is not allowed.');
    }
    next();
  }, express.json({ limit: '16kb' }), cookieParser(), async (request, _response, next) => {
    if (!recovery && request.method === 'POST' && /^\/auth\/(?:forgot|reset)-password\/?$/i.test(request.path)) {
      throw new HttpError(503, 'Password recovery is temporarily unavailable.');
    }
    try {
      if (ensureDatabase) await ensureDatabase();
    } catch {
      throw new HttpError(503, 'Database unavailable');
    }
    if (hosted && (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) ||
        /^\/notifications(?:\/|$)/i.test(request.path))) {
      try {
        await hosted.ensureIndexes();
      } catch {
        throw new HttpError(503, 'Database writes are temporarily unavailable.');
      }
    }
    next();
  },
  ...(hosted ? [hostedEligibility] : []),
  accountRoutes(authConfig, images, repairs, maxFileSizeMb, hosted, recovery), notFound);

  if (serveFrontend) {
    app.use(express.static(frontendDirectory, { index: false }));
    app.get('/{*route}', (request, response, next) => {
      if (extname(request.path) || /^\/(assets|images|uploads|backend)(\/|$)/i.test(request.path) ||
          !request.accepts('html')) return next();
      response.set('Cache-Control', 'no-cache');
      response.sendFile('index.html', { root: frontendDirectory, cacheControl: false }, (error) => {
        if (error) next(error);
      });
    });
  }
  app.use(notFound);
  app.use(apiError);

  function notFound(_request, response) {
    response.status(404).json({ success: false, message: 'Route not found' });
  }

  return app;
}
