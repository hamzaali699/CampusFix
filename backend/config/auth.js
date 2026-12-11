export function readAuthConfig(env) {
  const secret = env.JWT_SECRET;
  if (typeof secret !== 'string' || secret.length < 32 || secret.startsWith('<')) {
    throw new Error('A strong JWT_SECRET is required.');
  }
  const expiresIn = env.JWT_EXPIRES_IN || '1d';
  if (!/^[1-9][0-9]*[smhd]$/.test(expiresIn)) {
    throw new Error('Invalid JWT_EXPIRES_IN.');
  }
  const secure = env.NODE_ENV === 'production';
  if (secure && !env.CLIENT_URL) throw new Error('CLIENT_URL is required in production.');
  const origins = [env.CLIENT_URL || 'http://localhost:5173'];
  const client = new URL(origins[0]);
  if (secure && (client.protocol !== 'https:' || client.username || client.password ||
      client.pathname !== '/' || client.search || client.hash)) {
    throw new Error('CLIENT_URL must be an HTTPS origin in production.');
  }
  if (!secure) {
    origins.push(env.CLIENT_PREVIEW_URL || 'http://localhost:4173');
    if (env.CLIENT_LAN_URL) origins.push(env.CLIENT_LAN_URL);
  }
  return {
    secret, expiresIn, secure, allowedOrigins: new Set(origins.map((url) => new URL(url).origin)),
  };
}

export function readMaxFileSizeMb(env) {
  const size = Number(env.MAX_FILE_SIZE_MB ?? 5);
  if (!Number.isInteger(size) || size < 1 || size > 5) {
    throw new Error('MAX_FILE_SIZE_MB must be an integer from 1 to 5.');
  }
  return size;
}
