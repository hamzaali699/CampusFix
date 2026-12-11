# CampusFix API

The browser calls the same-origin `/api` prefix. Vite proxies it locally. Authenticated operations use the session cookie, and mutating requests must use an allowed exact origin. Complaint details and private images require the relevant role and ownership or assignment.

| Route | Purpose |
|---|---|
| `GET /api/health` | Read API and database readiness |
| `POST /api/auth/register` | Register a student |
| `POST /api/auth/login` | Sign in normally |
| `POST /api/auth/qr-login` | Sign in through the student-only QR flow |
| `GET /api/auth/me` | Restore the current session |
| `POST /api/auth/logout` | Sign out |
| `POST /api/auth/forgot-password` | Accept an eligible request for recovery |
| `POST /api/auth/reset-password` | Validate a token and replace a password |

The forgot-password body contains `email`. A valid, admitted request receives generic HTTP 202. Inbox receipt is a separate result. The reset body contains `token`, `password`, and `confirmPassword`. Invalid or expired tokens produce HTTP 400. Both recovery routes return HTTP 503 while recovery is disabled. Passwords require at least eight characters for students and twelve for other roles, with a 72 UTF-8 byte maximum. Rate-limit failures can return HTTP 429.

Use fictional input such as `student@example.test` in examples. See the route files for the exact complaint, assignment, catalog, and feedback contracts.

Use a deployer-owned Gmail mailbox and App Password for recovery. Recovery defaults to disabled.
