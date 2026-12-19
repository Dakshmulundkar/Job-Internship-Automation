const JOBPILOT_TABS = {
  jobs: ['Jobs', ['id', 'external_key', 'title', 'company', 'location', 'work_mode', 'stipend', 'salary', 'contact_email', 'url', 'source', 'description', 'status', 'score', 'matched_terms', 'gaps', 'company_summary', 'posted_at', 'checked_at', 'created_at', 'updated_at']],
  applications: ['Applications', ['id', 'job_id', 'channel', 'status', 'automation_status', 'failure_reason', 'recipient_email', 'subject', 'body', 'attachment_path', 'sent_at', 'response_excerpt', 'response_at', 'next_action', 'follow_up_at', 'created_at', 'updated_at']],
  responses: ['Responses', ['id', 'application_id', 'source', 'subject', 'body', 'received_at', 'status']],
  tasks: ['Tasks', ['id', 'job_id', 'application_id', 'type', 'title', 'due_at', 'status', 'metadata', 'created_at']],
  settings: ['Settings', ['key', 'value']]
};

function jsonResponse(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

function authorized(body) {
  const expected = PropertiesService.getScriptProperties().getProperty('JOBPILOT_TOKEN');
  return Boolean(expected && body && body.token && body.token === expected);
}

function getSpreadsheet() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getOrCreateSheet(title) {
  const spreadsheet = getSpreadsheet();
  return spreadsheet.getSheetByName(title) || spreadsheet.insertSheet(title);
}

function readTables() {
  const result = {};
  Object.keys(JOBPILOT_TABS).forEach(key => {
    const [title, columns] = JOBPILOT_TABS[key];
    const sheet = getOrCreateSheet(title);
    const values = sheet.getDataRange().getValues();
    if (values.length < 2) {
      result[key] = [];
      return;
    }
    const headers = values[0].map(String);
    result[key] = values.slice(1).filter(row => row.some(cell => cell !== '')).map(row => {
      const item = {};
      columns.forEach(column => {
        const index = headers.indexOf(column);
        item[column] = index >= 0 ? row[index] : '';
      });
      return item;
    });
  });
  return result;
}

function writeTables(tables) {
  Object.keys(JOBPILOT_TABS).forEach(key => {
    const [title, columns] = JOBPILOT_TABS[key];
    const sheet = getOrCreateSheet(title);
    sheet.clearContents();
    const rows = [columns].concat((tables[key] || []).map(row => columns.map(column => row[column] === null || row[column] === undefined ? '' : row[column])));
    sheet.getRange(1, 1, rows.length, columns.length).setValues(rows);
  });
  return { counts: Object.fromEntries(Object.keys(JOBPILOT_TABS).map(key => [key, (tables[key] || []).length])) };
}

function downloadResume(fileId) {
  const blob = DriveApp.getFileById(fileId).getBlob();
  return { filename: blob.getName(), mimeType: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) };
}

function doPost(event) {
  try {
    const body = JSON.parse((event.postData && event.postData.contents) || '{}');
    if (!authorized(body)) return jsonResponse({ ok: false, error: 'Unauthorized' });
    if (body.action === 'read') return jsonResponse({ ok: true, tables: readTables() });
    if (body.action === 'write') return jsonResponse({ ok: true, ...writeTables(body.tables || {}) });
    if (body.action === 'downloadResume') return jsonResponse({ ok: true, ...downloadResume(body.fileId) });
    return jsonResponse({ ok: false, error: 'Unknown action' });
  } catch (error) {
    return jsonResponse({ ok: false, error: error.message });
  }
}
