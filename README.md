# Daksh Job & Internship Automation

This bundle is tailored to Daksh Mulundkar, a final-year Computer Engineering student seeking technical internships in India, with Thane and nearby areas preferred, plus online or hybrid roles.

## Main product: standalone JobPilot app

The primary automation is now the deployable web application in `jobpilot/`. It provides the dashboard, backend API, persistence, discovery worker, OpenAI drafting, direct email applications, manual fallback queue, application history, and response feed. Start with the [JobPilot README](jobpilot/README.md).

The n8n workflows below remain available as optional integrations and importable building blocks. They are not required to run the dashboard.

## Plan implemented

### Discovery workflow

`workflows/01_job_discovery_and_scoring.json` runs on a schedule or manually and:

1. Creates focused search queries for software and engineering internships.
2. Searches the web through Firecrawl.
3. Scrapes each candidate posting with a fresh check (`maxAge: 0`).
4. Rejects sales, business-development, marketing, telecalling, recruitment, support, and other nontechnical roles.
5. Scores the remaining jobs against the candidate profile.
6. Deduplicates jobs between runs using n8n workflow static data.
7. Outputs a ranked, review-ready shortlist with the direct application URL, evidence text, fit reasons, and gaps.

### Application-preparation workflow

`workflows/02_application_packet_generator.json` accepts one approved job through a webhook and creates a review packet containing:

- recommended resume path;
- selected projects and evidence links;
- profile fields for common ATS forms;
- a role-specific summary;
- a draft cover letter;
- questions that must be answered manually;
- a submission checklist.

It refuses to create a packet unless `approved: true` is included in the request. It never auto-submits an application.

### Notification workflow inside discovery

The discovery workflow now aggregates the ranked shortlist and can send it to:

- Telegram when `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are present.
- Gmail when `JOB_EMAIL_NOTIFICATIONS=true` and a Gmail credential is selected on the email node.

### Application tracking workflow

`workflows/03_application_tracker.json` stores application events such as shortlisted, approved, applied, assessment, interview, offer, rejected, and follow-up. It keeps a history per job URL.

### Interview-pack workflow

`workflows/04_interview_prep_generator.json` accepts the verified job description and produces role-specific technical questions, project questions, behavioral questions, company questions, and the strongest matching projects.

## Target roles

The matching profile prioritizes:

- Software Engineer Intern
- Software Developer Intern
- Full-Stack Developer Intern
- Backend Developer Intern
- Frontend/React Developer Intern
- Python/Node.js Developer Intern
- API or Platform Engineering Intern
- DevOps, Cloud, SRE, or DevSecOps Intern
- AI/ML Engineering Intern
- Computer Vision Intern
- Mobile/React Native Developer Intern

It excludes sales, business development, telecalling, generic marketing, HR/recruitment, customer support, data entry, relationship management, and nontechnical operations roles.

## Current candidate evidence

- Computer Engineering undergraduate, graduating in 2027.
- Freelance full-stack delivery for real clients.
- React, React Native, Node.js, Express, Python, Flask, FastAPI, PostgreSQL, MongoDB, Docker, AWS, GitHub Actions, and cloud deployment.
- Projects covering KYC/identity verification, DevSecOps observability, traffic-aware routing, internal developer platforms, real-time chat, speaker diarization, and healthcare analytics.
- Public GitHub portfolio: https://github.com/Dakshmulundkar
- Portfolio: https://d7765536.wixstudio.com/daksh

## Setup

1. Open `candidate-profile.json` and confirm locations, work authorization, availability, and application preferences.
2. Import `workflows/01_job_discovery_and_scoring.json` into n8n.
3. Provide `FIRECRAWL_API_KEY` to the n8n runtime, or replace the HTTP node authentication with an n8n credential.
4. Activate the discovery workflow after testing it manually.
5. Import `workflows/02_application_packet_generator.json`.
6. Import `workflows/03_application_tracker.json` and `workflows/04_interview_prep_generator.json`.
7. For a job you want to pursue, POST the job data to the application webhook with `approved: true`.
8. Enable email notifications with `JOB_EMAIL_NOTIFICATIONS=true` and select your Gmail credential on `Send Email Digest`.
9. Enable Telegram by adding `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` to the n8n runtime.

Example request body:

```json
{
  "approved": true,
  "job": {
    "title": "Backend Developer Intern",
    "company": "Example Technologies",
    "location": "Mumbai or Remote India",
    "url": "https://example.com/jobs/backend-intern",
    "description": "Paste the complete verified job description here"
  }
}
```

## Required decisions before the next phase

- Confirm whether remote internships anywhere in India are acceptable.
- Confirm whether internships outside Mumbai require relocation.
- Confirm whether unpaid internships should be included.
- Confirm work authorization and whether sponsorship is needed.
- Email is configured as the default notification channel. Telegram is supported as an optional second channel.
- For Telegram, add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` to n8n before enabling that branch.
- Decide whether you want to approve every application individually or approve a narrow class of low-risk applications in batches.

## Safety rules

- A search result is not treated as open until the linked employer/ATS page is checked.
- Unknown salary, location, sponsorship, or closing date stays unknown; it is not guessed.
- Application answers must come from the resume/profile and the specific job description.
- CAPTCHA, two-factor authentication, sensitive demographic/legal questions, and final submission stay human-controlled.
- Credentials belong in n8n credentials or environment variables, never in this JSON bundle.
- The workflow is designed for low-volume, relevant applications and must respect each site’s terms and access controls.

