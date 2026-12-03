# Conference Management System

[![CI](https://github.com/Arsath-Mohamed/conference-management-system/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Arsath-Mohamed/conference-management-system/actions/workflows/ci.yml)

A full-stack workspace for managing academic conference submissions from the call for papers through peer review, decisions, and event scheduling.

**Walkthrough:** [Watch the 75-second author, reviewer, and chair screen recording](docs/videos/workflow-demo.mp4), recorded against the local demo.

**Public demo:** Not deployed yet. The screenshots and recording show the local demo. A public deployment needs production environment settings and persistent document storage.

## What it does

Organizers create conferences and manage submissions; authors submit papers and track decisions; reviewers handle assigned work and submit structured feedback. Chairs can make decisions and schedule accepted papers. Role-specific portals keep each workflow focused.

### Features

- Conference setup, topics, dates, and submission management
- PDF submissions and revision resubmissions, reviewer assignments, structured reviews, and rebuttals
- Accept/reject/revision decisions and scheduling for accepted papers
- Organizer dashboard, notifications, and role-based user management
- Local demo mode with seeded organizer, author, reviewer, and chair accounts

### Tech stack

Node.js, Express, MongoDB, Mongoose, vanilla JavaScript, HTML/CSS, JWT sessions, and Mailtrap sandbox email for testing.

### Screenshots

<p>
  <img src="docs/screenshots/landing.png" alt="Conference Management System landing page" width="49%">
  <img src="docs/screenshots/organizer-dashboard.png" alt="Organizer dashboard showing conference and submission summaries" width="49%">
</p>
<p>
  <img src="docs/screenshots/paper-review.png" alt="Paper details, reviewer assignment, and decision controls" width="49%">
  <img src="docs/screenshots/presentation-schedule.png" alt="Accepted paper listed in the presentation schedule" width="49%">
</p>

## Run locally

```powershell
npm ci
npm start
```

Open `http://localhost:5000`. The landing page runs without an `.env` file or external API keys. Database-backed workflows return a clear `503` until MongoDB is configured.

To try the complete workflow without external services, run the isolated demo:

```powershell
npm run demo
```

The demo starts an in-memory MongoDB, binds only to localhost, and resets its data when stopped. Set a different port in PowerShell if port 5000 is already in use:

```powershell
$env:PORT = "5001"
npm run demo
```

These demo accounts are for local testing only:

| Role | Email | Password |
| --- | --- | --- |
| Organizer | `admin@conference.local` | `ConferenceDemo123!` |
| Author | `author@conference.local` | `ConferenceDemo123!` |
| Reviewer | `reviewer@conference.local` | `ConferenceDemo123!` |
| Chair | `chair@conference.local` | `ConferenceDemo123!` |

The demo command refuses to run when `NODE_ENV=production`; never use demo accounts in a deployed environment.

## Email and file storage

Email delivery currently targets the Mailtrap sandbox and is for testing only; production email delivery is not configured. Do not describe this as a live production email service.

Uploaded PDFs are stored on the server's local disk. Free hosting plans often use ephemeral storage, so uploaded documents may disappear after a restart or redeploy. Before deployment, use persistent disk storage or add a cloud object-storage integration.

## Production setup

Copy `.env.example` to `.env`. Set `NODE_ENV=production`, a TLS-enabled MongoDB `MONGO_URI` (`mongodb+srv://` or `tls=true`), and a unique `JWT_SECRET` of at least 32 characters. Terminate HTTPS at a trusted reverse proxy and set `TRUST_PROXY_HOPS` to the exact number of proxy hops (1-5); the application rejects requests it does not see as HTTPS. Set `CORS_ORIGINS` only when the frontend is hosted on another origin, using a comma-separated list of exact HTTPS origins. Wildcard origins are rejected.

The `.env` file is ignored by Git. Do not put provider keys in frontend code or commit them. This project has no paid AI/API integration, so it cannot set provider spend limits; configure budgets and alerts in the provider's billing console before adding a paid integration. Use a least-privilege MongoDB account, restrict database network access, and configure backups in the database provider.

## Security controls and deployment limits

- Sessions use an 8-hour `HttpOnly`, `SameSite=Strict` cookie, marked `Secure` in production. Authorization checks the current database role. Cross-origin API requests are restricted by exact origin and Fetch Metadata checks.
- Login, registration, and API routes are rate-limited; the built-in rate-limit store is per process. Use a shared store when running multiple application instances.
- Request bodies are size-limited and MongoDB operators are sanitized. Route validation and model constraints limit accepted values.
- Uploaded PDFs are limited to 5 MB, checked for PDF signatures, renamed to random filenames, and served only through authenticated, authorized routes. The upload directory is not a public static directory.
- Helmet sets security headers and a Content Security Policy. The current legacy frontend requires `'unsafe-inline'` for scripts and event handlers; escaping dynamic content and avoiding user-controlled inline handlers reduce XSS risk, but extracting inline scripts and handlers is needed before removing those CSP exceptions.
- TLS certificates, proxy configuration, database access controls/backups, and provider billing caps must be configured in hosting/provider consoles; they cannot be enabled by this repository alone.

## Project checks

```powershell
npm run build
npm test
npm audit
```

The first end-to-end test run downloads a MongoDB binary for a disposable in-memory database; test users and data are removed at the end of the run. The frontend is served as static files, so the build command validates source syntax and required entry files rather than producing a compiled bundle.
