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
- SQLite persistence for the MVP; the free Render deployment keeps it in the container filesystem, while paid Render/Railway can use a persistent disk or volume.
- Optional Telegram and email discovery notifications.
- Render, Railway, and Docker deployment files.

## Deploy to Render (free + external keep-alive)

The repository root contains a Render Blueprint at `../render.yaml`. It deploys `jobpilot/` as a Docker Web Service on the Free plan, with the worker enabled and `/api/health` exposed for an external HTTP cron.

1. Push `Job-Internship-Automation` to GitHub.
2. In Render, choose **New → Blueprint**, select the repository, and deploy the root `render.yaml`.
3. Enter `APP_ACCESS_TOKEN`, `OPENAI_API_KEY`, `FIRECRAWL_API_KEY`, and the SMTP values when Render asks for them.
4. Add the resume under **Environment → Secret Files** with the exact filename `Daksh-Mulundkar-Resume.pdf`. Docker services read it at `/etc/secrets/Daksh-Mulundkar-Resume.pdf`.
5. Create a free external HTTP monitor/cron that sends `GET` requests to `https://YOUR-APP.onrender.com/api/health` every 10 minutes.

The health endpoint is intentionally public so the keep-alive monitor can call it. The dashboard and all other API routes remain protected by `APP_ACCESS_TOKEN`.

This Free-plan deployment uses SQLite in the container's ephemeral filesystem. The external ping prevents normal idle sleep, but Render can still restart a Free service and reset SQLite data. For durable production history, move the database to PostgreSQL and keep the resume as a Render Secret File.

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
- `RESUME_PATH`: path to the resume file that will be attached to direct emails. On Render this is `/etc/secrets/Daksh-Mulundkar-Resume.pdf`.
- `REQUIRE_RESUME_ATTACHMENT=true`: prevents sending an application email if the resume file is missing.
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
- PostgreSQL adapter when moving beyond the single-user SQLite MVP.
