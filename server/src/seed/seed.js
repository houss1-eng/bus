/**
 * Demo data: one school, two routes, four buses, three drivers, nine parents and twelve students,
 * plus ten school days of completed trips so dashboards and histories are populated.
 * Every seeded trip is flagged `mode: "demo"` – it is sample data, not real GPS.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { buildPath, pointAtDistance } from '../utils/geo.js';
import { addDays, dateKey, monthKey, nextMonthKey, zonedDate } from '../utils/time.js';
import { offsetMeters } from '../utils/geo.js';
import { rebuildFlexibleRoute } from '../services/flexRoute.service.js';
import { buildPlan, routeMetrics } from '../services/routePlan.service.js';
import { stopsInclude } from '../utils/serializers.js';
import { logger } from '../utils/logger.js';

const uuid = () => crypto.randomUUID();

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Grid-like geometry (alternating east-west / north-south legs) so routes look like streets. */
function streetGeometry(points) {
  const out = [[points[0].lat, points[0].lng]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const corner = i % 2 ? { lat: a.lat, lng: b.lng } : { lat: b.lat, lng: a.lng };
    out.push([corner.lat, corner.lng], [b.lat, b.lng]);
  }
  return out;
}

const SCHOOL = { name: env.schoolName, address: 'Avenue de la République, Gabès', lat: 33.879, lng: 10.096 };

const ROUTES = [
  {
    name: 'Route A — Menzel & Chenini',
    code: 'A',
    color: '#3B82F6',
    startingPoint: { name: 'North Depot', address: 'Route de Ghannouch', lat: 33.8968, lng: 10.0842 },
    morningDeparture: '07:00',
    schoolArrivalTime: '07:30',
    afternoonDeparture: '16:15',
    stops: [
      { name: 'Menzel – Grand Mosque', address: 'Place de la Mosquée, Menzel', lat: 33.8925, lng: 10.088, pickupTime: '07:06', dropoffTime: '16:42' },
      { name: 'Avenue Farhat Hached', address: 'Av. Farhat Hached', lat: 33.8885, lng: 10.0925, pickupTime: '07:11', dropoffTime: '16:37' },
      { name: 'Chenini Road', address: 'Route de Chenini', lat: 33.8838, lng: 10.0835, pickupTime: '07:18', dropoffTime: '16:30' },
      { name: 'Cité El Amal', address: 'Cité El Amal', lat: 33.879, lng: 10.087, pickupTime: '07:23', dropoffTime: '16:24' },
    ],
  },
  {
    name: 'Route B — Jara & Sidi Boulbaba',
    code: 'B',
    color: '#10B981',
    startingPoint: { name: 'South Depot', address: 'Zone Industrielle Sud', lat: 33.8655, lng: 10.1005 },
    morningDeparture: '07:00',
    schoolArrivalTime: '07:28',
    afternoonDeparture: '16:15',
    stops: [
      { name: 'Sidi Boulbaba', address: 'Av. Sidi Boulbaba', lat: 33.8668, lng: 10.0905, pickupTime: '07:07', dropoffTime: '16:41' },
      { name: 'Teboulbou Road', address: 'Route de Teboulbou', lat: 33.8712, lng: 10.0985, pickupTime: '07:13', dropoffTime: '16:34' },
      { name: 'Jara Market', address: 'Marché de Jara', lat: 33.885, lng: 10.101, pickupTime: '07:21', dropoffTime: '16:25' },
    ],
  },
];

