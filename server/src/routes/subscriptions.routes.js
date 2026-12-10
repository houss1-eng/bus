import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { nullableId, paramId, validate } from '../middleware/validate.js';
import { refreshParentBusRooms } from '../services/assignment.service.js';
import { auditReq } from '../services/audit.service.js';
import { notifyDecision, openMonths } from '../services/subscription.service.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { monthKey, monthLabel } from '../utils/time.js';
import { rebuildFlexibleRoute } from '../services/flexRoute.service.js';
import { resolveRouteAssignment } from './students.routes.js';

const router = Router();

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];

const include = {
  student: {
    select: {
      id: true,
      fullName: true,
      photo: true,
      grade: true,
      isActive: true,
      routeId: true,
      pickupStopId: true,
      dropoffStopId: true,
      route: { select: { id: true, name: true, color: true, flexible: true } },
      pickupStop: { select: { id: true, name: true, address: true } },
    },
  },
  requestedBy: { select: { id: true, fullName: true, email: true, phone: true } },
  decidedBy: { select: { id: true, fullName: true } },
};

router.get('/', async (req, res) => {
  const [current] = openMonths();
  const month = MONTH.test(String(req.query.month ?? '')) ? req.query.month : current;
  const where = { month };
  if (STATUSES.includes(req.query.status)) where.status = req.query.status;
  const [items, counts, known] = await Promise.all([
    prisma.subscription.findMany({ where, include, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }] }),
    prisma.subscription.groupBy({ by: ['status'], where: { month }, _count: { _all: true } }),
    prisma.subscription.findMany({ distinct: ['month'], select: { month: true } }),
  ]);
  const months = [...new Set([...openMonths(), ...known.map((k) => k.month)])].sort().reverse();
  const pendingTotal = await prisma.subscription.count({ where: { status: 'pending' } });
  res.json({
    month,
    months,
    items,
    counts: Object.fromEntries(STATUSES.map((s) => [s, counts.find((c) => c.status === s)?._count._all ?? 0])),
    pendingTotal,
  });
});

/** Loads a request with what a decision needs, and checks its status. */
async function loadForDecision(id, allowed) {
  const subscription = await prisma.subscription.findUnique({
    where: { id },
    include: { student: { include: { parents: { select: { id: true } } } } },
  });
  if (!subscription) throw notFound('Request not found.');
  if (!allowed.includes(subscription.status)) throw conflict('This request has already been handled.');
  return subscription;
}

/** Records a decision only if the status is still the one it was read with. */
async function decide(subscription, req, status, note) {
  const { count } = await prisma.subscription.updateMany({
    where: { id: subscription.id, status: subscription.status },
    data: { status, decidedById: req.user.id, decidedAt: new Date(), adminNote: note },
  });
  if (!count) throw conflict('This request was changed in the meantime. Reload the page.');
}

const note = z.string().trim().max(300).optional().default('');

router.post(
  '/:id/approve',
  paramId(),
  validate(
    z.object({
      routeId: nullableId.optional(),
      pickupStopId: nullableId.optional(),
      dropoffStopId: nullableId.optional(),
      note,
    }),
  ),
  async (req, res) => {
    const subscription = await loadForDecision(req.params.id, ['pending']);
    let student = subscription.student;
    if (!student.isActive) throw badRequest('This student is inactive. Reactivate them first.');

    // The administrator can set or change the child's route (and, on a fixed route, the stop) while confirming.
    const { routeId, pickupStopId, dropoffStopId } = req.body;
    const targetId = routeId !== undefined ? routeId : student.routeId;
    const target = targetId ? await prisma.route.findUnique({ where: { id: targetId }, select: { id: true, flexible: true } }) : null;
    if (targetId && !target) throw badRequest('The selected route does not exist.');
    const previousRouteId = student.routeId;
    const routeChanging = (targetId ?? null) !== (student.routeId ?? null);

    if (target?.flexible && subscription.pickupLat == null && !(student.pickupStopId && !routeChanging)) {
      throw badRequest('This request has no pick-up point. Ask the parent to send it again with their location.');
    }
    if (routeChanging || (!target?.flexible && (pickupStopId !== undefined || dropoffStopId !== undefined))) {
      if (
        routeChanging &&
        student.routeId &&
        (await prisma.trip.findFirst({ where: { routeId: student.routeId, status: 'in_progress' }, select: { id: true } }))
      ) {
        throw conflict("This student's current route has a trip in progress. Change the route after the trip ends.");
      }
      // On a flexible route the stop comes from the parent's point when the route is rebuilt.
      const assignment = await resolveRouteAssignment(
        target?.flexible ? { routeId: targetId, pickupStopId: null, dropoffStopId: null } : { routeId: targetId, pickupStopId, dropoffStopId },
        student,
      );
      if (!assignment.routeId || (!target?.flexible && !assignment.pickupStopId)) throw badRequest('Choose the route and the stop of this child.');
      const before = student.busId;
      student = await prisma.student.update({ where: { id: student.id }, data: assignment, include: { parents: { select: { id: true } } } });
      await refreshParentBusRooms(student.parents.map((p) => p.id), [before]);
    }
    if (!student.routeId) throw badRequest('Choose the route of this child before confirming.');
    if (!target?.flexible && !student.pickupStopId) throw badRequest('Choose the route and the stop of this child before confirming.');

    await decide(subscription, req, 'approved', req.body.note);
    await auditReq(req, 'subscription.approve', {
      entityType: 'subscription',
      entityId: subscription.id,
      summary: `Confirmed the bus subscription of ${student.fullName} for ${monthLabel(subscription.month)}`,
    });
    // A flexible route follows its confirmed children right away (for the current month).
    if (subscription.month === monthKey()) {
      if (target?.flexible) await rebuildFlexibleRoute(target.id);
      if (routeChanging && previousRouteId) await rebuildFlexibleRoute(previousRouteId);
      student = await prisma.student.findUnique({ where: { id: student.id }, include: { parents: { select: { id: true } } } });
    }
    await notifyDecision(subscription, student, { status: 'approved', note: req.body.note });
    res.json({ ok: true });
  },
);

router.post('/:id/reject', paramId(), validate(z.object({ note })), async (req, res) => {
  const subscription = await loadForDecision(req.params.id, ['pending']);
  await decide(subscription, req, 'rejected', req.body.note);
  await auditReq(req, 'subscription.reject', {
    entityType: 'subscription',
    entityId: subscription.id,
    summary: `Rejected the bus subscription of ${subscription.student.fullName} for ${monthLabel(subscription.month)}`,
  });
  await notifyDecision(subscription, subscription.student, { status: 'rejected', note: req.body.note });
  res.json({ ok: true });
});

/** Ends a confirmed subscription (for example when the month is not paid). */
router.post('/:id/cancel', paramId(), validate(z.object({ note })), async (req, res) => {
  const subscription = await loadForDecision(req.params.id, ['approved']);
  await decide(subscription, req, 'cancelled', req.body.note);
  await auditReq(req, 'subscription.cancel', {
    entityType: 'subscription',
    entityId: subscription.id,
    summary: `Cancelled the bus subscription of ${subscription.student.fullName} for ${monthLabel(subscription.month)}`,
  });
  if (subscription.month === monthKey() && subscription.student.routeId) await rebuildFlexibleRoute(subscription.student.routeId);
  await notifyDecision(subscription, subscription.student, { status: 'cancelled', note: req.body.note });
  res.json({ ok: true });
});

export default router;
