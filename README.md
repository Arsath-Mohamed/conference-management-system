# Conference Management System

## Run locally

```powershell
npm ci
npm start
```

Open `http://localhost:5000`. The landing page runs in preview mode without an `.env` file or external API keys. Database-backed workflows return a clear `503` until MongoDB is configured.

To enable the API, copy `.env.example` to `.env`, set `MONGO_URI`, and provide a unique `JWT_SECRET`. Email delivery is optional and can be configured later with the `EMAIL_*` settings.

## Production setup

Set `NODE_ENV=production`, use a MongoDB connection with TLS (`mongodb+srv://` or `tls=true`), and set a unique `JWT_SECRET` of at least 32 characters. Terminate HTTPS at a trusted reverse proxy and set `TRUST_PROXY_HOPS` to the exact number of proxy hops (1-5); the application rejects requests it does not see as HTTPS. Set `CORS_ORIGINS` only when the frontend is hosted on another origin, using a comma-separated list of exact HTTPS origins. Wildcard origins are rejected.

The `.env` file is ignored by Git. Do not put provider keys in frontend code or commit them. This project has no paid AI/API integration, so it cannot set provider spend limits; configure budgets and alerts in the provider's billing console before adding a paid integration. Use a least-privilege MongoDB account, restrict database network access, and configure backups in the database provider.

## Security controls and deployment limits

- Sessions use an 8-hour `HttpOnly`, `SameSite=Strict` cookie, marked `Secure` in production. Authorization checks the current database role. Cross-origin API requests are restricted by exact origin and Fetch Metadata checks.
- Login, registration, and API routes are rate-limited; the built-in rate-limit store is per process. Use a shared store when running multiple application instances.
- Request bodies are size-limited and MongoDB operators are sanitized. Route validation and model constraints limit accepted values.
- Uploaded PDFs are limited to 5 MB, checked for PDF signatures, renamed to random filenames, and served only through authenticated, authorized routes. The upload directory is not a public static directory.
- Helmet sets security headers and a Content Security Policy. The current legacy frontend requires `'unsafe-inline'` for scripts and event handlers; escaping dynamic content and avoiding user-controlled inline handlers reduce XSS risk, but extracting inline scripts and handlers is needed before removing those CSP exceptions.
- TLS certificates, proxy configuration, database access controls/backups, and provider billing caps must be configured in the hosting/provider consoles; they cannot be enabled by this repository alone.

## Local demo accounts

Run `npm run demo` to start an isolated in-memory MongoDB and a local-only demo workspace at `http://127.0.0.1:5000`. The demo does not need `.env`, binds only to localhost, and resets its data when stopped.

| Role | Email | Password |
| --- | --- | --- |
| Organizer | `admin@conference.local` | `ConferenceDemo123!` |
| Author | `author@conference.local` | `ConferenceDemo123!` |
| Reviewer | `reviewer@conference.local` | `ConferenceDemo123!` |

These are demo-only credentials for local testing. The demo command refuses to run when `NODE_ENV=production`; never use demo accounts for a deployed environment.

## Project checks

```powershell
npm run build
npm test
npm audit
```

The first end-to-end test run downloads a MongoDB binary for a disposable in-memory database; test users and data are removed at the end of the run. The frontend is served as static files, so the build command validates source syntax and required entry files rather than producing a compiled bundle.
