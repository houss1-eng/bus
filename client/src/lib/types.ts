export type Role = 'admin' | 'driver' | 'parent';
export type Availability = 'available' | 'on_duty' | 'off_duty' | 'on_leave';
export type BusStatus = 'available' | 'on_route' | 'stopped' | 'completed' | 'offline' | 'maintenance';
export type TripStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
export type Direction = 'morning' | 'afternoon';
export type TripMode = 'live' | 'demo';
export type PickupStatus = 'waiting' | 'picked_up' | 'absent';
export type DropoffStatus = 'pending' | 'dropped_off';
export type StudentAction = 'waiting' | 'picked_up' | 'absent' | 'dropped_off';
export type NotificationCategory = 'trip' | 'pickup' | 'alert' | 'announcement' | 'system';

export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: Role;
  profileImage: string;
  address: string;
  licenseNumber: string;
  availability: Availability;
  isActive: boolean;
  notificationPrefs: { push: boolean; email: boolean };
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserSummary {
  id: string;
  fullName: string;
  email?: string;
  phone?: string;
  profileImage?: string;
  role?: Role;
}

export interface NamedPoint {
  name: string;
  address?: string;
  lat: number;
  lng: number;
}

export interface Stop {
  id: string;
  routeId?: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  order: number;
  pickupTime: string;
  dropoffTime: string;
  studentCount?: number;
}

export interface RouteRef {
  id: string;
  name: string;
  code?: string;
  color: string;
}

export interface Route extends RouteRef {
  code: string;
  /** Routes have no depot any more (null on routes saved since) */
  startingPoint?: NamedPoint | null;
  destination: NamedPoint;
  stops: Stop[];
  assignedBusId: string | null;
  assignedBus?: { id: string; registrationNumber: string; name: string; status: BusStatus; driver?: { id: string; fullName: string } | null } | null;
  estimatedDuration: number;
  distance: number;
  geometry?: [number, number][] | null;
  morningDeparture: string;
  schoolArrivalTime: string;
  afternoonDeparture: string;
  isActive: boolean;
  /** Stops are rebuilt from the confirmed children's home points */
  flexible?: boolean;
  studentCount?: number;
}

export interface GeoLocation {
  lat: number;
  lng: number;
  heading?: number | null;
  speed?: number | null;
  accuracy?: number | null;
  timestamp?: string;
}

export interface BusRef {
  id: string;
  registrationNumber: string;
  name: string;
  color?: string;
  status?: BusStatus;
}

export interface Bus extends BusRef {
  model: string;
  capacity: number;
  color: string;
  status: BusStatus;
  driverId: string | null;
  driver?: (UserSummary & { availability?: Availability }) | null;
  currentLocation: GeoLocation | null;
  lastGpsUpdate: string | null;
  route?: RouteRef | null;
  activeTrip?: { id: string; direction: Direction; mode: TripMode; startTime: string } | null;
  studentCount?: number;
}

export interface Student {
  id: string;
  fullName: string;
  photo: string;
  grade: string;
  busId: string | null;
  routeId: string | null;
  pickupStopId: string | null;
  dropoffStopId: string | null;
  pickupTime: string;
  dropoffTime: string;
  isActive: boolean;
  parents?: UserSummary[];
  bus?: BusRef | null;
  route?: (RouteRef & { stops: Stop[] }) | null;
}

export interface TripCounts {
  total: number;
  pickedUp: number;
  absent: number;
  droppedOff: number;
}

export interface Trip {
  id: string;
  busId: string | null;
  driverId: string | null;
  routeId: string | null;
  direction: Direction;
  kind: 'scheduled' | 'extra';
  scheduledDate: string;
  scheduledStart: string;
  startTime: string | null;
  endTime: string | null;
  status: TripStatus;
  mode: TripMode;
  lastLocation?: GeoLocation | null;
  distanceAlong?: number;
  visitedWaypoints?: string[];
  delayMinutes: number;
  delayReason: string;
  delayReportedAt?: string | null;
  distanceTravelled: number;
  studentCount: number;
  endReason?: string;
  createdAt?: string;
  bus?: BusRef | null;
  route?: RouteRef | null;
  driver?: UserSummary | null;
  counts?: TripCounts;
  snapshot?: LiveUpdate | null;
}

