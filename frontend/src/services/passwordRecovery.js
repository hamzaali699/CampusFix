import { isQrReportLogin, reportLoginQuery } from './reportDestination.js';

export function recoveryReportQuery(search) {
  const codes = new URLSearchParams(search).getAll('location');
  return isQrReportLogin(search) && codes.length === 1 && /^[A-Z0-9][A-Z0-9_-]{0,39}$/i.test(codes[0])
    ? reportLoginQuery(search) : '';
}

export function resetFragmentToken(hash) {
  const params = new URLSearchParams(hash.slice(1));
  const token = params.get('token');
  return params.size === 1 && /^[A-Za-z0-9_-]{43}$/.test(token ?? '') ? token : null;
}

export function passwordProblem(password, confirmation) {
  if (password !== confirmation) return 'Passwords must match.';
  if ([...password].length < 8 || !password.trim()) return 'Enter at least 8 characters.';
  if (new TextEncoder().encode(password).length > 72) return 'Use at most 72 UTF-8 bytes.';
  return '';
}
