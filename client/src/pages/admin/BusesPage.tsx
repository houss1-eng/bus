import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bus as BusIcon, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { RowActions } from '@/components/admin/TableCard';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { BusStatusBadge, ModeBadge } from '@/components/common/StatusBadges';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Checkbox, ProgressBar, Skeleton } from '@/components/ui/misc';
import { SimpleSelect } from '@/components/ui/select';
import { ApiError, api } from '@/lib/api';
import { useBuses, useDrivers } from '@/lib/queries';
import type { Bus } from '@/lib/types';

const COLORS = ['#FFC83D', '#3B82F6', '#10B981', '#F97316', '#8B5CF6', '#EF4444', '#64748B'];

export default function BusesPage() {
  const queryClient = useQueryClient();
  const query = useBuses();
  const [editing, setEditing] = useState<Bus | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<Bus | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/buses/${id}`),
    onSuccess: () => {
      toast.success('Bus deleted');
      queryClient.invalidateQueries({ queryKey: ['buses'] });
      queryClient.invalidateQueries({ queryKey: ['routes'] });
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });
  const items = query.data?.items ?? [];
  const open = (b: Bus | null) => {
    setEditing(b);
    setFormOpen(true);
  };

  return (
    <Page>
      <PageHeader
        title="Buses"
        description="The fleet, its drivers, capacity and availability."
        actions={
          <Button onClick={() => open(null)}>
            <Plus /> Add bus
          </Button>
        }
      />
      {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {query.isLoading && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      )}
      {query.data && items.length === 0 && (
        <Card>
          <EmptyState
            icon={<BusIcon className="size-7" />}
            title="No buses yet"
            description="Add the school's buses, then assign drivers and routes."
            action={
              <Button onClick={() => open(null)}>
                <Plus /> Add bus
              </Button>
            }
          />
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((b) => {
          const load = b.capacity ? Math.round(((b.studentCount ?? 0) / b.capacity) * 100) : 0;
          return (
            <Card key={b.id} className="overflow-hidden">
              <div className="h-1.5" style={{ background: b.color }} />
              <div className="space-y-4 p-5">
                <div className="flex items-start gap-3">
                  <div className="grid size-12 shrink-0 place-items-center rounded-2xl text-2xl" style={{ background: `${b.color}33` }}>
                    🚌
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-lg leading-tight font-extrabold">{b.registrationNumber}</p>
                    <p className="truncate text-sm text-muted-foreground">{[b.name, b.model].filter(Boolean).join(' · ') || '—'}</p>
                  </div>
                  <RowActions onEdit={() => open(b)} onDelete={() => setDeleting(b)} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <BusStatusBadge status={b.status} />
                  {b.activeTrip && <ModeBadge mode={b.activeTrip.mode} />}
                </div>
                <div>
                  <div className="mb-1.5 flex justify-between text-xs">
                    <span className="font-semibold text-muted-foreground">Students assigned</span>
                    <span className="font-bold tabular-nums">
                      {b.studentCount ?? 0} / {b.capacity}
                    </span>
                  </div>
                  <ProgressBar value={load} barClassName={load > 100 ? 'bg-destructive' : undefined} />
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl bg-muted/60 p-2.5">
                    <p className="text-[11px] font-semibold text-muted-foreground">Driver</p>
                    {b.driver ? (
                      <p className="mt-1 flex items-center gap-1.5 truncate font-semibold">
                        <UserAvatar name={b.driver.fullName} src={b.driver.profileImage} className="size-5 text-[8px]" />
                        <span className="truncate">{b.driver.fullName}</span>
                      </p>
                    ) : (
                      <p className="mt-1 text-muted-foreground">Not assigned</p>
                    )}
                  </div>
                  <div className="rounded-xl bg-muted/60 p-2.5">
                    <p className="text-[11px] font-semibold text-muted-foreground">Route</p>
                    {b.route ? (
                      <p className="mt-1 flex items-center gap-1.5 truncate font-semibold">
                        <span className="size-2 shrink-0 rounded-full" style={{ background: b.route.color }} />
                        <span className="truncate">{b.route.name}</span>
                      </p>
                    ) : (
                      <p className="mt-1 text-muted-foreground">Not assigned</p>
                    )}
                  </div>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <BusFormDialog bus={editing} open={formOpen} onOpenChange={setFormOpen} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete bus ${deleting?.registrationNumber}?`}
        description="Its route and students will no longer have a bus. Past trips keep their history."
        confirmLabel="Delete bus"
        destructive
        onConfirm={() => remove.mutateAsync(deleting!.id)}
      />
    </Page>
  );
}

