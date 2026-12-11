import { setTimeout } from 'node:timers/promises';
import { clearSession } from '../middleware/session.js';
import { issueReset, consumeReset } from '../services/passwordRecovery.js';
import { requireFields, email } from '../validators/accounts.js';
import { HttpError } from '../utils/httpError.js';

const responseFloorMs = 9000;

export function forgotPassword(recovery, takeDeliverySlot) {
  return async (request, response) => {
    requireFields(request.body, ['email']);
    const address = email(request.body.email);
    const started = performance.now();
    try {
      await issueReset(address, recovery, takeDeliverySlot);
    } catch {
      console.warn('Password reset request could not complete.');
    }
    const remaining = responseFloorMs - (performance.now() - started);
    if (remaining > 0) await setTimeout(remaining);
    response.status(202).json({
      success: true,
      message: 'If an active account exists for this email address, a password reset link will be sent.',
    });
  };
}

export function resetPassword(config) {
  return async (request, response) => {
    requireFields(request.body, ['token', 'password', 'confirmPassword']);
    const { token, password, confirmPassword } = request.body;
    if (typeof password !== 'string' || password !== confirmPassword) {
      throw new HttpError(400, 'Passwords must match.');
    }
    await consumeReset(token, password);
    clearSession(response, config);
    response.json({ success: true, message: 'Password reset. Sign in with your new password.' });
  };
}
