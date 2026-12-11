# CampusFix — Campus Issue Reporting and Tracking System

![React](https://img.shields.io/badge/React-UI-149ECA) ![Node.js](https://img.shields.io/badge/Node.js-Runtime-339933) ![Express](https://img.shields.io/badge/Express-API-404D59) ![MongoDB](https://img.shields.io/badge/MongoDB-Data-47A248) ![Vite](https://img.shields.io/badge/Vite-Build-646CFF) [![License: MIT](https://img.shields.io/badge/License-MIT-blue)](LICENSE)

CampusFix is a university software engineering project by **HA Innovations**. It gives students one place to report campus issues, helps administrators assign maintenance work, and gives staff a record of progress through resolution. The objectives are to reduce fragmented reporting, identify campus locations accurately, and protect complaint records and photographs.

[Live CampusFix website](https://campus-fix-orpin-ten.vercel.app)

## Application screenshots

**Local demonstration with fictional data.**

### Public homepage

![CampusFix homepage with the campus illustration and sign-in options](docs/screenshots/campusfix-home.png)

The public landing page introduces CampusFix and links to sign-in and student registration.

### Student complaint submission

![Student report form filled with a fictional lighting issue and campus location](docs/screenshots/student-complaint-form.png)

The student selects an issue category and campus location before submitting a report.

### Complaint tracking

![Complaint timeline showing Pending and Assigned completed and In Progress current](docs/screenshots/complaint-tracking.png)

The student can see who is assigned and follow the repair through its status history.

### Administrator complaint assignment

![Administrator assignment panel with the eligible maintenance staff selector](docs/screenshots/admin-complaint-assignment.png)

The administrator can select eligible maintenance staff for a pending complaint.


## Modules and roles

| Module | Purpose |
|---|---|
| Student Management | Student profiles, account management, and notification history |
| Complaint Management | Complaint submission, private photos, and editing or deletion of eligible Pending reports |
| Complaint Assignment | Administrator assignment to eligible active staff |
| Complaint Tracking | Status history, repair evidence, and notifications |
| Campus Locations and QR Codes | Location management and QR-assisted student reporting |
| Search and Filtering | Title and location word prefixes, identifier search, and combined filters |
| Feedback and Ratings | One rating per resolved complaint and administrator review |

- **Students** submit and follow their own complaints.
- **Maintenance staff** see their assignments and record repair progress.
- **Administrators** manage accounts and catalogs, assign staff, and review complaints and ratings.

Email-based password recovery supports all three roles. It uses an expiring single-use link and requires manual sign-in after password replacement.

## Stack and architecture

React, JavaScript, React Router, Tailwind CSS, and Vite power the browser app. Express serves a same-origin REST API through `/api`. Mongoose connects to MongoDB Community Server locally and MongoDB Atlas in production. Production uses Vercel Hobby and private GridFS. bcrypt hashes passwords, Sharp validates images, and Nodemailer sends recovery email.

```text
Browser → React/Vite → same-origin /api → Express → MongoDB
                                           ├─ private image storage
                                           └─ Gmail SMTP for enabled recovery

frontend/        Pages, components, API client and Vite configuration
backend/         Routes, controllers, models, services, scripts and tests
api/index.mjs    Vercel function entry point
docs/            API, architecture, testing and deployment guides
vercel.json      Build and routing configuration
```

## System overview

```mermaid
flowchart LR
    Browser[React browser app] -->|Same-origin API| API[Express API]
    API --> DB[MongoDB records]
    API --> Images[Private GridFS images]
    API -->|Optional recovery| Mail[Gmail SMTP]
```

## Run locally

Install Node.js and npm and start MongoDB Community Server on port 27017. The original project was verified locally with Node.js 26.13.1. From the repository root in PowerShell:

```powershell
if (-not (Test-Path -LiteralPath 'backend\.env')) {
    Copy-Item -LiteralPath 'backend\.env.example' -Destination 'backend\.env'
}
npm.cmd --prefix backend ci --engine-strict
npm.cmd --prefix frontend ci --engine-strict
```

Set a strong, privately generated signing secret in `backend/.env`. The example uses these local settings:

```dotenv
MONGO_URI=mongodb://127.0.0.1:27017/campusfix
JWT_SECRET=<generate a private random secret locally>
CLIENT_URL=http://localhost:5173
PASSWORD_RESET_ENABLED=false
```

Start each command in a separate terminal at the repository root:

```powershell
npm.cmd --prefix backend run dev
npm.cmd --prefix frontend run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to the backend at `127.0.0.1:5000`. See [local administrator and catalog setup](docs/DEPLOYMENT_GUIDE.md#local-administration).

## Security and testing

Server-side roles and ownership checks protect complaint records and photographs. Sessions use HTTP-only cookies. The API validates write origins, limits authentication attempts, and protects private image responses from caching. Recovery uses generic responses, digests, bounded delivery, atomic single-use enforcement, and session invalidation.

The original project’s final automated regression passed **42/42 tests** (39 backend and 3 frontend), and its production build passed. All three roles were tested locally for recovery. The owner verified actual hosted recovery for one student. Hosted staff and administrator recovery and the actual hosted Node.js patch version remain unverified. Reuse rejection was verified by the owner, and within-window timing was owner-reported. See [testing evidence](docs/TESTING.md).

## Deployment and release status

The live application is deployed from a separate private repository. This portfolio snapshot is intentionally disconnected from that deployment. The portfolio candidate uses original artwork with provenance recorded in [Third-party notices](THIRD_PARTY_NOTICES.md). See [testing evidence](docs/TESTING.md) for verification scope.

**HA Innovations** is the project team. CampusFix was developed by [Hamza Ali](https://github.com/hamzaali699) and [Ali Hassan](https://github.com/alihassan313-star).

**License:** [MIT](LICENSE). Third-party dependencies retain their applicable terms.