function BusFormDialog({ bus, open, onOpenChange }: { bus: Bus | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const queryClient = useQueryClient();
  const drivers = useDrivers();
  const isEdit = Boolean(bus);
  const [form, setForm] = useState({ registrationNumber: '', name: '', model: '', capacity: '30', color: COLORS[0], driverId: '', status: 'available', notifyParents: true });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm({
      registrationNumber: bus?.registrationNumber ?? '',
      name: bus?.name ?? '',
      model: bus?.model ?? '',
      capacity: String(bus?.capacity ?? 30),
      color: bus?.color ?? COLORS[0],
      driverId: bus?.driverId ?? '',
      status: bus && ['available', 'maintenance', 'offline'].includes(bus.status) ? bus.status : 'available',
      notifyParents: true,
    });
  }, [open, bus]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const tripStatus = bus && !['available', 'maintenance', 'offline'].includes(bus.status);
  const becomingUnavailable = isEdit && form.status !== bus!.status && form.status !== 'available';

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        registrationNumber: form.registrationNumber.trim(),
        name: form.name.trim(),
        model: form.model.trim(),
        capacity: Number(form.capacity),
        color: form.color,
        driverId: form.driverId || null,
      };
      if (!tripStatus) body.status = form.status;
      if (becomingUnavailable) body.notifyParents = form.notifyParents;
      return isEdit ? api.patch<{ bus: Bus }>(`/buses/${bus!.id}`, body) : api.post<{ bus: Bus }>('/buses', body);
    },
    meta: { silent: true },
    onSuccess: ({ bus: saved }) => {
      toast.success(isEdit ? `Bus ${saved.registrationNumber} updated` : `Bus ${saved.registrationNumber} added`);
      queryClient.invalidateQueries({ queryKey: ['buses'] });
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['routes'] });
      onOpenChange(false);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save.'),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Edit bus ${bus!.registrationNumber}` : 'Add a bus'}</DialogTitle>
          <DialogDescription>Assign the bus to a route from the Routes page.</DialogDescription>
        </DialogHeader>
        <form id="bus-form" onSubmit={submit} className="grid gap-4">
          {error && <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Registration number *" htmlFor="b-reg">
              <Input id="b-reg" value={form.registrationNumber} onChange={(e) => set('registrationNumber', e.target.value)} required placeholder="214 TU 4521" />
            </Field>
            <Field label="Capacity *" htmlFor="b-cap">
              <Input id="b-cap" type="number" min={1} max={120} value={form.capacity} onChange={(e) => set('capacity', e.target.value)} required />
            </Field>
            <Field label="Name" htmlFor="b-name">
              <Input id="b-name" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Bus 05" />
            </Field>
            <Field label="Model" htmlFor="b-model">
              <Input id="b-model" value={form.model} onChange={(e) => set('model', e.target.value)} placeholder="Isuzu Novo" />
            </Field>
            <Field label="Driver">
              <SimpleSelect
                value={form.driverId}
                onValueChange={(v) => set('driverId', v)}
                noneLabel="No driver"
                placeholder="No driver"
                options={(drivers.data?.items ?? []).map((d) => ({
                  value: d.id,
                  label: `${d.fullName}${d.bus && d.bus.id !== bus?.id ? ` (on ${d.bus.registrationNumber})` : ''}`,
                }))}
              />
            </Field>
            <Field label="Status" hint={tripStatus ? 'Set automatically while the bus is on a trip.' : undefined}>
              <SimpleSelect
                value={form.status}
                onValueChange={(v) => set('status', v)}
                disabled={Boolean(tripStatus)}
                options={[
                  { value: 'available', label: 'Available' },
                  { value: 'maintenance', label: 'Maintenance' },
                  { value: 'offline', label: 'Out of service' },
                ]}
              />
            </Field>
          </div>
          <Field label="Colour">
            <div className="flex flex-wrap gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => set('color', c)}
                  className="size-8 rounded-full ring-offset-2 ring-offset-card transition"
                  style={{ background: c, boxShadow: form.color === c ? `0 0 0 2px var(--card), 0 0 0 4px ${c}` : undefined }}
                  aria-label={`Colour ${c}`}
                  aria-pressed={form.color === c}
                />
              ))}
            </div>
          </Field>
          {becomingUnavailable && (
            <label className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
              <Checkbox checked={form.notifyParents} onCheckedChange={(v) => set('notifyParents', v === true)} className="mt-0.5" />
              <span>
                <span className="block font-semibold">Notify parents that this bus is unavailable</span>
                <span className="text-muted-foreground">Parents of students on this bus receive a “Bus unavailable” notification.</span>
              </span>
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="bus-form" loading={save.isPending}>
            {isEdit ? 'Save changes' : 'Add bus'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
