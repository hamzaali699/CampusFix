# Testing evidence and limitations

The following results apply to the original approved application revision. Independent verification of the finalized portfolio candidate is recorded below.

| Evidence | Recorded result |
|---|---|
| Final local automated regression | **42/42 passed**: 39 backend and 3 frontend. Zero failures, cancellations, skips or todos. The frontend production build passed. |
| Local manual recovery | Student, maintenance staff and administrator recovery verified in the approved scope. Four actual recovery requests and three confirmed inbox deliveries. The separate synthetic email is excluded. |
| Production regression | The owner confirmed regular login, dashboards, complaint access and private images for the tested roles before activation and checked student sign-in and logout after activation. |
| Hosted student recovery | The owner submitted one request, observed HTTP 202 in 9.73 seconds, received one recovery email, and completed one password replacement. The owner confirmed HTTPS, fragment removal, old-password rejection, session invalidation, and manual sign-in with the new password. |
| Hosted link reuse | The owner confirmed rejection and reported reuse within the original 15-minute window. The timing was not independently recorded. |

Hosted staff and administrator recovery and the actual hosted Node.js patch version remain unverified. npm cache configuration and bcrypt install-script advisories were non-blocking for tested operations. Hosted bcrypt worked for tested sign-ins. The original local SMTP failure had evidence consistent with a sandbox restriction, but its exact cause was unconfirmed. Browser, device, redirect, authorization, and timing coverage remain limited to the tested cases. Existing production records were preserved. The original project cost Rs. 0.

For separately approved local testing, use isolated fixtures and the `campusfix_test` database. Avoid live production accounts, credentials, or email requests during a portfolio demonstration.

## Independent verification of the portfolio candidate

Locked dependency installation passed in a disposable Windows workspace with Node.js 26.13.1. Backend: **42/42 passed**. Frontend recovery: **3/3 passed**. Local routing simulation: **3/3 passed**. All three suites reported zero failures, cancellations, skips or todos. The frontend production build succeeded with 2309 modules transformed. Both original replacement assets decoded successfully in their expected formats.

The run used a dedicated loopback MongoDB process and the campusfix_test database, fictional environment values, mocked SMTP, and test-only loopback port redirection in the disposable copy. The existing MongoDB service was preserved. Production hosting, real SMTP delivery, and browser screenshots were outside this candidate verification.

## Focused maintenance connection checks

After the 48/48 candidate verification, the maintenance connector was tightened to force directConnection on local connections. A separate focused run passed **3/3 automated guard tests**, including the effective options of all four CLI entry points, rejection before connection for deceptive, remote, multi-host, or conflicting-option URIs, and the hosted verification-only boundary. The hosted path was mocked.

On a fresh isolated loopback MongoDB instance, **5/5 CLI checks passed**: administrator initialization, administrator password reset, catalog seeding, local index provisioning, and local index verification. Fictional records were used. The existing MongoDB service was preserved and the test process was stopped. The full regression suite and frontend build were not repeated for this correction.