export async function seedDatabase({ reset = false } = {}) {
  if (reset) {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "GpsPoint", "StudentTripStatus", "Notification", "AuditLog", "Trip", "Student", "Stop", "Route", "Bus", "User" RESTART IDENTITY CASCADE',
    );
  }
  const rand = mulberry32(20260901);
  const [adminHash, driverHash, parentHash] = await Promise.all(['Admin123!', 'Driver123!', 'Parent123!'].map((p) => bcrypt.hash(p, 11)));

  // ── Users ────────────────────────────────────────────────────────────
  const admin = await prisma.user.create({
    data: { fullName: 'Amira Belhadj', email: 'admin@schoolbus.com', password: adminHash, role: 'admin', phone: '+216 75 270 100' },
  });
  const driverData = [
    ['Karim Haddad', 'driver@schoolbus.com', '+216 98 123 456', 'D-48213-GB', 'available'],
    ['Mohamed Trabelsi', 'driver2@schoolbus.com', '+216 97 554 210', 'D-51907-GB', 'available'],
    ['Sami Gharbi', 'driver3@schoolbus.com', '+216 99 870 332', 'D-60244-GB', 'off_duty'],
  ];
  const [karim, mohamed, sami] = await Promise.all(
    driverData.map(([fullName, email, phone, licenseNumber, availability]) =>
      prisma.user.create({ data: { fullName, email, phone, licenseNumber, availability, role: 'driver', password: driverHash } }),
    ),
  );
  const parentData = [
    ['Sarra Ben Youssef', 'parent@schoolbus.com', '+216 22 456 789', 'Rue Ibn Khaldoun, Gabès'],
    ['Mehdi Ben Youssef', 'parent9@schoolbus.com', '+216 22 456 790', 'Rue Ibn Khaldoun, Gabès'],
    ['Ahmed Mansour', 'parent2@schoolbus.com', '+216 23 118 640', 'Menzel, Gabès'],
    ['Leila Khaldi', 'parent3@schoolbus.com', '+216 24 905 311', 'Route de Chenini, Gabès'],
    ['Hichem Jaziri', 'parent4@schoolbus.com', '+216 25 330 774', 'Cité El Amal, Gabès'],
    ['Mouna Saidi', 'parent5@schoolbus.com', '+216 26 772 019', 'Menzel, Gabès'],
    ['Walid Chaabane', 'parent6@schoolbus.com', '+216 27 641 552', 'Sidi Boulbaba, Gabès'],
    ['Ines Ferchichi', 'parent7@schoolbus.com', '+216 28 219 806', 'Teboulbou, Gabès'],
    ['Nabil Hamdi', 'parent8@schoolbus.com', '+216 29 503 147', 'Jara, Gabès'],
  ];
  const parents = await Promise.all(
    parentData.map(([fullName, email, phone, address]) =>
      prisma.user.create({ data: { fullName, email, phone, address, role: 'parent', password: parentHash } }),
    ),
  );
  const P = Object.fromEntries(parents.map((p) => [p.email, p]));

  // ── Buses ────────────────────────────────────────────────────────────
  const busData = [
    { registrationNumber: '214 TU 4521', name: 'Bus 01', model: 'Isuzu Novo Lux', capacity: 32, color: '#FFC83D', driverId: karim.id },
    { registrationNumber: '198 TU 7730', name: 'Bus 02', model: 'Iveco Daily Minibus', capacity: 24, color: '#F97316', driverId: mohamed.id },
    { registrationNumber: '221 TU 1088', name: 'Bus 03', model: 'Mercedes Sprinter', capacity: 19, color: '#8B5CF6', driverId: sami.id },
    { registrationNumber: '176 TU 3345', name: 'Bus 04', model: 'Isuzu Novo', capacity: 30, color: '#64748B', driverId: null, status: 'maintenance' },
  ];
  const [bus1, bus2] = await Promise.all(busData.map((data) => prisma.bus.create({ data })));

  // ── Routes & stops ───────────────────────────────────────────────────
  const routes = [];
  for (const [i, def] of ROUTES.entries()) {
    const stops = def.stops.map((s, order) => ({ ...s, id: uuid(), order }));
    const geometry = streetGeometry([def.startingPoint, ...stops, SCHOOL]);
    const { stops: _ignored, ...routeData } = def;
    const metrics = routeMetrics({ ...def, destination: SCHOOL, stops, geometry });
    const created = await prisma.route.create({
      data: {
        ...routeData,
        destination: SCHOOL,
        geometry,
        ...metrics,
        assignedBusId: i === 0 ? bus1.id : bus2.id,
        stops: { create: stops },
      },
      include: stopsInclude,
    });
    routes.push(created);
  }
  const [routeA, routeB] = routes;
  const stopA = routeA.stops;
  const stopB = routeB.stops;

  // ── Students ─────────────────────────────────────────────────────────
  const studentDefs = [
    ['Yassine Ben Youssef', 'Grade 4', ['parent@schoolbus.com', 'parent9@schoolbus.com'], routeA, stopA[1]],
    ['Lina Ben Youssef', 'Grade 2', ['parent@schoolbus.com', 'parent9@schoolbus.com'], routeB, stopB[2]],
    ['Omar Mansour', 'Grade 5', ['parent2@schoolbus.com'], routeA, stopA[0]],
    ['Youssef Saidi', 'Grade 4', ['parent5@schoolbus.com'], routeA, stopA[0]],
    ['Nour Khaldi', 'Grade 3', ['parent3@schoolbus.com'], routeA, stopA[2]],
    ['Adam Khaldi', 'Grade 1', ['parent3@schoolbus.com'], routeA, stopA[2]],
    ['Rania Jaziri', 'Grade 6', ['parent4@schoolbus.com'], routeA, stopA[3]],
    ['Farah Jaziri', 'Kindergarten', ['parent4@schoolbus.com'], null, null],
    ['Malek Chaabane', 'Grade 5', ['parent6@schoolbus.com'], routeB, stopB[0]],
    ['Aya Ferchichi', 'Grade 3', ['parent7@schoolbus.com'], routeB, stopB[1]],
    ['Iyed Ferchichi', 'Grade 6', ['parent7@schoolbus.com'], routeB, stopB[1]],
    ['Selim Hamdi', 'Grade 2', ['parent8@schoolbus.com'], routeB, stopB[2]],
  ];
  const students = [];
  for (const [fullName, grade, parentEmails, route, stop] of studentDefs) {
    students.push(
      await prisma.student.create({
        data: {
          fullName,
          grade,
          routeId: route?.id ?? null,
          busId: route?.assignedBusId ?? null,
          pickupStopId: stop?.id ?? null,
          dropoffStopId: stop?.id ?? null,
          parents: { connect: parentEmails.map((e) => ({ id: P[e].id })) },
        },
      }),
    );
  }

  // ── Ten school days of completed demo trips ──────────────────────────
  const today = dateKey();
  const pastDays = [];
  for (let d = 1; pastDays.length < 10 && d < 20; d++) {
    const key = addDays(today, -d);
    const [y, m, dd] = key.split('-').map(Number);
    if (new Date(Date.UTC(y, m - 1, dd)).getUTCDay() !== 0) pastDays.push(key); // no school on Sunday
  }

  const trips = [];
  const gpsPoints = [];
  const statuses = [];
  for (const day of pastDays) {
    for (const route of routes) {
      const bus = route.assignedBusId === bus1.id ? bus1 : bus2;
      const routeStudents = students.filter((s) => s.routeId === route.id);
      for (const direction of ['morning', 'afternoon']) {
        const plan = buildPlan(route, direction);
        const departure = direction === 'morning' ? route.morningDeparture : route.afternoonDeparture;
        const delayMin = rand() < 0.15 ? 4 + Math.floor(rand() * 8) : Math.floor(rand() * 3);
        const start = new Date(zonedDate(day, departure).getTime() + delayMin * 60000);
        const end = new Date(start.getTime() + (route.estimatedDuration + Math.floor(rand() * 5)) * 60000);
        const path = buildPath(plan.path.points);
        const id = uuid();
        let last = null;
        for (let i = 0; i <= 40; i++) {
          const p = pointAtDistance(path, (path.length * i) / 40);
          last = {
            tripId: id,
            lat: p.lat,
            lng: p.lng,
            heading: Math.round(p.heading),
            speed: i === 0 || i === 40 ? 0 : 22 + Math.round(rand() * 16),
            accuracy: 6,
            timestamp: new Date(start.getTime() + ((end - start) * i) / 40),
          };
          gpsPoints.push(last);
        }
        trips.push({
          id,
          busId: bus.id,
          driverId: bus.driverId,
          routeId: route.id,
          direction,
          kind: 'scheduled',
          scheduledDate: day,
          scheduledStart: departure,
          startTime: start,
          endTime: end,
          scheduleBase: zonedDate(day, departure),
          status: 'completed',
          mode: 'demo',
          lastLocation: { lat: last.lat, lng: last.lng, heading: last.heading, speed: 0, accuracy: 6, timestamp: last.timestamp.toISOString() },
          distanceAlong: Math.round(path.length),
          visitedWaypoints: plan.waypoints.map((w) => w.key),
          distanceTravelled: Math.round(path.length),
          studentCount: routeStudents.length,
          endReason: 'completed',
        });
        for (const s of routeStudents) {
          const absent = rand() < 0.07;
          const wp = plan.waypoints.find((w) => w.stopId === s.pickupStopId);
          const atStop = new Date(start.getTime() + ((end - start) * (wp?.distanceAlong ?? 0)) / (path.length || 1));
          statuses.push({
            studentId: s.id,
            tripId: id,
            stopId: s.pickupStopId,
            pickupStatus: absent ? 'absent' : 'picked_up',
            dropoffStatus: absent ? 'pending' : 'dropped_off',
            pickupTime: absent ? null : direction === 'morning' ? atStop : new Date(start.getTime() - 3 * 60000),
            dropoffTime: absent ? null : direction === 'morning' ? end : atStop,
            notifiedApproaching: true,
            notifiedArrived: true,
            notifiedSchool: direction === 'morning',
            updatedById: bus.driverId,
          });
        }
      }
    }
  }
  await prisma.trip.createMany({ data: trips });
  await prisma.gpsPoint.createMany({ data: gpsPoints });
  await prisma.studentTripStatus.createMany({ data: statuses });

  // ── Notifications ────────────────────────────────────────────────────
  const at = (hhmm) => zonedDate(pastDays[0], hhmm);
  const sarra = P['parent@schoolbus.com'];
  const [yassine, lina] = students;
  const nowMs = Date.now();
  const notifications = [
    { recipientId: sarra.id, studentId: yassine.id, type: 'trip_started', category: 'trip', title: '[DEMO] Yassine · Afternoon trip started', message: "🚌 Your child's school bus has started its journey!", createdAt: at('16:16'), isRead: true },
    { recipientId: sarra.id, studentId: yassine.id, type: 'picked_up', category: 'pickup', title: '[DEMO] Yassine · On board', message: '✅ Your child has safely boarded the school bus at school.', createdAt: at('16:16'), isRead: true },
    { recipientId: sarra.id, studentId: yassine.id, type: 'approaching', category: 'trip', title: '[DEMO] Yassine · Bus approaching', message: "🚌 The bus will arrive at your child's drop-off stop in approximately 5 minutes.", createdAt: at('16:31'), isRead: true },
    { recipientId: sarra.id, studentId: lina.id, type: 'dropped_off', category: 'pickup', title: '[DEMO] Lina · Dropped off', message: '✅ Your child has been dropped off at their stop.', createdAt: at('16:26'), isRead: true },
    { recipientId: sarra.id, studentId: yassine.id, type: 'dropped_off', category: 'pickup', title: '[DEMO] Yassine · Dropped off', message: '✅ Your child has been dropped off at their stop.', createdAt: at('16:37'), isRead: true },
    { recipientId: sarra.id, studentId: yassine.id, type: 'trip_completed', category: 'trip', title: '[DEMO] Yassine · Trip completed', message: '✅ The school bus trip has been completed.', createdAt: at('16:49'), isRead: true },
  ];
  const welcomeBatch = uuid();
  const meetingBatch = uuid();
  for (const p of parents) {
    notifications.push(
      {
        recipientId: p.id,
        type: 'announcement',
        category: 'announcement',
        title: 'Welcome to SchoolBus Connect',
        message: '👋 You can now follow your child’s school bus live, get arrival alerts and see pickup confirmations in real time.',
        batchId: welcomeBatch,
        sentById: admin.id,
        audience: 'All parents',
        createdAt: new Date(nowMs - 3 * 86400000),
        isRead: p.email !== 'parent@schoolbus.com',
      },
      {
        recipientId: p.id,
        type: 'announcement',
        category: 'announcement',
        title: 'Parent–teacher meeting on Friday',
        message: '📅 The parent–teacher meeting takes place this Friday at 17:30. Afternoon buses will leave at the usual time.',
        batchId: meetingBatch,
        sentById: admin.id,
        audience: 'All parents',
        createdAt: new Date(nowMs - 2 * 3600000),
        isRead: false,
      },
    );
  }
  notifications.push(
    { recipientId: karim.id, type: 'new_route', category: 'alert', title: 'New bus assignment', message: `🚌 You have been assigned to bus ${bus1.registrationNumber} on ${routeA.name}.`, busId: bus1.id, createdAt: new Date(nowMs - 5 * 86400000), isRead: true },
    { recipientId: karim.id, type: 'admin_message', category: 'announcement', title: 'Safety reminder', message: '🦺 Please complete the vehicle safety checklist before every morning departure.', sentById: admin.id, batchId: uuid(), audience: 'Karim Haddad', createdAt: new Date(nowMs - 5 * 3600000), isRead: false },
    { recipientId: mohamed.id, type: 'new_route', category: 'alert', title: 'New bus assignment', message: `🚌 You have been assigned to bus ${bus2.registrationNumber} on ${routeB.name}.`, busId: bus2.id, createdAt: new Date(nowMs - 5 * 86400000), isRead: true },
  );
  await prisma.notification.createMany({ data: notifications });

  await prisma.auditLog.createMany({
    data: [
      { action: 'system.seed', summary: 'Loaded demo data (2 routes, 4 buses, 12 students)', createdAt: new Date(nowMs - 6 * 86400000) },
      { actorId: admin.id, actorName: admin.fullName, actorRole: 'admin', action: 'route.create', entityType: 'route', entityId: routeA.id, summary: `Created route ${routeA.name} with ${stopA.length} stops`, createdAt: new Date(nowMs - 6 * 86400000 + 60000) },
      { actorId: admin.id, actorName: admin.fullName, actorRole: 'admin', action: 'route.create', entityType: 'route', entityId: routeB.id, summary: `Created route ${routeB.name} with ${stopB.length} stops`, createdAt: new Date(nowMs - 6 * 86400000 + 120000) },
      { actorId: admin.id, actorName: admin.fullName, actorRole: 'admin', action: 'notification.send', entityType: 'notification', entityId: meetingBatch, summary: `Sent "Parent–teacher meeting on Friday" to All parents (${parents.length} recipients)`, createdAt: new Date(nowMs - 2 * 3600000) },
    ],
  });

  await seedDemoSubscriptions();
  await makeDemoRoutesFlexible();

  logger.info(`Demo data ready: ${parents.length} parents, ${students.length} students, 3 drivers, 4 buses, ${trips.length} past trips.`);
  logger.info('Demo accounts → admin@schoolbus.com / Admin123! · driver@schoolbus.com / Driver123! · parent@schoolbus.com / Parent123!');
}

