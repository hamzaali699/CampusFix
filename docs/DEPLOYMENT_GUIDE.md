# Deployment and local operations

The established deployment uses Vercel Hobby, MongoDB Atlas, and private GridFS. The portfolio repository is not connected to that Vercel project. Use the committed build configuration as a reference for a separately authorized deployment. The frontend output is `frontend/dist`, and `api/index.mjs` exports the Express function. Node.js 26.x was configured for the established project. Its actual hosted patch version was not reported.

Use a production HTTPS origin in `CLIENT_URL` and private server-side values for `MONGO_URI` and `JWT_SECRET`. Keep `SMTP_USER` and `SMTP_PASS` as production-only secrets and leave `PASSWORD_RESET_ENABLED=false` for initial regression checks. The approved deployment requires verification of the full MongoDB index manifest before a deployment-triggering push. Enable email recovery only after configuration and disabled-mode verification. To restore a known-good recovery-disabled build after an approved rollback, select the previous verified deployment. Review the saved activation flag separately before redeploying.

## Local administration

Start local MongoDB and configure the private `backend/.env` using the README. From the backend directory, run the following with local credentials you choose privately:

```powershell
$env:ADMIN_NAME = 'Local Demo Administrator'
$env:ADMIN_EMAIL = 'admin@example.test'
$password = Read-Host 'Local administrator password' -AsSecureString
try {
    $env:ADMIN_PASSWORD = [pscredential]::new('CampusFix', $password).GetNetworkCredential().Password
    npm.cmd run init:admin
} finally {
    Remove-Item Env:ADMIN_NAME, Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
    $password.Dispose()
}
```

Use a new local database for the demo or check for an existing administrator before setup. The password must contain at least 12 characters and fit within 72 UTF-8 bytes. If a local catalog is needed, `npm.cmd run seed:complaint-catalog` is the optional development command for the supported local development databases. The repository includes other operational helpers. Review their target and intended use before running them, particularly any helper that can connect to a hosted database or write records.

## Maintenance targets in the public candidate

Write tools accept an explicit local database on 127.0.0.1 or IPv6 loopback. Supported databases are campusfix, campusfix_test, and campusfix_demo. Administrator setup, password reset, and catalog seeding reject hosted targets before connecting. The index script supports local --verify or --provision with --local or --local-test. For --verify --authorized-hosted, independently set MAINTENANCE_HOST and MAINTENANCE_DATABASE and supply the matching private Atlas MONGO_URI. Hosted provisioning is disabled. Use your own Gmail mailbox and App Password for email recovery, which defaults to disabled.
