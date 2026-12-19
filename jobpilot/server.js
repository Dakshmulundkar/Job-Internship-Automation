require('dotenv').config();
const path = require('node:path');
const express = require('express');
const cors = require('cors');
const { db, listJobs, getJob, createApplication, getApplication, listApplications, updateApplication, addResponse, listResponses, addTask, listOpenTasks, summary, getProfile } = require('./src/db');
const { generateApplicationPacket } = require('./src/openai');
const { sendApplicationEmail } = require('./src/mailer');
const { discover, sendDigest } = require('./src/worker');
const { attemptAutoFill } = require('./src/automation');
const { isSheetsConfigured, syncToSheets, hydrateFromSheets } = require('./src/sheets-sync');

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || !process.env.APP_ACCESS_TOKEN) return next();
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.query.token;
  if (token !== process.env.APP_ACCESS_TOKEN) return res.status(401).json({ error: 'JobPilot access token required' });
  next();
});
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || !isSheetsConfigured()) return next();
  const sendJson = res.json.bind(res);
  res.json = async payload => {
    try {
      await syncToSheets();
    } catch (error) {
      console.error('Cloud persistence failed before API response:', error.message);
      if (payload && typeof payload === 'object' && !Array.isArray(payload)) payload.cloudSyncWarning = 'The local request completed, but Google Sheets sync failed. Check the Render logs.';
    }
    return sendJson(payload);
  };
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'jobpilot', uptime: Math.round(process.uptime()), time: new Date().toISOString() }));
app.get('/api/summary', (req, res) => res.json(summary()));
app.get('/api/profile', (req, res) => res.json(getProfile()));
app.get('/api/settings/status', (req, res) => res.json({
  openai: Boolean(process.env.OPENAI_API_KEY), firecrawl: Boolean(process.env.FIRECRAWL_API_KEY), email: Boolean(process.env.SMTP_USER && process.env.SMTP_PASS), telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID), sheets: isSheetsConfigured(), driveResume: Boolean(process.env.GOOGLE_DRIVE_RESUME_FILE_ID), worker: process.env.WORKER_ENABLED === 'true'
}));
app.get('/api/jobs', (req, res) => res.json({ jobs: listJobs({ status: req.query.status, q: req.query.q, limit: Number(req.query.limit || 50), offset: Number(req.query.offset || 0) }) }));
app.get('/api/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const applications = require('./src/db').db.prepare('SELECT * FROM applications WHERE job_id=? ORDER BY updated_at DESC').all(req.params.id);
  res.json({ job, applications });
});
app.post('/api/discovery/run', async (req, res) => {
  try { const jobs = await discover(); await sendDigest(jobs); res.json({ count: jobs.length, jobs }); }
  catch (error) { res.status(400).json({ error: error.message }); }
});
app.post('/api/jobs/:id/manual-apply', (req, res) => {
  const job = getJob(req.params.id); if (!job) return res.status(404).json({ error: 'Job not found' });
  const application = createApplication({ jobId: job.id, channel: 'manual', status: 'manual_required', automationStatus: 'failed', failureReason: req.body.failureReason || 'Manual application selected by user.' });
  const task = addTask({ jobId: job.id, applicationId: application.id, type: 'manual_application', title: `Apply manually: ${job.title} at ${job.company}`, metadata: { url: job.url } });
  res.json({ application, task });
});
app.post('/api/jobs/:id/auto-fill', async (req, res) => {
  const job = getJob(req.params.id); if (!job) return res.status(404).json({ error: 'Job not found' });
  const result = await attemptAutoFill(job);
  if (result.status === 'manual_required') {
    const application = createApplication({ jobId: job.id, channel: 'manual', status: 'manual_required', automationStatus: 'failed', failureReason: result.reason });
    const task = addTask({ jobId: job.id, applicationId: application.id, type: 'manual_application', title: `Manual application: ${job.title} at ${job.company}`, metadata: { url: job.url, provider: result.provider } });
    return res.json({ result, application, task });
  }
  res.json({ result });
});
app.post('/api/jobs/:id/prepare', async (req, res) => {
  const job = getJob(req.params.id); if (!job) return res.status(404).json({ error: 'Job not found' });
  try {
    const packet = await generateApplicationPacket(job, getProfile());
    const application = createApplication({ jobId: job.id, channel: req.body.channel || 'email', status: 'packet_ready', automationStatus: 'ready', recipientEmail: req.body.recipientEmail || job.contact_email || '', subject: packet.subject || '', body: packet.emailBody || '' });
    res.json({ application, packet });
  } catch (error) { res.status(500).json({ error: error.message }); }
});
app.post('/api/applications/:id/send-email', async (req, res) => {
  const application = getApplication(req.params.id); if (!application) return res.status(404).json({ error: 'Application not found' });
  const recipient = req.body.recipientEmail || application.recipient_email;
  const subject = req.body.subject || application.subject;
  const body = req.body.body || application.body;
  try {
    const sent = await sendApplicationEmail({ to: recipient, subject, body, attachmentPath: application.attachment_path || process.env.RESUME_PATH || getProfile().resumePath });
    const updated = updateApplication(application.id, { status: 'applied', automation_status: 'sent', recipient_email: recipient, subject, body, sent_at: new Date().toISOString(), next_action: 'Wait for response' });
    res.json({ application: updated, sent });
  } catch (error) { updateApplication(application.id, { automation_status: 'failed', failure_reason: error.message }); res.status(400).json({ error: error.message, application: getApplication(application.id) }); }
});
app.post('/api/applications/:id/status', (req, res) => {
  const application = getApplication(req.params.id); if (!application) return res.status(404).json({ error: 'Application not found' });
  res.json({ application: updateApplication(application.id, req.body) });
});
app.get('/api/applications', (req, res) => res.json({ applications: listApplications() }));
app.get('/api/tasks', (req, res) => res.json({ tasks: listOpenTasks() }));
app.get('/api/responses', (req, res) => res.json({ responses: listResponses() }));
app.post('/api/responses', (req, res) => {
  if (!req.body.applicationId || !req.body.body) return res.status(400).json({ error: 'applicationId and body are required' });
  res.json({ response: addResponse({ applicationId: req.body.applicationId, source: req.body.source || 'manual', subject: req.body.subject || '', body: req.body.body }) });
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const port = Number(process.env.PORT || 3000);
let server;

function shutdown(signal) {
  console.log(`${signal} received; shutting down JobPilot.`);
  if (!server) {
    db.close();
    process.exit(0);
    return;
  }
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));

async function start() {
  if (process.env.GOOGLE_SHEETS_REQUIRED === 'true' && !isSheetsConfigured()) {
    throw new Error('Google Sheets persistence is required but GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, or GOOGLE_SHEET_ID is missing.');
  }
  if (isSheetsConfigured()) {
    const hydration = await hydrateFromSheets();
    if (hydration.empty) await syncToSheets();
    console.log(hydration.hydrated ? `Restored JobPilot data from Google Sheets: ${JSON.stringify(hydration.counts)}` : 'Google Sheets is empty; seeded local data was written to Google Sheets.');
  }
  server = app.listen(port, '0.0.0.0', () => console.log(`JobPilot running on port ${port}`));

  if (process.env.WORKER_ENABLED !== 'true') return;
  const interval = Math.max(1, Number(process.env.DISCOVERY_INTERVAL_HOURS || 12)) * 60 * 60 * 1000;
  setTimeout(async () => { try { const jobs = await discover(); await sendDigest(jobs); console.log(`Initial discovery complete: ${jobs.length} jobs`); } catch (error) { console.error('Initial discovery failed:', error.message); } }, 5000);
  setInterval(async () => { try { const jobs = await discover(); await sendDigest(jobs); console.log(`Scheduled discovery complete: ${jobs.length} jobs`); } catch (error) { console.error('Scheduled discovery failed:', error.message); } }, interval);
}

start().catch(error => {
  console.error('JobPilot startup failed:', error.message);
  process.exit(1);
});
