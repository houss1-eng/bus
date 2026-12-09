import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { email, imageDataUrl, optionalPhone, password, validate } from '../middleware/validate.js';
import { audit, auditReq } from '../services/audit.service.js';
import { sendPasswordResetEmail } from '../services/email.service.js';
import { disconnectUser } from '../services/realtime.js';
import { badRequest, unauthorized } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { publicUser } from '../utils/serializers.js';

const router = Router();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const hashPassword = (plain) => bcrypt.hash(plain, 11);
// Used to keep login timing identical whether or not the email exists.
const DUMMY_HASH = bcrypt.hashSync('timing-safe-dummy-password', 11);

const limiter = (limit, windowMin = 15) =>
  rateLimit({
    windowMs: windowMin * 60 * 1000,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message: 'Too many attempts. Please wait a few minutes and try again.' },
  });

router.post(
  '/login',
  limiter(env.isProd ? 10 : 100),
  validate(z.object({ email, password: z.string().min(1).max(128), remember: z.boolean().optional().default(false) })),
  async (req, res) => {
    const user = await prisma.user.findUnique({ where: { email: req.body.email }, omit: { password: false } });
    const valid = await bcrypt.compare(req.body.password, user?.password ?? DUMMY_HASH);
    if (!user || !valid || !user.isActive) {
      if (user) await audit(user, 'auth.login_failed', { summary: 'Failed sign-in attempt', ip: req.ip });
      throw unauthorized(user && valid && !user.isActive ? 'This account has been deactivated.' : 'Incorrect email or password.');
    }
    const updated = await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await audit(user, 'auth.login', { entityType: 'user', entityId: user.id, summary: 'Signed in', ip: req.ip });
    res.json({ token: signToken(updated, req.body.remember), user: publicUser(updated) });
  },
);

router.post('/forgot-password', limiter(env.isProd ? 5 : 50), validate(z.object({ email })), async (req, res) => {
  const user = await prisma.user.findUnique({ where: { email: req.body.email } });
  let devResetUrl;
  if (user?.isActive) {
    const raw = crypto.randomBytes(32).toString('hex');
    await prisma.user.update({
      where: { id: user.id },
      data: { resetPasswordToken: sha256(raw), resetPasswordExpires: new Date(Date.now() + 30 * 60000) },
    });
    const url = `${env.clientUrls[0]}/reset-password/${raw}`;
    const sent = await sendPasswordResetEmail(user, url);
    if (!env.isProd) {
      logger.info(`[dev] Password reset link for ${user.email}: ${url}`);
      if (!sent) devResetUrl = url; // Development convenience only – never exposed in production
    }
    await audit(user, 'auth.password_reset_requested', {
      entityType: 'user',
      entityId: user.id,
      summary: 'Requested a password reset link',
      ip: req.ip,
    });
  }
  res.json({ message: 'If an account exists for this email, a reset link has been sent.', devResetUrl });
});

router.post(
  '/reset-password',
  limiter(env.isProd ? 10 : 50),
  validate(z.object({ token: z.string().min(20).max(200), password })),
  async (req, res) => {
    const user = await prisma.user.findFirst({
      where: { resetPasswordToken: sha256(req.body.token), resetPasswordExpires: { gt: new Date() } },
    });
    if (!user) throw badRequest('This reset link is invalid or has expired. Please request a new one.');
    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: await hashPassword(req.body.password),
        resetPasswordToken: null,
        resetPasswordExpires: null,
        tokenVersion: { increment: 1 },
      },
    });
    disconnectUser(user.id);
    await audit(user, 'auth.password_reset', { entityType: 'user', entityId: user.id, summary: 'Reset their password with an email link', ip: req.ip });
    res.json({ message: 'Your password has been updated. You can now sign in.' });
  },
);

router.get('/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));

router.patch(
  '/me',
  authenticate,
  validate(
    z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      phone: optionalPhone,
      email: email.optional(),
      currentPassword: z.string().max(128).optional(),
      profileImage: imageDataUrl,
      notificationPrefs: z.object({ push: z.boolean(), email: z.boolean() }).partial().optional(),
    }),
  ),
  async (req, res) => {
    const { fullName, phone, email: newEmail, currentPassword, profileImage, notificationPrefs } = req.body;
    const data = {};
    if (newEmail && newEmail !== req.user.email) {
      const me = await prisma.user.findUnique({ where: { id: req.user.id }, omit: { password: false } });
      if (!currentPassword || !(await bcrypt.compare(currentPassword, me.password))) {
        throw badRequest('Please confirm your current password to change your email.');
      }
      data.email = newEmail;
    }
    if (fullName !== undefined) data.fullName = fullName;
    if (phone !== undefined) data.phone = phone;
    if (profileImage !== undefined) data.profileImage = profileImage;
    if (notificationPrefs?.push !== undefined) data.pushNotifications = notificationPrefs.push;
    if (notificationPrefs?.email !== undefined) data.emailNotifications = notificationPrefs.email;
    const user = await prisma.user.update({ where: { id: req.user.id }, data });
    await auditReq(req, 'profile.update', { entityType: 'user', entityId: user.id, summary: 'Updated their profile' });
    res.json({ user: publicUser(user) });
  },
);

router.post(
  '/change-password',
  authenticate,
  validate(z.object({ currentPassword: z.string().min(1).max(128), newPassword: password, remember: z.boolean().optional() })),
  async (req, res) => {
    const me = await prisma.user.findUnique({ where: { id: req.user.id }, omit: { password: false } });
    if (!(await bcrypt.compare(req.body.currentPassword, me.password))) throw badRequest('Your current password is incorrect.');
    const user = await prisma.user.update({
      where: { id: me.id },
      data: { password: await hashPassword(req.body.newPassword), tokenVersion: { increment: 1 } },
    });
    disconnectUser(user.id);
    await auditReq(req, 'auth.password_change', { entityType: 'user', entityId: user.id, summary: 'Changed their password' });
    res.json({ message: 'Password updated.', token: signToken(user, req.body.remember) });
  },
);

router.post('/fcm-token', authenticate, validate(z.object({ token: z.string().min(10).max(4096) })), async (req, res) => {
  const me = await prisma.user.findUnique({ where: { id: req.user.id }, select: { fcmTokens: true } });
  const tokens = [...(me.fcmTokens ?? []).filter((t) => t !== req.body.token), req.body.token].slice(-10);
  await prisma.user.update({ where: { id: req.user.id }, data: { fcmTokens: tokens } });
  res.json({ ok: true });
});

router.post(
  '/logout',
  authenticate,
  validate(z.object({ fcmToken: z.string().max(4096).optional(), allDevices: z.boolean().optional() })),
  async (req, res) => {
    const data = {};
    if (req.body.fcmToken) {
      const me = await prisma.user.findUnique({ where: { id: req.user.id }, select: { fcmTokens: true } });
      data.fcmTokens = (me.fcmTokens ?? []).filter((t) => t !== req.body.fcmToken);
    }
    if (req.body.allDevices) data.tokenVersion = { increment: 1 };
    if (Object.keys(data).length) await prisma.user.update({ where: { id: req.user.id }, data });
    if (req.body.allDevices) disconnectUser(req.user.id);
    await auditReq(req, 'auth.logout', { entityType: 'user', entityId: req.user.id, summary: req.body?.allDevices ? 'Signed out of all devices' : 'Signed out' });
    res.json({ ok: true });
  },
);

export default router;
