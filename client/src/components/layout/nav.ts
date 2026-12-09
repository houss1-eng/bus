import {
  Bell,
  Bus,
  ClipboardList,
  ContactRound,
  History,
  LayoutDashboard,
  Map,
  MapPinned,
  Megaphone,
  Route as RouteIcon,
  ShieldCheck,
  Ticket,
  UserCircle,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/lib/types';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Shown in the mobile bottom bar */
  mobile?: boolean;
  /** Label in the mobile bottom bar (defaults to the first word of `label`) */
  short?: string;
}

export const NAV: Record<Role, NavItem[]> = {
  admin: [
    { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/admin/live', label: 'Live map', icon: MapPinned },
    { to: '/admin/trips', label: 'Trips', icon: ClipboardList },
    { to: '/admin/routes', label: 'Routes', icon: RouteIcon },
    { to: '/admin/buses', label: 'Buses', icon: Bus },
    { to: '/admin/students', label: 'Students', icon: UserRound },
    { to: '/admin/subscriptions', label: 'Subscriptions', icon: Ticket },
    { to: '/admin/parents', label: 'Parents', icon: Users },
    { to: '/admin/drivers', label: 'Drivers', icon: UserCircle },
    { to: '/admin/notifications', label: 'Send notifications', icon: Megaphone },
    { to: '/admin/audit', label: 'Audit log', icon: ShieldCheck },
  ],
  driver: [
    { to: '/driver', label: 'My trip', icon: Map, end: true, mobile: true },
    { to: '/driver/students', label: 'My students', icon: ContactRound, mobile: true, short: 'Students' },
    { to: '/driver/history', label: 'History', icon: History, mobile: true },
    { to: '/notifications', label: 'Notifications', icon: Bell, mobile: true },
    { to: '/profile', label: 'Profile', icon: UserCircle, mobile: true },
  ],
  parent: [
    { to: '/parent', label: 'Live tracking', icon: MapPinned, end: true, mobile: true },
    { to: '/parent/history', label: 'Trip history', icon: History, mobile: true },
    { to: '/parent/subscription', label: 'Bus subscription', icon: Ticket, mobile: true, short: 'Subscription' },
    { to: '/notifications', label: 'Notifications', icon: Bell, mobile: true },
    { to: '/profile', label: 'Profile', icon: UserCircle, mobile: true },
  ],
};

export const homeFor = (role: Role) => (role === 'admin' ? '/admin' : role === 'driver' ? '/driver' : '/parent');
