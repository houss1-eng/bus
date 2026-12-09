import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { authorize } from '../middleware/auth.js';
import { hhmm, idSchema, paramId, validate } from '../middleware/validate.js';
import { auditReq } from '../services/audit.service.js';
import { sendNotifications } from '../services/notification.service.js';
import { badRequest, notFound } from '../utils/errors.js';
import { pagination } from '../utils/serializers.js';

const router = Router();
const CATEGORIES = ['trip', 'pickup', 'alert', 'announcement', 'system'];

// ─── Personal notification center (every role) ──────────────────────────
router.get('/', async (req, res) => {
  const where = { recipientId: req.user.id };
  if (CATEGORIES.includes(req.query.category)) where.category = req.query.category;
  if (req.query.unread === 'true') where.isRead = false;
  const { page, limit, skip } = pagination(req.query, { defaultLimit: 20, maxLimit: 100 });
  const [items, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { recipientId: req.user.id, isRead: false } }),
  ]);
  res.json({ items, total, unreadCount, page, limit });
});

router.get('/unread-count', async (req, res) => {
  res.json({ unreadCount: await prisma.notification.count({ where: { recipientId: req.user.id, isRead: false } }) });
});

router.patch('/:id/read', paramId(), async (req, res) => {
  const r = await prisma.notification.updateMany({
    where: { id: req.params.id, recipientId: req.user.id },
    data: { isRead: true, readAt: new Date() },
  });
  if (!r.count) throw notFound('Notification not found.');
  res.json({ ok: true });
});

router.post('/read-all', async (req, res) => {
  const r = await prisma.notification.updateMany({ where: { recipientId: req.user.id, isRead: false }, data: { isRead: true, readAt: new Date() } });
  res.json({ updated: r.count });
});

router.delete('/:id', paramId(), async (req, res) => {
  const r = await prisma.notification.deleteMany({ where: { id: req.params.id, recipientId: req.user.id } });
  if (!r.count) throw notFound('Notification not found.');
  res.json({ ok: true });
});

router.delete('/', async (req, res) => {
  const where = { recipientId: req.user.id };
  if (req.query.onlyRead !== 'false') where.isRead = true;
  const r = await prisma.notification.deleteMany({ where });
  res.json({ deleted: r.count });
});

// ─── Administrator broadcasting ─────────────────────────────────────────
const sendSchema = z.object({
  audience: z.enum(['all_parents', 'parents', 'bus', 'route', 'all_drivers', 'drivers', 'everyone']),
  recipientIds: z.array(idSchema).max(500).optional().default([]),
  busId: idSchema.optional(),
  routeId: idSchema.optional(),
  type: z.enum(['announcement', 'delay', 'route_change', 'bus_unavailable', 'schedule_change', 'admin_message']),
  title: z.string().trim().min(2).max(120),
  message: z.string().trim().min(2).max(1000),
  newEta: hhmm.optional(),
});

const ids = (rows) => rows.map((r) => r.id);
const parentIdsOfStudents = (students) => students.flatMap((s) => s.parents.map((p) => p.id));

async function resolveAudience({ audience, recipientIds, busId, routeId }) {
  switch (audience) {
    case 'all_parents':
      return { ids: ids(await prisma.user.findMany({ where: { role: 'parent', isActive: true }, select: { id: true } })), label: 'All parents' };
    case 'all_drivers':
      return { ids: ids(await prisma.user.findMany({ where: { role: 'driver', isActive: true }, select: { id: true } })), label: 'All drivers' };
    case 'everyone':
      return {
        ids: ids(await prisma.user.findMany({ where: { role: { in: ['parent', 'driver'] }, isActive: true }, select: { id: true } })),
        label: 'All parents & drivers',
      };
    case 'parents':
    case 'drivers': {
      const role = audience === 'parents' ? 'parent' : 'driver';
      if (!recipientIds.length) throw badRequest(`Select at least one ${role}.`);
      const users = await prisma.user.findMany({ where: { id: { in: recipientIds }, role, isActive: true }, select: { id: true, fullName: true } });
      return { ids: ids(users), label: users.length === 1 ? users[0].fullName : `${users.length} selected ${role}s` };
    }
    case 'bus': {
      const bus = busId ? await prisma.bus.findUnique({ where: { id: busId }, select: { id: true, registrationNumber: true, driverId: true } }) : null;
      if (!bus) throw badRequest('Select a bus.');
      const students = await prisma.student.findMany({ where: { busId: bus.id, isActive: true }, select: { parents: { select: { id: true } } } });
      return { ids: [...parentIdsOfStudents(students), ...(bus.driverId ? [bus.driverId] : [])], label: `Bus ${bus.registrationNumber}`, busId: bus.id };
    }
    case 'route': {
      const route = routeId
        ? await prisma.route.findUnique({ where: { id: routeId }, select: { id: true, name: true, assignedBusId: true, assignedBus: { select: { driverId: true } } } })
        : null;
      if (!route) throw badRequest('Select a route.');
      const students = await prisma.student.findMany({ where: { routeId: route.id, isActive: true }, select: { parents: { select: { id: true } } } });
      const driverId = route.assignedBus?.driverId;
      return { ids: [...parentIdsOfStudents(students), ...(driverId ? [driverId] : [])], label: route.name, busId: route.assignedBusId };
    }
    default:
      throw badRequest('Unknown audience.');
  }
}

router.post('/send', authorize('admin'), validate(sendSchema), async (req, res) => {
  const { ids: recipients, label, busId } = await resolveAudience(req.body);
  if (!recipients.length) throw badRequest('No recipients match this audience.');
  const batchId = crypto.randomUUID();
  const docs = await sendNotifications(recipients, {
    type: req.body.type,
    title: req.body.title,
    message: req.body.message,
    busId: busId ?? null,
    batchId,
    sentById: req.user.id,
    audience: label,
    data: req.body.newEta ? { eta: req.body.newEta } : undefined,
  });
  await auditReq(req, 'notification.send', {
    entityType: 'notification',
    entityId: batchId,
    summary: `Sent "${req.body.title}" to ${label} (${docs.length} recipient${docs.length === 1 ? '' : 's'})`,
  });
  res.status(201).json({ batchId, recipients: docs.length });
});

router.get('/history', authorize('admin'), async (req, res) => {
  const limit = Math.min(100, Number(req.query.limit) || 50);
  const rows = await prisma.$queryRaw`
    SELECT n."batchId",
           MIN(n.title) AS title,
           MIN(n.message) AS message,
           MIN(n.type) AS type,
           MIN(n.category::text) AS category,
           MIN(n.audience) AS audience,
           MIN(n."createdAt") AS "createdAt",
           COUNT(*)::int AS recipients,
           COUNT(*) FILTER (WHERE n."isRead")::int AS read,
           MIN(u."fullName") AS "sentByName"
    FROM "Notification" n
    LEFT JOIN "User" u ON u.id = n."sentById"
    WHERE n."batchId" IS NOT NULL AND n."sentById" IS NOT NULL
    GROUP BY n."batchId"
    ORDER BY MIN(n."createdAt") DESC
    LIMIT ${limit}`;
  res.json({ items: rows.map((r) => ({ ...r, id: r.batchId, sentByName: r.sentByName ?? 'Administrator' })) });
});

export default router;
