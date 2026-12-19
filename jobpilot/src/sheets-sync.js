const { db, setMutationListener } = require('./db');
const { isAppsScriptConfigured, readCloudTables, writeCloudTables } = require('./google');

const tabs = {
  jobs: {
    title: 'Jobs',
    columns: ['id', 'external_key', 'title', 'company', 'location', 'work_mode', 'stipend', 'salary', 'contact_email', 'url', 'source', 'description', 'status', 'score', 'matched_terms', 'gaps', 'company_summary', 'posted_at', 'checked_at', 'created_at', 'updated_at']
  },
  applications: {
    title: 'Applications',
    columns: ['id', 'job_id', 'channel', 'status', 'automation_status', 'failure_reason', 'recipient_email', 'subject', 'body', 'attachment_path', 'sent_at', 'response_excerpt', 'response_at', 'next_action', 'follow_up_at', 'created_at', 'updated_at']
  },
  responses: {
    title: 'Responses',
    columns: ['id', 'application_id', 'source', 'subject', 'body', 'received_at', 'status']
  },
  tasks: {
    title: 'Tasks',
    columns: ['id', 'job_id', 'application_id', 'type', 'title', 'due_at', 'status', 'metadata', 'created_at']
  },
  settings: {
    title: 'Settings',
    columns: ['key', 'value']
  }
};

const numericColumns = new Set(['id', 'job_id', 'application_id', 'score']);
const nullableColumns = new Set(['posted_at', 'checked_at', 'sent_at', 'response_at', 'follow_up_at', 'due_at']);
let syncTimer = null;
let activeSync = null;

function isSheetsConfigured() { return isAppsScriptConfigured(); }

function localSnapshot() {
  return {
    jobs: db.prepare('SELECT * FROM jobs ORDER BY id').all(),
    applications: db.prepare('SELECT * FROM applications ORDER BY id').all(),
    responses: db.prepare('SELECT * FROM responses ORDER BY id').all(),
    tasks: db.prepare('SELECT * FROM tasks ORDER BY id').all(),
    settings: db.prepare('SELECT * FROM settings ORDER BY key').all()
  };
}

function normalizeRows(key, rows = []) {
  const columns = tabs[key].columns;
  return rows.filter(row => row && typeof row === 'object').map(row => {
    const normalized = {};
    for (const column of columns) {
      let value = row[column];
      if (value === '' && nullableColumns.has(column)) value = null;
      if (numericColumns.has(column) && value !== '' && value !== null && value !== undefined) value = Number(value);
      normalized[column] = value === undefined ? '' : value;
    }
    return normalized;
  });
}

async function syncToSheets() {
  if (!isSheetsConfigured()) return { synced: false, skipped: true };
  if (activeSync) return activeSync;
  activeSync = writeCloudTables(localSnapshot()).finally(() => { activeSync = null; });
  return activeSync;
}

function scheduleSync() {
  if (!isSheetsConfigured()) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    syncToSheets().catch(error => console.error('Google Sheets sync failed:', error.message));
  }, 750);
}

function replaceLocalData(snapshot) {
  const clear = db.transaction(() => {
    db.exec('DELETE FROM responses; DELETE FROM tasks; DELETE FROM applications; DELETE FROM jobs; DELETE FROM settings;');
    for (const [key, tab] of Object.entries(tabs)) {
      const placeholders = tab.columns.map(() => '?').join(',');
      const insert = db.prepare(`INSERT OR REPLACE INTO ${key} (${tab.columns.join(',')}) VALUES (${placeholders})`);
      for (const row of normalizeRows(key, snapshot[key])) insert.run(tab.columns.map(column => row[column] ?? null));
    }
  });
  clear();
}

async function hydrateFromSheets() {
  if (!isSheetsConfigured()) return { configured: false, hydrated: false };
  const snapshot = await readCloudTables();
  if (!snapshot.jobs || !snapshot.jobs.length) return { configured: true, hydrated: false, empty: true };
  replaceLocalData(snapshot);
  return { configured: true, hydrated: true, counts: Object.fromEntries(Object.keys(tabs).map(key => [key, (snapshot[key] || []).length])) };
}

setMutationListener(scheduleSync);

module.exports = { isSheetsConfigured, syncToSheets, hydrateFromSheets };
