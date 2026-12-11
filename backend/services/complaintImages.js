import { extname } from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import { HttpError } from '../utils/httpError.js';

const formats = { '.jpg': 'jpeg', '.jpeg': 'jpeg', '.png': 'png', '.webp': 'webp' };
const contentTypes = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export const hostedImageBytes = 4000000;
export const hostedMultipartBytes = 4250000;

export function receiveComplaintImage(maxFileSizeMb, hosted) {
  const maximumBytes = Math.min(maxFileSizeMb * 1024 * 1024, hosted ? hostedImageBytes : Infinity);
  const sizeLabel = hosted ? `${maximumBytes} bytes` : `${maxFileSizeMb} MB`;
  const tooLarge = () => new HttpError(413, `The photograph must be ${sizeLabel} or smaller.`);
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maximumBytes + 1, files: 1, fields: 5, fieldSize: 10000 },
  }).single('image');
  return (request, response, next) => {
    if (hosted && request.is('multipart/form-data')) {
      const length = request.get('Content-Length');
      if (!/^\d+$/.test(length ?? '') || request.get('Transfer-Encoding')) {
        return next(new HttpError(411, 'A known multipart request size is required. Retry with a smaller photograph.'));
      }
      if (Number(length) > hostedMultipartBytes) {
        return next(new HttpError(413, 'The complete photograph upload is too large.'));
      }
    }
    return parse(request, response, (error) => {
      if (error?.code === 'LIMIT_FILE_SIZE') return next(tooLarge());
      if (error) return next(new HttpError(400, 'Invalid photograph upload or form fields.'));
      if (request.file?.size > maximumBytes) return next(tooLarge());
      next();
    });
  };
}

export async function encodeComplaintImage(file) {
  if (!file) return undefined;
  const expected = formats[extname(file.originalname).toLowerCase()];
  if (!expected || file.mimetype !== contentTypes[expected]) {
    throw new HttpError(400, 'Choose a JPEG, PNG or WebP photograph.');
  }
  try {
    const image = sharp(file.buffer, { limitInputPixels: 25_000_000, failOn: 'warning' });
    const metadata = await image.metadata();
    if (metadata.format !== expected || (metadata.pages ?? 1) !== 1) throw new Error('Invalid photograph');
    // Decode and re-encode so metadata and unrecognized trailing content are discarded.
    return await image.autoOrient().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 }).toBuffer();
  } catch {
    throw new HttpError(400, 'The photograph must be a valid, single-frame JPEG, PNG or WebP image.');
  }
}
