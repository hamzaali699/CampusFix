# Developer learning guide

Start at `frontend/src/App.jsx` for routes and role-specific pages. Follow the frontend API client into `backend/app.js`, then read route definitions, controllers, validators, Mongoose models, and services. For complaint tracking, compare the timeline component with the server status transition logic.

For recovery, start with `frontend/src/pages/PasswordRecovery.jsx`, then read `backend/controllers/passwordRecovery.js`, `backend/services/passwordRecovery.js`, `backend/services/resetMail.js`, and `backend/models/User.js`. Trace why a generic response, private digest, bounded SMTP connection, atomic reset, and versioned sessions address different security requirements. Use fictional inputs such as `student@example.test`.

Review the test evidence before making claims about local or hosted coverage. Keep real credentials and production records outside learning examples.
