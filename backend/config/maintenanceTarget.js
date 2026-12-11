import { connectDatabase } from './db.js';

const dbName = /^[A-Za-z][A-Za-z0-9_-]{0,62}$/;
function reject() {
  throw new Error('Database target is not authorized for this maintenance operation.');
}
function parse(uri) {
  if (typeof uri !== 'string' || !uri || /[\s\\\x00-\x1f\x7f]/.test(uri)) reject();
  try {
    const url = new URL(uri);
    if (url.hash || !dbName.test(url.pathname.slice(1))) reject();
    return url;
  } catch { reject(); }
}
export function localMaintenanceTarget(uri) {
  const url = parse(uri);
  if (url.protocol !== 'mongodb:' || !['127.0.0.1', '[::1]'].includes(url.hostname) ||
      !['campusfix', 'campusfix_test', 'campusfix_demo'].includes(url.pathname.slice(1)) ||
      (url.port && (+url.port < 1 || +url.port > 65535)) ||
      !['', '?authSource=admin', '?directConnection=true'].includes(url.search)) reject();
  return { uri, database: url.pathname.slice(1), local: true };
}
export function indexMaintenanceTarget([mode, target, ...extra], env) {
  if (extra.length || !['--verify', '--provision'].includes(mode)) reject();
  if (target === '--local-test' || target === '--local') {
    const uri = target === '--local-test' ? 'mongodb://127.0.0.1:27017/campusfix_test' : env.MONGO_URI;
    return { ...localMaintenanceTarget(uri), provision: mode === '--provision' };
  }
  if (target !== '--authorized-hosted' || mode !== '--verify') reject();
  const { MONGO_URI, MAINTENANCE_HOST, MAINTENANCE_DATABASE } = env;
  const url = parse(MONGO_URI);
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+mongodb\.net$/.test(MAINTENANCE_HOST ?? '') ||
      !dbName.test(MAINTENANCE_DATABASE ?? '') || url.protocol !== 'mongodb+srv:' ||
      url.host !== MAINTENANCE_HOST || url.pathname !== '/' + MAINTENANCE_DATABASE ||
      !url.username || !url.password || !['', '?authSource=admin'].includes(url.search)) reject();
  return { uri: MONGO_URI, database: MAINTENANCE_DATABASE, local: false, provision: false };
}
export function connectMaintenanceDatabase(target) {
  const options = { autoCreate: false, autoIndex: false };
  if (target.local) options.directConnection = true;
  return connectDatabase(target.uri, options);
}
export function assertMaintenanceDatabase(connection, target) {
  if (connection.name !== target.database) reject();
}
