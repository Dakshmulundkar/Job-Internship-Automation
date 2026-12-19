const nodemailer = require('nodemailer');
const fs = require('node:fs');
const { downloadDriveFile } = require('./google');

function getTransport() {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) throw new Error('Email is not configured. Set SMTP_USER and SMTP_PASS.');
  if (process.env.SMTP_HOST) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 465),
      secure: String(process.env.SMTP_SECURE || 'true') === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
  }
  return nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
}

async function sendApplicationEmail({ to, subject, body, attachmentPath }) {
  if (!to || !to.includes('@')) throw new Error('A valid recipient email is required.');
  const resolvedAttachment = attachmentPath || process.env.RESUME_PATH;
  const attachments = resolvedAttachment && fs.existsSync(resolvedAttachment)
    ? [{ filename: 'Daksh-Mulundkar-Resume.pdf', path: resolvedAttachment }]
    : process.env.GOOGLE_DRIVE_RESUME_FILE_ID
      ? [{ filename: process.env.GOOGLE_DRIVE_RESUME_FILENAME || 'Daksh-Mulundkar-Resume.pdf', content: await downloadDriveFile() }]
      : [];
  if (String(process.env.REQUIRE_RESUME_ATTACHMENT || 'false') === 'true' && !attachments.length) {
    throw new Error(`Resume attachment not found. Set GOOGLE_DRIVE_RESUME_FILE_ID or provide RESUME_PATH.`);
  }
  const info = await getTransport().sendMail({ from: process.env.EMAIL_FROM || process.env.SMTP_USER, to, subject, text: body, attachments });
  return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected };
}

async function sendTextEmail({ to, subject, body }) {
  if (!to || !to.includes('@')) throw new Error('A valid recipient email is required.');
  const info = await getTransport().sendMail({ from: process.env.EMAIL_FROM || process.env.SMTP_USER, to, subject, text: body });
  return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected };
}

module.exports = { sendApplicationEmail, sendTextEmail };
