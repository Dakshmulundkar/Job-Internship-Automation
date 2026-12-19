function isAppsScriptConfigured() {
  return Boolean(process.env.GOOGLE_APPS_SCRIPT_URL && process.env.GOOGLE_APPS_SCRIPT_TOKEN);
}

async function callAppsScript(action, payload = {}) {
  if (!isAppsScriptConfigured()) throw new Error('Google Apps Script is not configured. Set GOOGLE_APPS_SCRIPT_URL and GOOGLE_APPS_SCRIPT_TOKEN.');
  const response = await fetch(process.env.GOOGLE_APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, token: process.env.GOOGLE_APPS_SCRIPT_TOKEN, ...payload })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) throw new Error(result.error || `Google Apps Script request failed with ${response.status}`);
  return result;
}

async function readCloudTables() {
  const result = await callAppsScript('read');
  return result.tables || {};
}

async function writeCloudTables(tables) {
  return callAppsScript('write', { tables });
}

async function downloadDriveFile(fileId = process.env.GOOGLE_DRIVE_RESUME_FILE_ID) {
  if (!fileId) throw new Error('GOOGLE_DRIVE_RESUME_FILE_ID is not configured.');
  const result = await callAppsScript('downloadResume', { fileId });
  if (!result.base64) throw new Error('Google Apps Script returned no resume data.');
  return Buffer.from(result.base64, 'base64');
}

module.exports = { isAppsScriptConfigured, readCloudTables, writeCloudTables, downloadDriveFile };
