# JobPilot

Standalone internship discovery and application command center for Daksh Mulundkar.

## What is implemented

- Compact dashboard cards for high-fit technical internships.
- Full job detail modal with location, work mode, stipend/salary, match signals, description, and direct link.
- Manual action queue for roles where automation is unavailable or fails.
- Application history grouped by channel: auto-fill placeholder, email, LinkedIn draft, or manual.
- Response-first application list and response feed.
- Firecrawl discovery worker with Thane/nearby/remote/hybrid targeting.
- OpenAI-backed application email generation with a fact-only fallback when no API key is configured.
- Direct email send through SMTP with resume attachment.
- Google Sheets is the durable source of truth for jobs, applications, responses, tasks, and settings. SQLite remains only as a local runtime cache.
- Google Drive stores the resume used for application email attachments.
- Optional Telegram and email discovery notifications.
- Render, Railway, and Docker deployment files.

## Deploy to Render (free + external keep-alive)

The repository root contains a Render Blueprint at `../render.yaml`. It deploys `jobpilot/` as a Docker Web Service on the Free plan, with the worker enabled and `/api/health` exposed for an external HTTP cron.

1. Push `Job-Internship-Automation` to GitHub.
2. In Render, choose **New → Blueprint**, select the repository, and deploy the root `render.yaml`.
3. Enter `APP_ACCESS_TOKEN`, `OPENAI_API_KEY`, `FIRECRAWL_API_KEY`, and the SMTP values when Render asks for them.
4. Add the Google OAuth values, `GOOGLE_SHEET_ID`, and `GOOGLE_DRIVE_RESUME_FILE_ID` in Render's environment settings.
5. Create a free external HTTP monitor/cron that sends `GET` requests to `https://YOUR-APP.onrender.com/api/health` every 10 minutes.

The health endpoint is intentionally public so the keep-alive monitor can call it. The dashboard and all other API routes remain protected by `APP_ACCESS_TOKEN`.

Google Sheets is required by the Render Blueprint. At startup, JobPilot restores the local cache from the configured spreadsheet; mutations are written back to Sheets through a debounced sync. The resume is downloaded from Drive when an application email is sent.

## Run locally

```powershell
cd Job-Internship-Automation\jobpilot
Copy-Item .env.example .env
npm install
npm start
```

Open `http://localhost:3000`.

The app seeds three clearly labelled demo jobs on an empty database so the dashboard is usable before credentials are configured. Use **Run discovery** after adding `FIRECRAWL_API_KEY`.

## Configuration

- `OPENAI_API_KEY`: enables tailored application email generation through the OpenAI Responses API.
- `APP_ACCESS_TOKEN`: protects the dashboard/API when deployed publicly.
- `FIRECRAWL_API_KEY`: enables live job search and fresh posting verification.
- `SMTP_USER` and `SMTP_PASS`: enable direct application email sending.
- `RESUME_PATH`: optional local path to the resume. If unavailable, JobPilot uses `GOOGLE_DRIVE_RESUME_FILE_ID`.
- `REQUIRE_RESUME_ATTACHMENT=true`: prevents sending an application email if neither the local file nor Drive resume is available.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`: OAuth credentials with Sheets and Drive access.
- The refresh token must be authorized for `https://www.googleapis.com/auth/spreadsheets` and `https://www.googleapis.com/auth/drive.readonly`.
- `GOOGLE_SHEET_ID`: spreadsheet used for durable JobPilot data.
- `GOOGLE_SHEETS_REQUIRED=true`: prevents startup if cloud persistence is not configured.
- `GOOGLE_DRIVE_RESUME_FILE_ID`: Drive file ID for the resume PDF.
- `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`: enable Telegram alerts.
- `WORKER_ENABLED=true`: runs scheduled discovery inside the long-running service.

Keys are read only by the backend and are never sent to the browser.

Set `APP_ACCESS_TOKEN` before deploying publicly. The browser will ask for it once and keep it in local storage for that dashboard session.

## Application behavior

The dashboard supports three paths:

1. **Email** — generate a tailored email, attach the resume, and send it from the application workspace.
2. **Manual** — create a manual task with the direct link and failure/reason information.
3. **ATS/browser automation** — the data model already records automation status and failure reason; provider-specific browser adapters are the next implementation layer and must be tested with your own logged-in session.

LinkedIn is intentionally represented as a draft/manual channel. The app does not automate LinkedIn scraping or message sending.

## Next implementation layer

- Gmail inbox sync for automatic employer-response detection.
- Provider adapters for supported ATS forms using Playwright with a persistent user-owned browser session.
- Company/contact enrichment from permitted public sources.
- n8n webhook bridge for users who want n8n to trigger discovery or notifications.
- PostgreSQL adapter only if the system later becomes multi-user or high-volume; Google Sheets is the current durable single-user store.
