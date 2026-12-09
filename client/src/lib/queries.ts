import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { Availability, Bus, Paged, Route, Student, User } from './types';

/** Shared admin lookups (used by forms and filters). */
export type ParentRow = User & {
  children: { id: string; fullName: string; photo: string; grade: string; busId: string | null; routeId: string | null; bus: { id: string; registrationNumber: string; name: string } | null; route: { id: string; name: string; color: string } | null }[];
};
export type DriverRow = User & {
  bus: { id: string; registrationNumber: string; name: string; status: Bus['status']; route: { id: string; name: string; color: string } | null } | null;
  completedTrips: number;
  availability: Availability;
};

export const useParents = (search = '') =>
  useQuery({
    queryKey: ['users', 'parent', search],
    queryFn: () => api.get<Paged<ParentRow>>(`/users?role=parent&limit=500${search ? `&search=${encodeURIComponent(search)}` : ''}`),
    placeholderData: (prev) => prev,
  });

export const useDrivers = (search = '') =>
  useQuery({
    queryKey: ['users', 'driver', search],
    queryFn: () => api.get<Paged<DriverRow>>(`/users?role=driver&limit=500${search ? `&search=${encodeURIComponent(search)}` : ''}`),
    placeholderData: (prev) => prev,
  });

export const useStudents = (params = '') =>
  useQuery({
    queryKey: ['students', params],
    queryFn: () => api.get<{ items: Student[]; total: number }>(`/students${params}`),
    placeholderData: (prev) => prev,
  });

export const useBuses = () => useQuery({ queryKey: ['buses'], queryFn: () => api.get<{ items: Bus[] }>('/buses') });

export const useRoutes = () => useQuery({ queryKey: ['routes'], queryFn: () => api.get<{ items: Route[] }>('/routes') });
