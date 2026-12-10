/** User as returned by the API (never includes secrets). */
export function publicUser(u) {
  if (!u) return null;
  const {
    password,
    fcmTokens,
    tokenVersion,
    resetPasswordToken,
    resetPasswordExpires,
    pushNotifications,
    emailNotifications,
    ...rest
  } = u;
  return { ...rest, notificationPrefs: { push: pushNotifications ?? true, email: emailNotifications ?? false } };
}

/** Prisma `select` for the small user summary embedded in other resources. */
export const userSummarySelect = { id: true, fullName: true, email: true, phone: true, profileImage: true, role: true };

/** Driver details shown to parents (no address, no account data). */
export function publicDriver(u) {
  if (!u) return null;
  return { id: u.id, fullName: u.fullName, phone: u.phone, profileImage: u.profileImage };
}

/** Bus details shown to parents; the live location only while a trip is running. */
export function publicBus(bus, { includeLocation = false } = {}) {
  if (!bus) return null;
  return {
    id: bus.id,
    registrationNumber: bus.registrationNumber,
    name: bus.name,
    model: bus.model,
    color: bus.color,
    capacity: bus.capacity,
    status: bus.status,
    currentLocation: includeLocation ? bus.currentLocation ?? null : null,
    lastGpsUpdate: includeLocation ? bus.lastGpsUpdate ?? null : null,
  };
}

export function publicRoute(route) {
  if (!route) return null;
  return {
    id: route.id,
    name: route.name,
    code: route.code,
    color: route.color,
    startingPoint: route.startingPoint,
    destination: route.destination,
    stops: sortStops(route.stops).map((s) => ({
      id: s.id,
      name: s.name,
      address: s.address,
      lat: s.lat,
      lng: s.lng,
      order: s.order,
      pickupTime: s.pickupTime,
      dropoffTime: s.dropoffTime,
    })),
    morningDeparture: route.morningDeparture,
    schoolArrivalTime: route.schoolArrivalTime,
    afternoonDeparture: route.afternoonDeparture,
    flexible: route.flexible ?? false,
    distance: route.distance,
    estimatedDuration: route.estimatedDuration,
  };
}

export const sortStops = (stops) => [...(stops ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

/** Prisma include that loads a route's stops in order. */
export const stopsInclude = { stops: { orderBy: { order: 'asc' } } };

export function pagination(query, { defaultLimit = 50, maxLimit = 200 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

/** Case-insensitive "contains" filter for Prisma. */
export const ilike = (value) => ({ contains: String(value), mode: 'insensitive' });
