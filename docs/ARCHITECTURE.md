# Architecture

React handles navigation, forms, and role-specific dashboards. Express validates origin, authentication, role, and ownership before routing to controllers and services. Mongoose handles data access. Production uses one Vercel project with same-origin static pages and a Node.js function, while local development uses Vite and Express in separate processes.

Complaint images use a private API. Local development can use disk storage, while production uses GridFS. Sharp validates and sanitizes uploaded images. Assignment and status changes preserve role restrictions and complaint history.

Recovery issues an opaque token, stores its SHA-256 digest and expiry, and uses Gmail SMTP when enabled. The frontend removes the fragment from the URL after reading it. A successful conditional password update consumes the token and increments the session version atomically. Existing sessions become invalid and the user signs in manually. Recovery remains isolated from normal sign-in when disabled.
