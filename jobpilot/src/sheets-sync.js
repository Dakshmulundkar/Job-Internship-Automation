const { db, setMutationListener } = require('./db');
const { isGoogleConfigured, getSheetsClient } = require('./google');

const spreadsheetId = () => process.env.GOOGLE_SHEET_ID;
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

function isSheetsConfigured() {
  return isGoogleConfigured() && Boolean(spreadsheetId());
}

function quoteTab(title) {
  return `'${title.replaceAll("'", "''")}'`;
}

async function ensureTabs(sheets) {
  const existing = await sheets.spreadsheets.get({ spreadsheetId: spreadsheetId(), fields: 'sheets.properties' });
  const names = new Set((existing.data.sheets || []).map(sheet => sheet.properties.title));
  const requests = Object.values(tabs)
    .filter(tab => !names.has(tab.title))
    .map(tab => ({ addSheet: { properties: { title: tab.title } } }));
  if (requests.length) await sheets.spreadsheets.batchUpdate({ spreadsheetId: spreadsheetId(), requestBody: { requests } });
}

function toCells(row, columns) {
  return columns.map(column => row[column] === null || row[column] === undefined ? '' : String(row[column]));
}

function fromCell(value, column) {
  if (value === '' && nullableColumns.has(column)) return null;
  if (numericColumns.has(column)) return value === '' ? null : Number(value);
  return value === undefined ? '' : value;
}

function rowObjects(values, columns) {
  if (!values || values.length < 2) return [];
  const headers = values[0];
  return values.slice(1).filter(row => row.some(cell => cell !== '')).map(row => {
    const item = {};
    columns.forEach(column => {
      const index = headers.indexOf(column);
      item[column] = fromCell(index >= 0 ? row[index] : '', column);
    });
    return item;
  });
}

async function readTab(sheets, tab) {
  const response = await sheets.spreadsheets.values.get({ spreadsheetId: spreadsheetId(), range: `${quoteTab(tab.title)}!A:ZZ` });
  return rowObjects(response.data.values || [], tab.columns);
}

async function writeTab(sheets, tab, rows) {
  const values = [tab.columns, ...rows.map(row => toCells(row, tab.columns))];
  await sheets.spreadsheets.values.clear({ spreadsheetId: spreadsheetId(), range: `${quoteTab(tab.title)}!A:ZZ` });
  await sheets.spreadsheets.values.update({
    spreadsheetId: spreadsheetId(),
    range: `${quoteTab(tab.title)}!A1`,
    valueInputOption: 'RAW',
    requestBody: { values }
  });
}

function localSnapshot() {
  return {
    jobs: db.prepare('SELECT * FROM jobs ORDER BY id').all(),
    applications: db.prepare('SELECT * FROM applications ORDER BY id').all(),
    responses: db.prepare('SELECT * FROM responses ORDER BY id').all(),
    tasks: db.prepare('SELECT * FROM tasks ORDER BY id').all(),
    settings: db.prepare('SELECT * FROM settings ORDER BY key').all()
  };
}

async function syncToSheets() {
  if (!isSheetsConfigured()) return { synced: false, skipped: true };
  if (activeSync) return activeSync;
  activeSync = (async () => {
    const sheets = getSheetsClient();
    await ensureTabs(sheets);
    const snapshot = localSnapshot();
    for (const [key, tab] of Object.entries(tabs)) await writeTab(sheets, tab, snapshot[key]);
    return { synced: true, counts: Object.fromEntries(Object.entries(snapshot).map(([key, rows]) => [key, rows.length])) };
  })().finally(() => { activeSync = null; });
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
    const insert = {};
    for (const [key, tab] of Object.entries(tabs)) {
      const placeholders = tab.columns.map(() => '?').join(',');
      insert[key] = db.prepare(`INSERT OR REPLACE INTO ${key} (${tab.columns.join(',')}) VALUES (${placeholders})`);
      for (const row of snapshot[key]) insert[key].run(tab.columns.map(column => row[column] ?? null));
    }
  });
  clear();
}

async function hydrateFromSheets() {
  if (!isSheetsConfigured()) return { configured: false, hydrated: false };
  const sheets = getSheetsClient();
  await ensureTabs(sheets);
  const snapshot = {};
  for (const [key, tab] of Object.entries(tabs)) snapshot[key] = await readTab(sheets, tab);
  if (!snapshot.jobs.length) return { configured: true, hydrated: false, empty: true };
  replaceLocalData(snapshot);
  return { configured: true, hydrated: true, counts: Object.fromEntries(Object.entries(snapshot).map(([key, rows]) => [key, rows.length])) };
}

setMutationListener(scheduleSync);

module.exports = { isSheetsConfigured, syncToSheets, hydrateFromSheets };