export interface StudentTripStatus {
  id: string;
  studentId: string;
  tripId: string;
  stopId: string | null;
  pickupStatus: PickupStatus;
  dropoffStatus: DropoffStatus;
  pickupTime: string | null;
  dropoffTime: string | null;
  student?: { id: string; fullName: string; photo: string; grade: string };
  stop?: { id: string; name: string } | null;
}

export type WaypointType = 'start' | 'stop' | 'school' | 'end';

export interface Waypoint {
  key: string;
  type: WaypointType;
  stopId?: string;
  name: string;
  lat: number;
  lng: number;
  time?: string;
  distanceAlong: number;
}

export interface Plan {
  direction: Direction;
  totalDistance: number;
  path: [number, number][];
  waypoints: Waypoint[];
}

export interface ProgressWaypoint {
  key: string;
  type: WaypointType;
  stopId?: string;
  name: string;
  reached: boolean;
  distance: number;
  etaSec: number;
  scheduledAt: string | null;
  delayMin: number | null;
}

export interface Progress {
  distanceAlong: number;
  totalDistance: number;
  percent: number;
  nextWaypointKey: string | null;
  nextWaypointName: string | null;
  distanceToNext: number | null;
  etaToNextSec: number | null;
  delayMinutes: number;
  reportedDelayMinutes: number;
  planningSpeedKmh: number;
  waypoints: ProgressWaypoint[];
}

export interface LiveUpdate {
  busId: string;
  tripId: string;
  routeId: string;
  direction: Direction;
  mode: TripMode;
  busStatus: BusStatus;
  offRoute: boolean;
  location: GeoLocation & { timestamp: string };
  progress: Progress;
}

export interface StudentStatusEvent {
  tripId: string;
  studentId: string;
  pickupStatus: PickupStatus;
  dropoffStatus: DropoffStatus;
  pickupTime: string | null;
  dropoffTime: string | null;
}

export interface AppNotification {
  id: string;
  recipientId: string;
  studentId: string | null;
  tripId: string | null;
  busId: string | null;
  title: string;
  message: string;
  type: string;
  category: NotificationCategory;
  isRead: boolean;
  readAt: string | null;
  batchId: string | null;
  audience: string;
  data?: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  ip: string;
  createdAt: string;
}

export interface AppConfig {
  appName: string;
  schoolName: string;
  timezone: string;
  demoMode: boolean;
  gps: { staleAfterSec: number; approachMinutes: number };
  map: { tileUrl: string; attribution: string };
  realtime: { transports: ('websocket' | 'polling')[] };
  push: { enabled: boolean; webConfig: Record<string, string> | null; vapidKey: string | null };
  email: boolean;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page?: number;
  limit?: number;
}

// ── Parent API ─────────────────────────────────────────────────────────
export interface PublicRoute {
  id: string;
  name: string;
  code: string;
  color: string;
  /** Routes have no depot any more (null on routes saved since) */
  startingPoint?: NamedPoint | null;
  destination: NamedPoint;
  stops: Stop[];
  morningDeparture: string;
  schoolArrivalTime: string;
  afternoonDeparture: string;
  distance: number;
  estimatedDuration: number;
}

