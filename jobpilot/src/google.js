const { google } = require('googleapis');

function isGoogleConfigured() {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.GOOGLE_REFRESH_TOKEN
  );
}

function getAuth() {
  if (!isGoogleConfigured()) throw new Error('Google integration is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN.');
  const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  auth.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
  return auth;
}

function getSheetsClient() {
  return google.sheets({ version: 'v4', auth: getAuth() });
}

function getDriveClient() {
  return google.drive({ version: 'v3', auth: getAuth() });
}

async function downloadDriveFile(fileId = process.env.GOOGLE_DRIVE_RESUME_FILE_ID) {
  if (!fileId) throw new Error('GOOGLE_DRIVE_RESUME_FILE_ID is not configured.');
  const response = await getDriveClient().files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer' });
  return Buffer.from(response.data);
}

module.exports = { isGoogleConfigured, getSheetsClient, downloadDriveFile };
