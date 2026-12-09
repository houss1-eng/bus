import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Plus, UserCircle } from 'lucide-react';
import { toast } from 'sonner';
import { RowActions, TableCard, TableCell, TableRow } from '@/components/admin/TableCard';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AvailabilityBadge, ModeBadge, TripStatusBadge } from '@/components/common/StatusBadges';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/misc';
import { useDebounced } from '@/hooks/useNow';
import { api } from '@/lib/api';
import { DIRECTION_LABEL } from '@/lib/labels';
import { useDrivers, type DriverRow } from '@/lib/queries';
import type { Trip, User } from '@/lib/types';
import { formatDate, formatTime } from '@/lib/utils';
import { UserFormDialog } from './UserFormDialog';

export default function DriversPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search);
  const query = useDrivers(debounced);
  const [editing, setEditing] = useState<DriverRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<DriverRow | null>(null);
  const [viewing, setViewing] = useState<DriverRow | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/users/${id}`),
    onSuccess: () => {
      toast.success('Driver account deleted');
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['buses'] });
    },
  });
  const items = query.data?.items ?? [];
  const open = (d: DriverRow | null) => {
    setEditing(d);
    setFormOpen(true);
  };

  return (
    <Page>
      <PageHeader
        title="Drivers"
        description="Driver accounts, licences, availability and assigned buses."
        actions={
          <Button onClick={() => open(null)}>
            <Plus /> Add driver
          </Button>
        }
      />
      <TableCard
        toolbar={<SearchInput value={search} onChange={setSearch} placeholder="Search drivers…" />}
        columns={['Driver', 'Phone', 'Licence', 'Bus', 'Availability', 'Trips', { label: '', className: 'w-12' }]}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => query.refetch()}
        isEmpty={items.length === 0}
        dimmed={query.isFetching && !query.isLoading}
        empty={{ icon: <UserCircle className="size-7" />, title: search ? 'No driver matches your search' : 'No drivers yet' }}
      >
        {items.map((d) => (
          <TableRow key={d.id}>
            <TableCell>
              <button className="flex items-center gap-3 text-left" onClick={() => setViewing(d)}>
                <UserAvatar name={d.fullName} src={d.profileImage} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold hover:underline">{d.fullName}</span>
                  <span className="block truncate text-xs text-muted-foreground">{d.email}</span>
                </span>
              </button>
            </TableCell>
            <TableCell className="whitespace-nowrap">{d.phone || '—'}</TableCell>
            <TableCell className="whitespace-nowrap">{d.licenseNumber || '—'}</TableCell>
            <TableCell>
              {d.bus ? (
                <div>
                  <p className="font-semibold whitespace-nowrap">🚌 {d.bus.registrationNumber}</p>
                  {d.bus.route && (
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                      <span className="size-1.5 rounded-full" style={{ background: d.bus.route.color }} />
                      {d.bus.route.name}
                    </p>
                  )}
                </div>
              ) : (
                <span className="text-sm text-muted-foreground">Not assigned</span>
              )}
            </TableCell>
            <TableCell>
              <div className="flex flex-col items-start gap-1">
                <AvailabilityBadge value={d.availability} />
                {!d.isActive && <Badge variant="muted">Account inactive</Badge>}
              </div>
            </TableCell>
            <TableCell className="tabular-nums">{d.completedTrips}</TableCell>
            <TableCell>
              <RowActions onEdit={() => open(d)} onDelete={() => setDeleting(d)}>
                <DropdownMenuItem onSelect={() => setViewing(d)}>
                  <History /> Trip history
                </DropdownMenuItem>
              </RowActions>
            </TableCell>
          </TableRow>
        ))}
      </TableCard>

      <UserFormDialog role="driver" user={editing} open={formOpen} onOpenChange={setFormOpen} />
      <DriverSheet driver={viewing} onClose={() => setViewing(null)} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.fullName}?`}
        description="The driver is removed from their bus. Past trips keep their history."
        confirmLabel="Delete driver"
        destructive
        onConfirm={() => remove.mutateAsync(deleting!.id)}
      />
    </Page>
  );
}

function DriverSheet({ driver, onClose }: { driver: DriverRow | null; onClose: () => void }) {
  const detail = useQuery({
    queryKey: ['users', 'detail', driver?.id],
    queryFn: () => api.get<{ user: User; trips: Trip[]; stats: { completedTrips: number; distanceKm: number } }>(`/users/${driver!.id}`),
    enabled: Boolean(driver),
  });
  return (
    <Dialog open={Boolean(driver)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-[min(96vw,30rem)]">
        <DialogTitle className="sr-only">Driver details</DialogTitle>
        {driver && (
          <div className="space-y-5">
            <div className="flex items-center gap-3 pr-8">
              <UserAvatar name={driver.fullName} src={driver.profileImage} className="size-14" />
              <div className="min-w-0">
                <p className="truncate text-lg font-bold">{driver.fullName}</p>
                <p className="truncate text-sm text-muted-foreground">{driver.email}</p>
                <p className="text-sm text-muted-foreground">{driver.phone}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-muted/60 p-3">
                <p className="text-xs text-muted-foreground">Completed trips</p>
                <p className="text-xl font-bold">{detail.data?.stats.completedTrips ?? '—'}</p>
              </div>
              <div className="rounded-xl bg-muted/60 p-3">
                <p className="text-xs text-muted-foreground">Distance driven</p>
                <p className="text-xl font-bold">{detail.data ? `${detail.data.stats.distanceKm} km` : '—'}</p>
              </div>
            </div>
            <div>
              <p className="mb-2 font-bold">Trip history</p>
              {detail.isLoading && <Skeleton className="h-40" />}
              {detail.data?.trips.length === 0 && <p className="text-sm text-muted-foreground">No trips yet.</p>}
              <ul className="divide-y rounded-xl border">
                {detail.data?.trips.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 p-3 text-sm">
                    <span>{t.direction === 'morning' ? '🌅' : '🌇'}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        {DIRECTION_LABEL[t.direction]} · {t.route?.name ?? '—'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(t.scheduledDate)} · {formatTime(t.startTime)}–{formatTime(t.endTime)}
                      </p>
                    </div>
                    {t.mode === 'demo' && <ModeBadge mode="demo" />}
                    <TripStatusBadge status={t.status} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </SheetContent>
    </Dialog>
  );
}
