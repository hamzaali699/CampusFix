import { HttpError } from '../utils/httpError.js';

export function requireFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((field) => !allowed.includes(field))) {
    throw new HttpError(400, 'Invalid request fields.');
  }
}

function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new HttpError(400, `${label} is required and must be at most ${max} characters.`);
  }
  return value.trim();
}

export function name(value) {
  return text(value, 'Full name', 100);
}

export function email(value) {
  const normalized = text(value, 'Email address', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new HttpError(400, 'Enter a valid email address.');
  }
  return normalized;
}

export function campusId(value, label) {
  const normalized = text(value, label, 40).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._/-]*$/.test(normalized)) {
    throw new HttpError(400, `${label} must use letters, numbers, dots, underscores, slashes or hyphens.`);
  }
  return normalized;
}

export function password(value, min = 8) {
  if (typeof value !== 'string' || [...value].length < min || !value.trim() ||
      Buffer.byteLength(value, 'utf8') > 72) {
    throw new HttpError(400, `Password must have at least ${min} characters and use at most 72 UTF-8 bytes.`);
  }
  return value;
}
