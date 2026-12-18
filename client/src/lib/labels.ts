import type { BadgeVariant } from '@/components/ui/badge';
import type { Availability, BusStatus, NotificationCategory, SubscriptionStatus, TripStatus } from './types';

export const BUS_STATUS: Record<BusStatus, { label: string; variant: BadgeVariant; dot: string }> = {
  available: { label: 'Available', variant: 'success', dot: 'bg-green-500' },
  on_route: { label: 'On route', variant: 'info', dot: 'bg-sky' },
  stopped: { label: 'Stopped', variant: 'warning', dot: 'bg-amber-500' },
  completed: { label: 'Trip completed', variant: 'purple', dot: 'bg-violet-500' },
  offline: { label: 'Offline', variant: 'muted', dot: 'bg-slate-400' },
  maintenance: { label: 'Maintenance', variant: 'danger', dot: 'bg-red-500' },
};

export const TRIP_STATUS: Record<TripStatus, { label: string; variant: BadgeVariant }> = {
  scheduled: { label: 'Scheduled', variant: 'secondary' },
  in_progress: { label: 'In progress', variant: 'info' },
  completed: { label: 'Completed', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'muted' },
};

export const AVAILABILITY: Record<Availability, { label: string; variant: BadgeVariant }> = {
  available: { label: 'Available', variant: 'success' },
  on_duty: { label: 'On duty', variant: 'info' },
  off_duty: { label: 'Off duty', variant: 'muted' },
  on_leave: { label: 'On leave', variant: 'warning' },
};

export const DIRECTION_LABEL = { morning: 'Morning', afternoon: 'Afternoon' } as const;

export const NOTIFICATION_CATEGORY: Record<NotificationCategory, { label: string }> = {
  trip: { label: 'Trips' },
  pickup: { label: 'Pick-up & drop-off' },
  alert: { label: 'Alerts' },
  announcement: { label: 'Announcements' },
  system: { label: 'System' },
};

/** Emoji + tint for every notification type. */
export const NOTIFICATION_TYPE: Record<string, { icon: string; tint: string; label: string }> = {
  trip_started: { icon: '🚌', tint: 'bg-green-100 dark:bg-green-500/15', label: 'Trip started' },
  approaching: { icon: '⏱️', tint: 'bg-amber-100 dark:bg-amber-500/15', label: 'Bus approaching' },
  arrived: { icon: '📍', tint: 'bg-amber-100 dark:bg-amber-500/15', label: 'Bus at the stop' },
  picked_up: { icon: '✅', tint: 'bg-blue-100 dark:bg-blue-500/15', label: 'Picked up' },
  arriving_school: { icon: '🏫', tint: 'bg-violet-100 dark:bg-violet-500/15', label: 'Arriving at school' },
  dropped_off: { icon: '🏁', tint: 'bg-violet-100 dark:bg-violet-500/15', label: 'Dropped off' },
  absent: { icon: 'ℹ️', tint: 'bg-slate-100 dark:bg-slate-500/15', label: 'Absent' },
  delay: { icon: '⚠️', tint: 'bg-orange-100 dark:bg-orange-500/15', label: 'Delay' },
  trip_completed: { icon: '🏁', tint: 'bg-green-100 dark:bg-green-500/15', label: 'Trip completed' },
  route_change: { icon: '🔔', tint: 'bg-orange-100 dark:bg-orange-500/15', label: 'Route change' },
  new_route: { icon: '🗺️', tint: 'bg-sky/15', label: 'New route' },
  bus_unavailable: { icon: '🔴', tint: 'bg-red-100 dark:bg-red-500/15', label: 'Bus unavailable' },
  schedule_change: { icon: '🗓️', tint: 'bg-orange-100 dark:bg-orange-500/15', label: 'Schedule change' },
  gps_lost: { icon: '📡', tint: 'bg-red-100 dark:bg-red-500/15', label: 'GPS signal lost' },
  announcement: { icon: '📢', tint: 'bg-sun/30', label: 'Announcement' },
  admin_message: { icon: '💬', tint: 'bg-sky/15', label: 'Message' },
  subscription_request: { icon: '📝', tint: 'bg-sun/30', label: 'Subscription request' },
  subscription_approved: { icon: '✅', tint: 'bg-green-100 dark:bg-green-500/15', label: 'Subscription confirmed' },
  subscription_rejected: { icon: '❌', tint: 'bg-red-100 dark:bg-red-500/15', label: 'Subscription not accepted' },
  subscription_cancelled: { icon: 'ℹ️', tint: 'bg-slate-100 dark:bg-slate-500/15', label: 'Subscription cancelled' },
  subscription_driver_added: { icon: '🧒', tint: 'bg-green-100 dark:bg-green-500/15', label: 'New student' },
  subscription_driver_removed: { icon: 'ℹ️', tint: 'bg-slate-100 dark:bg-slate-500/15', label: 'Student removed' },
  ride_reminder: { icon: '⏰', tint: 'bg-sun/30', label: 'Bus reminder' },
  ride_absence: { icon: '🚫', tint: 'bg-red-100 dark:bg-red-500/15', label: 'Not riding today' },
  ride_back: { icon: '✅', tint: 'bg-green-100 dark:bg-green-500/15', label: 'Riding again' },
  ride_late: { icon: '⏱️', tint: 'bg-amber-100 dark:bg-amber-500/15', label: 'Running late' },
  home_moved: { icon: '📍', tint: 'bg-sky/15', label: 'New pick-up point' },
};

export const SUBSCRIPTION_STATUS: Record<SubscriptionStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: 'Waiting for the school', variant: 'warning' },
  approved: { label: 'Confirmed', variant: 'success' },
  rejected: { label: 'Not accepted', variant: 'danger' },
  cancelled: { label: 'Cancelled', variant: 'muted' },
};

export const notificationMeta = (type: string) => NOTIFICATION_TYPE[type] ?? { icon: '🔔', tint: 'bg-muted', label: 'Notification' };

export const STUDENT_STATUS = {
  waiting: { label: 'Waiting', variant: 'muted' as BadgeVariant, icon: '⚪' },
  picked_up: { label: 'Picked up', variant: 'info' as BadgeVariant, icon: '🔵' },
  absent: { label: 'Absent', variant: 'danger' as BadgeVariant, icon: '🔴' },
  dropped_off: { label: 'Dropped off', variant: 'purple' as BadgeVariant, icon: '🟣' },
};

export const ROLE_LABEL = { admin: 'Administrator', driver: 'Driver', parent: 'Parent' } as const;
