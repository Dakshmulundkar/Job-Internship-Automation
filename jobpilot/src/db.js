const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'jobpilot.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
let mutationListener = null;

function setMutationListener(listener) { mutationListener = listener; }
function markMutated() {
  if (!mutationListener) return;
  Promise.resolve(mutationListener()).catch(error => console.error('Cloud sync scheduling failed:', error.message));
}

db.exec(`
  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    external_key TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT 'Unknown company',
    location TEXT NOT NULL DEFAULT 'Unknown',
    work_mode TEXT NOT NULL DEFAULT 'Unknown',
    stipend TEXT NOT NULL DEFAULT 'Unknown',
    salary TEXT NOT NULL DEFAULT 'Unknown',
    contact_email TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual',
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    score INTEGER NOT NULL DEFAULT 0,
    matched_terms TEXT NOT NULL DEFAULT '[]',
    gaps TEXT NOT NULL DEFAULT '[]',
    company_summary TEXT NOT NULL DEFAULT '',
    posted_at TEXT,
    checked_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    channel TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'manual_required',
    automation_status TEXT NOT NULL DEFAULT 'not_started',
    failure_reason TEXT NOT NULL DEFAULT '',
    recipient_email TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    attachment_path TEXT NOT NULL DEFAULT '',
    sent_at TEXT,
    response_excerpt TEXT NOT NULL DEFAULT '',
    response_at TEXT,
    next_action TEXT NOT NULL DEFAULT '',
    follow_up_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    received_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new'
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
    application_id INTEGER REFERENCES applications(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    due_at TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    metadata TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);
try { db.exec("ALTER TABLE jobs ADD COLUMN contact_email TEXT NOT NULL DEFAULT ''"); } catch { /* Column already exists. */ }

function now() { return new Date().toISOString(); }
function json(value, fallback) {
  try { return JSON.parse(value); } catch { return fallback; }
}
function mapJob(row) {
  if (!row) return null;
  return { ...row, matchedTerms: json(row.matched_terms, []), gaps: json(row.gaps, []) };
}
function mapApplication(row) {
  if (!row) return null;
  return { ...row };
}

function seedDemoJobs() {
  if (db.prepare('SELECT COUNT(*) AS count FROM jobs').get().count) return;
  const timestamp = now();
  const insert = db.prepare(`INSERT INTO jobs
    (external_key,title,company,location,work_mode,stipend,salary,contact_email,url,source,description,status,score,matched_terms,gaps,company_summary,posted_at,checked_at,created_at,updated_at)
    VALUES (@externalKey,@title,@company,@location,@workMode,@stipend,@salary,@contactEmail,@url,@source,@description,@status,@score,@matchedTerms,@gaps,@companySummary,@postedAt,@checkedAt,@createdAt,@updatedAt)`);
  const demo = [
    {
      externalKey: 'demo-thane-backend', title: 'Backend Developer Intern', company: 'Example Technologies', location: 'Thane', workMode: 'Hybrid', stipend: '₹15,000/month', salary: '₹15,000/month', contactEmail: '', url: 'https://example.com/jobs/backend-intern', source: 'demo',
      description: 'Build Python and FastAPI services, PostgreSQL APIs, Docker workflows, and production features with the backend team.', status: 'verified', score: 92, matchedTerms: JSON.stringify(['Python', 'FastAPI', 'PostgreSQL', 'Docker', 'Backend']), gaps: JSON.stringify(['Company details require verification']), companySummary: 'Product engineering team building API-driven software.', postedAt: timestamp, checkedAt: timestamp, createdAt: timestamp, updatedAt: timestamp
    },
    {
      externalKey: 'demo-mumbai-devops', title: 'DevOps Engineering Intern', company: 'Cloud Systems Lab', location: 'Mumbai', workMode: 'Hybrid', stipend: 'Stipend not stated', salary: 'Unknown', contactEmail: '', url: 'https://example.com/jobs/devops-intern', source: 'demo',
      description: 'Work on CI/CD, GitHub Actions, Docker, cloud deployments, observability, and security automation.', status: 'verified', score: 88, matchedTerms: JSON.stringify(['DevOps', 'Docker', 'GitHub Actions', 'Cloud']), gaps: JSON.stringify(['Stipend not stated']), companySummary: 'Engineering team focused on cloud platforms and delivery automation.', postedAt: timestamp, checkedAt: timestamp, createdAt: timestamp, updatedAt: timestamp
    },
    {
      externalKey: 'demo-remote-ai', title: 'Applied AI Engineering Intern', company: 'Vision Stack', location: 'Remote India', workMode: 'Remote', stipend: '₹10,000–₹20,000/month', salary: '₹10,000–₹20,000/month', contactEmail: '', url: 'https://example.com/jobs/ai-intern', source: 'demo',
      description: 'Build applied AI features, document and image pipelines, Python services, and evaluation workflows.', status: 'verified', score: 84, matchedTerms: JSON.stringify(['AI', 'Python', 'Computer Vision', 'FastAPI']), gaps: JSON.stringify(['Experience level to confirm']), companySummary: 'Applied AI team shipping document and image intelligence features.', postedAt: timestamp, checkedAt: timestamp, createdAt: timestamp, updatedAt: timestamp
    }
  ];
  const transaction = db.transaction(() => demo.forEach(job => insert.run(job)));
  transaction();
}
seedDemoJobs();

function listJobs({ status, q, limit = 50, offset = 0 } = {}) {
  const conditions = [];
  const params = {};
  if (status) { conditions.push('j.status = @status'); params.status = status; }
  if (q) { conditions.push('(LOWER(j.title) LIKE @q OR LOWER(j.company) LIKE @q OR LOWER(j.location) LIKE @q)'); params.q = `%${q.toLowerCase()}%`; }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT j.*, (SELECT COUNT(*) FROM applications a WHERE a.job_id=j.id) AS application_count FROM jobs j ${where} ORDER BY j.score DESC, j.updated_at DESC LIMIT @limit OFFSET @offset`).all({ ...params, limit, offset });
  return rows.map(mapJob);
}
function getJob(id) { return mapJob(db.prepare('SELECT * FROM jobs WHERE id=?').get(id)); }
function upsertJob(job) {
  const timestamp = now();
  const payload = {
    externalKey: job.externalKey || job.url,
    title: job.title || 'Untitled technical internship', company: job.company || 'Unknown company', location: job.location || 'Unknown',
    workMode: job.workMode || job.work_mode || 'Unknown', stipend: job.stipend || 'Unknown', salary: job.salary || job.stipend || 'Unknown', contactEmail: job.contactEmail || job.contact_email || '', url: job.url,
    source: job.source || 'discovery', description: job.description || '', status: job.status || 'new', score: Number(job.score || 0),
    matchedTerms: JSON.stringify(job.matchedTerms || job.matched_terms || []), gaps: JSON.stringify(job.gaps || []), companySummary: job.companySummary || '', postedAt: job.postedAt || null, checkedAt: job.checkedAt || timestamp, createdAt: timestamp, updatedAt: timestamp
  };
  db.prepare(`INSERT INTO jobs (external_key,title,company,location,work_mode,stipend,salary,contact_email,url,source,description,status,score,matched_terms,gaps,company_summary,posted_at,checked_at,created_at,updated_at)
    VALUES (@externalKey,@title,@company,@location,@workMode,@stipend,@salary,@contactEmail,@url,@source,@description,@status,@score,@matchedTerms,@gaps,@companySummary,@postedAt,@checkedAt,@createdAt,@updatedAt)
    ON CONFLICT(external_key) DO UPDATE SET title=@title,company=@company,location=@location,work_mode=@workMode,stipend=@stipend,salary=@salary,contact_email=@contactEmail,url=@url,source=@source,description=@description,status=@status,score=@score,matched_terms=@matchedTerms,gaps=@gaps,company_summary=@companySummary,posted_at=@postedAt,checked_at=@checkedAt,updated_at=@updatedAt`).run(payload);
  markMutated();
  return getJob(db.prepare('SELECT id FROM jobs WHERE external_key=?').get(payload.externalKey).id);
}
function createApplication({ jobId, channel, status = 'manual_required', automationStatus = 'not_started', failureReason = '', recipientEmail = '', subject = '', body = '', attachmentPath = '' }) {
  const timestamp = now();
  const result = db.prepare(`INSERT INTO applications (job_id,channel,status,automation_status,failure_reason,recipient_email,subject,body,attachment_path,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(jobId, channel, status, automationStatus, failureReason, recipientEmail, subject, body, attachmentPath, timestamp, timestamp);
  markMutated();
  return getApplication(result.lastInsertRowid);
}
function getApplication(id) {
  const row = db.prepare(`SELECT a.*, j.title,j.company,j.location,j.work_mode,j.url,j.stipend,j.salary,j.score FROM applications a JOIN jobs j ON j.id=a.job_id WHERE a.id=?`).get(id);
  return mapApplication(row);
}
function listApplications() {
  return db.prepare(`SELECT a.*, j.title,j.company,j.location,j.work_mode,j.url,j.stipend,j.salary,j.score FROM applications a JOIN jobs j ON j.id=a.job_id ORDER BY CASE WHEN a.response_at IS NOT NULL THEN 0 WHEN a.status IN ('response','interview','assessment','offer') THEN 1 ELSE 2 END, a.updated_at DESC`).all().map(mapApplication);
}
function updateApplication(id, patch) {
  const allowed = ['status','automation_status','failure_reason','recipient_email','subject','body','attachment_path','sent_at','response_excerpt','response_at','next_action','follow_up_at'];
  const entries = Object.entries(patch).filter(([key]) => allowed.includes(key));
  if (!entries.length) return getApplication(id);
  const set = entries.map(([key]) => `${key}=@${key}`).join(', ');
  const params = Object.fromEntries(entries); params.id = id; params.updated_at = now();
  db.prepare(`UPDATE applications SET ${set}, updated_at=@updated_at WHERE id=@id`).run(params);
  markMutated();
  return getApplication(id);
}
function addResponse({ applicationId, source, subject = '', body = '', receivedAt = now() }) {
  const result = db.prepare('INSERT INTO responses (application_id,source,subject,body,received_at,status) VALUES (?,?,?,?,?,?)').run(applicationId, source, subject, body, receivedAt, 'new');
  updateApplication(applicationId, { status: 'response', response_excerpt: body.slice(0, 500), response_at: receivedAt, next_action: 'Review response' });
  markMutated();
  return db.prepare('SELECT * FROM responses WHERE id=?').get(result.lastInsertRowid);
}
function listResponses() {
  return db.prepare(`SELECT r.*, a.channel,a.status AS application_status,j.title,j.company,j.url FROM responses r JOIN applications a ON a.id=r.application_id JOIN jobs j ON j.id=a.job_id ORDER BY r.status='new' DESC, r.received_at DESC`).all();
}
function addTask({ jobId = null, applicationId = null, type, title, dueAt = null, metadata = {} }) {
  const result = db.prepare('INSERT INTO tasks (job_id,application_id,type,title,due_at,status,metadata,created_at) VALUES (?,?,?,?,?,?,?,?)').run(jobId, applicationId, type, title, dueAt, 'open', JSON.stringify(metadata), now());
  markMutated();
  return db.prepare('SELECT * FROM tasks WHERE id=?').get(result.lastInsertRowid);
}
function listOpenTasks() { return db.prepare("SELECT * FROM tasks WHERE status='open' ORDER BY due_at IS NULL, due_at ASC, created_at DESC").all(); }
function summary() {
  return {
    jobs: db.prepare("SELECT COUNT(*) AS count FROM jobs WHERE status NOT IN ('rejected','closed')").get().count,
    manualQueue: db.prepare("SELECT COUNT(*) AS count FROM applications WHERE status='manual_required'").get().count,
    applied: db.prepare("SELECT COUNT(*) AS count FROM applications WHERE status IN ('applied','assessment','interview','offer','response')").get().count,
    newResponses: db.prepare("SELECT COUNT(*) AS count FROM responses WHERE status='new'").get().count,
    openTasks: db.prepare("SELECT COUNT(*) AS count FROM tasks WHERE status='open'").get().count
  };
}
function getProfile() {
  const candidates = [
    process.env.PROFILE_PATH,
    path.join(__dirname, '..', 'candidate-profile.json'),
    path.resolve(__dirname, '..', '..', 'candidate-profile.json')
  ].filter(Boolean);
  for (const profilePath of candidates) {
    try { return JSON.parse(fs.readFileSync(profilePath, 'utf8')); } catch { /* Try the next location. */ }
  }
  return { name: 'Daksh Mulundkar', contact: { email: 'bydaksh2806@gmail.com', github: 'https://github.com/Dakshmulundkar' } };
}
module.exports = { db, now, listJobs, getJob, upsertJob, createApplication, getApplication, listApplications, updateApplication, addResponse, listResponses, addTask, listOpenTasks, summary, getProfile, setMutationListener };
