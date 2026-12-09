import { env } from '../config/env.js';
import { prisma } from '../config/db.js';
import { logger } from '../utils/logger.js';

let transporterPromise = null;

export const emailConfigured = () => Boolean(env.smtp.host);

async function getTransporter() {
  if (!emailConfigured()) return null;
  if (!transporterPromise) {
    transporterPromise = import('nodemailer').then(({ default: nodemailer }) =>
      nodemailer.createTransport({
        host: env.smtp.host,
        port: env.smtp.port,
        secure: env.smtp.secure,
        auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
      }),
    );
  }
  return transporterPromise;
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function layout(title, bodyHtml) {
  return `<!doctype html><html><body style="margin:0;background:#F5F7FA;font-family:Segoe UI,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
  <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;overflow:hidden">
  <tr><td style="background:#142D4E;color:#fff;padding:20px 28px;font-size:18px;font-weight:700">🚌 SchoolBus Connect</td></tr>
  <tr><td style="padding:28px;color:#142D4E"><h2 style="margin:0 0 12px;font-size:20px">${escapeHtml(title)}</h2>${bodyHtml}</td></tr>
  <tr><td style="padding:16px 28px;color:#64748b;font-size:12px;border-top:1px solid #eef2f7">${escapeHtml(env.schoolName)}</td></tr>
  </table></td></tr></table></body></html>`;
}

export async function sendEmail({ to, subject, text, html }) {
  const transporter = await getTransporter();
  if (!transporter) return false;
  try {
    await transporter.sendMail({ from: env.smtp.from, to, subject, text, html: html ?? layout(subject, `<p>${escapeHtml(text)}</p>`) });
    return true;
  } catch (err) {
    logger.warn(`Email to ${to} failed: ${err.message}`);
    return false;
  }
}

export async function sendPasswordResetEmail(user, resetUrl) {
  const html = layout(
    'Reset your password',
    `<p>Hello ${escapeHtml(user.fullName)},</p>
     <p>We received a request to reset your SchoolBus Connect password. This link is valid for 30 minutes.</p>
     <p style="margin:24px 0"><a href="${resetUrl}" style="background:#FFC83D;color:#142D4E;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700">Choose a new password</a></p>
     <p style="color:#64748b">If you did not request this, you can safely ignore this email.</p>`,
  );
  return sendEmail({ to: user.email, subject: 'Reset your SchoolBus Connect password', text: `Reset your password: ${resetUrl}`, html });
}

/** Emails a notification to users who opted in to email notifications. */
export async function emailNotification(userIds, { title, message }) {
  if (!emailConfigured() || !userIds.length) return;
  const users = await prisma.user.findMany({
    where: { id: { in: userIds }, isActive: true, emailNotifications: true },
    select: { email: true },
  });
  await Promise.all(users.map((u) => sendEmail({ to: u.email, subject: title, text: message })));
}