export interface ParentChild {
  student: Pick<Student, 'id' | 'fullName' | 'photo' | 'grade' | 'pickupStopId' | 'dropoffStopId' | 'pickupTime' | 'dropoffTime'>;
  route: PublicRoute | null;
  bus: (BusRef & { model: string; capacity: number; color: string; status: BusStatus; currentLocation: GeoLocation | null; lastGpsUpdate: string | null }) | null;
  driver: { id: string; fullName: string; phone: string; profileImage: string } | null;
  plan: Plan | null;
  activeTrip: {
    id: string;
    direction: Direction;
    mode: TripMode;
    status: TripStatus;
    startTime: string | null;
    delayMinutes: number;
    delayReason: string;
    lastLocation: (GeoLocation & { timestamp: string }) | null;
    snapshot: LiveUpdate | null;
  } | null;
  tripStatus: StudentTripStatus | null;
  today: {
    id: string;
    direction: Direction;
    status: TripStatus;
    mode: TripMode;
    kind: 'scheduled' | 'extra';
    startTime: string | null;
    endTime: string | null;
    studentStatus: StudentTripStatus | null;
  }[];
  /** Today's trips: whether the child rides, and whether the parent can still change it */
  rideToday: Record<Direction, RideDay> | null;
}

export interface RideDay {
  absent: boolean;
  /** Morning trip: minutes the parent asked the driver to wait (0 = not late) */
  lateMinutes: number;
  tripStatus: TripStatus | null;
  canChange: boolean;
}

export interface ParentOverview {
  children: ParentChild[];
  serverTime: string;
}

export interface ChildHistoryItem {
  id: string;
  date: string;
  direction: Direction;
  tripStatus: TripStatus;
  mode: TripMode;
  startTime: string | null;
  endTime: string | null;
  bus: { id: string; registrationNumber: string; name: string } | null;
  route: { id: string; name: string; color: string } | null;
  pickupStatus: PickupStatus;
  dropoffStatus: DropoffStatus;
  pickupTime: string | null;
  dropoffTime: string | null;
}

// ── Driver API ─────────────────────────────────────────────────────────
export interface DriverStudent {
  id: string;
  fullName: string;
  photo: string;
  grade: string;
  pickupStopId: string | null;
  dropoffStopId: string | null;
  pickupTime: string;
  dropoffTime: string;
}

export interface DriverOverview {
  bus: (Omit<Bus, 'driver' | 'route' | 'activeTrip' | 'studentCount'>) | null;
  route: (Route & { stops: Stop[] }) | null;
  students: DriverStudent[];
  /** Children whose parents said they are not riding today */
  absentToday?: Record<Direction, string[]>;
  /** "Running late" messages from parents for this morning's trip, by student id */
  lateToday?: Record<string, { minutes: number; at: string }>;
  todayTrips: Trip[];
  activeTrip: (Trip & { snapshot: LiveUpdate | null }) | null;
  statuses: StudentTripStatus[];
  plans: { morning: Plan; afternoon: Plan } | null;
}

// ── Monthly bus subscriptions ────────────────────────────────────────────
export type SubscriptionStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface Subscription {
  id: string;
  studentId: string;
  month: string; // YYYY-MM
  status: SubscriptionStatus;
  parentNote: string;
  adminNote: string;
  phone: string;
  pickupLat: number | null;
  pickupLng: number | null;
  pickupAddress: string;
  createdAt: string;
  decidedAt: string | null;
}

export interface SubscriptionChild {
  id: string;
  fullName: string;
  photo: string;
  grade: string;
  route: { id: string; name: string; color: string; flexible?: boolean } | null;
  pickupStop: { id: string; name: string; address?: string } | null;
}

export interface AdminSubscription extends Subscription {
  student: SubscriptionChild & { isActive: boolean; routeId: string | null; pickupStopId: string | null; dropoffStopId: string | null };
  requestedBy: { id: string; fullName: string; email: string; phone: string } | null;
  decidedBy: { id: string; fullName: string } | null;
}

export interface DriverSubscriptionList {
  months: string[];
  month: string;
  route: {
    id: string;
    name: string;
    color: string;
    flexible: boolean;
    stops: { id: string; name: string; address: string; order: number; pickupTime: string; dropoffTime: string }[];
  } | null;
  items: {
    id: string;
    confirmedAt: string | null;
    phone: string;
    address: string;
    student: { id: string; fullName: string; photo: string; grade: string; pickupStopId: string | null; dropoffStopId: string | null; pickupTime: string; dropoffTime: string };
  }[];
}