/**
 * Sample monthly bus subscriptions: most children confirmed for this month, a few requests
 * waiting for the school. Yassine has none, so the demo parent can try asking for the bus.
 * Existing rows are kept, so it can also run on a database seeded before subscriptions existed.
 */
export async function seedDemoSubscriptions() {
  const month = monthKey();
  const next = nextMonthKey(month);
  const students = await prisma.student.findMany({ include: { parents: { select: { id: true }, orderBy: { email: 'asc' } } } });
  const admin = await prisma.user.findUnique({ where: { email: 'admin@schoolbus.com' }, select: { id: true } });
  const byName = new Map(students.map((s) => [s.fullName, s]));
  const pending = {
    'Nour Khaldi': 'We moved to Rue de la République, same stop is fine.',
    'Farah Jaziri': 'Farah starts taking the bus this month, with her sister Rania.',
  };
  const startOfMonth = new Date(Date.now() - 3 * 86400000);
  const data = [];
  for (const s of students) {
    if (s.fullName === 'Yassine Ben Youssef' || !s.parents.length) continue;
    const base = { studentId: s.id, month, requestedById: s.parents[0].id, createdAt: startOfMonth };
    if (pending[s.fullName]) data.push({ ...base, status: 'pending', parentNote: pending[s.fullName], createdAt: new Date(Date.now() - 5 * 3600000) });
    else if (s.routeId) data.push({ ...base, status: 'approved', decidedById: admin?.id ?? null, decidedAt: new Date(startOfMonth.getTime() + 3600000) });
  }
  const omar = byName.get('Omar Mansour');
  if (omar?.parents.length) data.push({ studentId: omar.id, month: next, status: 'pending', requestedById: omar.parents[0].id, createdAt: new Date(Date.now() - 2 * 3600000) });
  const { count } = await prisma.subscription.createMany({ data, skipDuplicates: true });
  return count;
}

