import { createResetMailer } from '../services/resetMail.js';

function isSingleMailbox(value) {
  if (typeof value !== 'string' || value.length > 254 || /[\s\x00-\x1f\x7f]/.test(value)) return false;
  const [local, domain, extra] = value.split('@');
  return extra === undefined && Boolean(domain) && local.length <= 64 &&
    /^[A-Za-z0-9_+%-]+(?:\.[A-Za-z0-9_+%-]+)*$/.test(local) &&
    /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/.test(domain);
}

export function readPasswordRecovery(env, auth) {
  if (env.PASSWORD_RESET_ENABLED !== 'true') return undefined;
  if (!isSingleMailbox(env.SMTP_USER) ||
      typeof env.SMTP_PASS !== 'string' || !/^[a-z0-9]{16}$/i.test(env.SMTP_PASS.replace(/ /g, ''))) return undefined;
  try {
    const origin = new URL(env.CLIENT_URL);
    if (!auth.allowedOrigins.has(origin.origin) || !['http:', 'https:'].includes(origin.protocol) ||
        origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
        (auth.secure && origin.protocol !== 'https:')) return undefined;
    return {
      origin: origin.origin,
      send: createResetMailer(env.SMTP_USER, env.SMTP_PASS.replace(/ /g, '')),
    };
  } catch {
    return undefined;
  }
}
