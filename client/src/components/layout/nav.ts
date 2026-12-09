import {
  Bell,
  Bus,
  ClipboardList,
  History,
  LayoutDashboard,
  Map,
  MapPinned,
  Megaphone,
  Route as RouteIcon,
  ShieldCheck,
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
}

export const NAV: Record<Role, NavItem[]> = {
  admin: [
    { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/admin/live', label: 'Live map', icon: MapPinned },
    { to: '/admin/trips', label: 'Trips', icon: ClipboardList },
    { to: '/admin/routes', label: 'Routes', icon: RouteIcon },
    { to: '/admin/buses', label: 'Buses', icon: Bus },
    { to: '/admin/students', label: 'Students', icon: UserRound },
    { to: '/admin/parents', label: 'Parents', icon: Users },
    { to: '/admin/drivers', label: 'Drivers', icon: UserCircle },
    { to: '/admin/notifications', label: 'Send notifications', icon: Megaphone },
    { to: '/admin/audit', label: 'Audit log', icon: ShieldCheck },
  ],
  driver: [
    { to: '/driver', label: 'My trip', icon: Map, end: true, mobile: true },
    { to: '/driver/history', label: 'History', icon: History, mobile: true },
    { to: '/notifications', label: 'Notifications', icon: Bell, mobile: true },
    { to: '/profile', label: 'Profile', icon: UserCircle, mobile: true },
  ],
  parent: [
    { to: '/parent', label: 'Live tracking', icon: MapPinned, end: true, mobile: true },
    { to: '/parent/history', label: 'Trip history', icon: History, mobile: true },
    { to: '/notifications', label: 'Notifications', icon: Bell, mobile: true },
    { to: '/profile', label: 'Profile', icon: UserCircle, mobile: true },
  ],
};

export const homeFor = (role: Role) => (role === 'admin' ? '/admin' : role === 'driver' ? '/driver' : '/parent');