/** A stable pseudo-random number in [0, 1) from a string. */
function hashUnit(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * Demo homes: every sample request gets the parent's phone and a home point near the child's
 * old stop (brothers and sisters share one), then both demo routes become flexible and are
 * rebuilt from those homes. Only fills what is missing, so it can upgrade an existing demo.
 */
export async function makeDemoRoutesFlexible() {
  const subscriptions = await prisma.subscription.findMany({
    where: { pickupLat: null },
    include: {
      requestedBy: { select: { id: true, phone: true } },
      student: { select: { pickupStop: { select: { lat: true, lng: true, name: true } } } },
    },
  });
  // A child without a stop yet lives with a brother or sister who has one (same parent).
  const siblings = await prisma.student.findMany({
    where: { pickupStopId: { not: null } },
    select: { pickupStop: { select: { lat: true, lng: true, name: true } }, parents: { select: { id: true } } },
  });
  for (const sub of subscriptions) {
    const stop = sub.student.pickupStop ?? siblings.find((x) => x.parents.some((p) => p.id === sub.requestedById))?.pickupStop;
    if (!stop) continue;
    const key = sub.requestedById ?? sub.studentId;
    const angle = hashUnit(key) * 2 * Math.PI;
    const distance = 80 + hashUnit(`${key}:d`) * 320;
    const home = offsetMeters(stop, Math.cos(angle) * distance, Math.sin(angle) * distance);
    await prisma.subscription.update({
      where: { id: sub.id },
      data: {
        pickupLat: Number(home.lat.toFixed(6)),
        pickupLng: Number(home.lng.toFixed(6)),
        pickupAddress: `Near ${stop.name}`,
        phone: sub.requestedBy?.phone ?? '',
      },
    });
  }
  const routes = await prisma.route.findMany({ where: { name: { in: ['Route A — Menzel & Chenini', 'Route B — Jara & Sidi Boulbaba'] } } });
  for (const route of routes) {
    if (!route.flexible) await prisma.route.update({ where: { id: route.id }, data: { flexible: true } });
    await rebuildFlexibleRoute(route.id);
  }
}
