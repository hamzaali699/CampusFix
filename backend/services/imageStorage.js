import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { Complaint } from '../models/Complaint.js';
import { HttpError } from '../utils/httpError.js';
import { encodeComplaintImage } from './complaintImages.js';

export const complaintUploadsDirectory = fileURLToPath(new URL('../uploads/complaints/', import.meta.url));
export const repairUploadsDirectory = fileURLToPath(new URL('../uploads/repairs/', import.meta.url));
export const imageBucketName = 'campusfixImages';
const filenamePattern = /^[a-f0-9-]{36}\.webp$/;
const notFound = () => new HttpError(404, 'Photograph not found.');

export function readImageStorageMode(value, production) {
  const mode = value ?? (production ? 'gridfs' : 'local');
  if ((mode !== 'local' && mode !== 'gridfs') || (production && mode !== 'gridfs')) {
    throw new Error('IMAGE_STORAGE must be local or gridfs. Production requires gridfs.');
  }
  return mode;
}

function bucket() {
  if (mongoose.connection.readyState !== 1) throw new HttpError(503, 'Photograph storage is unavailable.');
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: imageBucketName });
}

function reportCleanupFailure(error) {
  console.error('Could not clean up a complaint photograph.', error.code || error.name);
}

async function removeGridFile(storage, id) {
  try {
    await storage.delete(id);
  } catch (error) {
    // The driver also deletes chunks when no file document exists.
    if (error.name !== 'MongoRuntimeError' || !error.message.startsWith('File not found for id ')) throw error;
  }
}

export function createImageStore(mode, directory, maximumEncodedBytes = Infinity) {
  async function store(file) {
    const encoded = await encodeComplaintImage(file);
    if (!encoded) return undefined;
    if (encoded.length > maximumEncodedBytes) throw new HttpError(413, 'Choose a smaller or lower-resolution photograph.');
    const filename = `${randomUUID()}.webp`;
    if (mode === 'gridfs') {
      const storage = bucket();
      const fileId = new mongoose.Types.ObjectId();
      const upload = storage.openUploadStreamWithId(fileId, filename, { metadata: { contentType: 'image/webp' } });
      try {
        // Write one bounded segment at a time so the driver can apply backpressure.
        await pipeline((async function* () {
          for (let offset = 0; offset < encoded.length; offset += upload.chunkSizeBytes) {
            yield encoded.subarray(offset, offset + upload.chunkSizeBytes);
          }
        })(), upload);
      } catch (error) {
        try {
          await removeGridFile(storage, fileId);
        } catch (cleanupError) {
          reportCleanupFailure(cleanupError);
        }
        throw error;
      }
      return { filename, size: encoded.length, fileId };
    }

    await mkdir(directory, { recursive: true });
    const path = join(directory, filename);
    try {
      await writeFile(path, encoded, { flag: 'wx' });
    } catch (error) {
      if (error.code !== 'EEXIST') await rm(path, { force: true }).catch(reportCleanupFailure);
      throw error;
    }
    return { filename, size: encoded.length };
  }

  async function discard(image, writeError) {
    if (!image) return;
    // The server can commit after the client loses its connection. Preserve the file
    // when the write outcome is uncertain so a late commit cannot reference a deleted file.
    if (writeError?.cause || (writeError && !(writeError instanceof HttpError || writeError instanceof mongoose.Error.ValidationError ||
        [11000, 121].includes(writeError.code)))) return;
    try {
      if (image.fileId && !mongoose.isObjectIdOrHexString(image.fileId)) return;
      if (!image.fileId && (mode === 'gridfs' || !filenamePattern.test(image.filename))) return;
      const key = image.fileId ? 'fileId' : 'filename';
      if (await Complaint.exists({ $or: [
        { [`complaintImage.${key}`]: image[key] }, { [`afterRepairImage.${key}`]: image[key] },
      ] })) return;
      if (image.fileId) await removeGridFile(bucket(), new mongoose.Types.ObjectId(image.fileId));
      else await rm(join(directory, image.filename), { force: true });
    } catch (error) {
      reportCleanupFailure(error);
    }
  }

  async function send(image, response, next) {
    if (!image) throw notFound();
    if (image.fileId != null) {
      if (!mongoose.isObjectIdOrHexString(image.fileId)) throw notFound();
      const storage = bucket();
      const id = new mongoose.Types.ObjectId(image.fileId);
      const file = await storage.find({ _id: id }).next();
      if (!file || file.length !== image.size) throw notFound();
      response.type('image/webp').set('Content-Length', String(file.length));
      if (response.req.method === 'HEAD') return response.end();
      await pipeline(storage.openDownloadStream(id), response);
      return;
    }
    if (!filenamePattern.test(image.filename)) throw notFound();
    response.type('image/webp').sendFile(join(directory, image.filename), { cacheControl: false }, (error) => {
      if (error) next(error.code === 'ENOENT' || error.status === 404 ? notFound() : error);
    });
  }

  return { store, discard, send };
}
