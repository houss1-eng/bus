import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { RowActions, TableCard, TableCell, TableRow } from '@/components/admin/TableCard';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { ImageUpload } from '@/components/common/ImageUpload';
import { MultiSelect } from '@/components/common/MultiSelect';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Switch } from '@/components/ui/misc';
import { SimpleSelect } from '@/components/ui/select';
import { useDebounced } from '@/hooks/useNow';
import { ApiError, api, qs } from '@/lib/api';
import { useParents, useRoutes, useStudents } from '@/lib/queries';
import type { Student } from '@/lib/types';

export default function StudentsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const debounced = useDebounced(search);
  const query = useStudents(qs({ search: debounced, routeId: routeFilter || undefined }));
  const routes = useRoutes();
  const [editing, setEditing] = useState<Student | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<Student | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/students/${id}`),
    onSuccess: () => {
      toast.success('Student deleted');
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });
  const items = query.data?.items ?? [];
  const open = (s: Student | null) => {
    setEditing(s);
    setFormOpen(true);
  };

  return (
    <Page>
      <PageHeader
        title="Students"
        description="Students, their parents and where the bus picks them up."
        actions={
          <Button onClick={() => open(null)}>
            <Plus /> Add student
          </Button>
        }
      />
      <TableCard
        toolbar={
          <>
            <SearchInput value={search} onChange={setSearch} placeholder="Search students…" />
            <SimpleSelect
              value={routeFilter}
              onValueChange={setRouteFilter}
              noneLabel="All routes"
              placeholder="All routes"
              className="sm:w-56"
              options={[{ value: 'none', label: 'Without a route' }, ...(routes.data?.items ?? []).map((r) => ({ value: r.id, label: r.name }))]}
            />
            <span className="text-sm text-muted-foreground sm:ml-auto">{query.data ? `${query.data.total} student${query.data.total === 1 ? '' : 's'}` : ''}</span>
          </>
        }
        columns={['Student', 'Parents', 'Route & stop', 'Bus', 'Status', { label: '', className: 'w-12' }]}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => query.refetch()}
        isEmpty={items.length === 0}
        dimmed={query.isFetching && !query.isLoading}
        empty={{ icon: <UserRound className="size-7" />, title: search || routeFilter ? 'No student matches these filters' : 'No students yet' }}
      >
        {items.map((s) => {
          const stop = s.route?.stops.find((st) => st.id === s.pickupStopId);
          const dropoff = s.dropoffStopId && s.dropoffStopId !== s.pickupStopId ? s.route?.stops.find((st) => st.id === s.dropoffStopId) : null;
          return (
            <TableRow key={s.id}>
              <TableCell>
                <div className="flex items-center gap-3">
                  <UserAvatar name={s.fullName} src={s.photo} emoji="🧒" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{s.fullName}</p>
                    <p className="text-xs text-muted-foreground">{s.grade || '—'}</p>
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <div className="flex min-w-32 flex-col gap-0.5 text-sm">
                  {s.parents?.length ? s.parents.map((p) => <span key={p.id}>{p.fullName}</span>) : <span className="text-amber-600">No parent linked</span>}
                </div>
              </TableCell>
              <TableCell>
                {s.route ? (
                  <div className="min-w-44 text-sm">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <span className="size-2 rounded-full" style={{ background: s.route.color }} />
                      {s.route.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      📍 {stop?.name ?? 'No stop'}
                      {dropoff ? ` · drop-off ${dropoff.name}` : ''}
                    </p>
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">No route</span>
                )}
              </TableCell>
              <TableCell className="whitespace-nowrap">{s.bus ? `🚌 ${s.bus.registrationNumber}` : '—'}</TableCell>
              <TableCell>{s.isActive ? <Badge variant="success">Active</Badge> : <Badge variant="muted">Inactive</Badge>}</TableCell>
              <TableCell>
                <RowActions onEdit={() => open(s)} onDelete={() => setDeleting(s)} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableCard>

      <StudentFormDialog student={editing} open={formOpen} onOpenChange={setFormOpen} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.fullName}?`}
        description="The student and their trip history are permanently deleted."
        confirmLabel="Delete student"
        destructive
        onConfirm={() => remove.mutateAsync(deleting!.id)}
      />
    </Page>
  );
}

function StudentFormDialog({ student, open, onOpenChange }: { student: Student | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const queryClient = useQueryClient();
  const parents = useParents();
  const routes = useRoutes();
  const isEdit = Boolean(student);
  const [form, setForm] = useState({
    fullName: '',
    grade: '',
    photo: '',
    parentIds: [] as string[],
    routeId: '',
    pickupStopId: '',
    dropoffStopId: '',
    pickupTime: '',
    dropoffTime: '',
    isActive: true,
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm({
      fullName: student?.fullName ?? '',
      grade: student?.grade ?? '',
      photo: student?.photo ?? '',
      parentIds: student?.parents?.map((p) => p.id) ?? [],
      routeId: student?.routeId ?? '',
      pickupStopId: student?.pickupStopId ?? '',
      dropoffStopId: student?.dropoffStopId ?? '',
      pickupTime: student?.pickupTime ?? '',
      dropoffTime: student?.dropoffTime ?? '',
      isActive: student?.isActive ?? true,
    });
  }, [open, student]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const route = routes.data?.items.find((r) => r.id === form.routeId);
  const stopOptions = (route?.stops ?? []).map((s, i) => ({ value: s.id, label: `${i + 1}. ${s.name}${s.pickupTime ? ` · ${s.pickupTime}` : ''}` }));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        fullName: form.fullName.trim(),
        grade: form.grade.trim(),
        photo: form.photo,
        parentIds: form.parentIds,
        routeId: form.routeId || null,
        pickupStopId: form.routeId ? form.pickupStopId || null : null,
        dropoffStopId: form.routeId ? form.dropoffStopId || form.pickupStopId || null : null,
        pickupTime: form.pickupTime,
        dropoffTime: form.dropoffTime,
        isActive: form.isActive,
      };
      return isEdit ? api.patch<{ student: Student }>(`/students/${student!.id}`, body) : api.post<{ student: Student }>('/students', body);
    },
    meta: { silent: true },
    onSuccess: ({ student: saved }) => {
      toast.success(isEdit ? `${saved.fullName} updated` : `${saved.fullName} added`);
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['routes'] });
      onOpenChange(false);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save.'),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (form.routeId && !form.pickupStopId) return setError('Choose the stop where the bus picks this student up.');
    save.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Edit ${student!.fullName}` : 'Add a student'}</DialogTitle>
          <DialogDescription>The bus is taken from the route. Only linked parents can follow this student.</DialogDescription>
        </DialogHeader>
        <form id="student-form" onSubmit={submit} className="grid gap-4">
          {error && <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>}
          <ImageUpload value={form.photo} onChange={(v) => set('photo', v)} name={form.fullName} emoji="🧒" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name *" htmlFor="s-name">
              <Input id="s-name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required minLength={2} />
            </Field>
            <Field label="Grade / class" htmlFor="s-grade">
              <Input id="s-grade" value={form.grade} onChange={(e) => set('grade', e.target.value)} placeholder="e.g. Grade 3" />
            </Field>
          </div>
          <Field label="Parents">
            <MultiSelect
              options={(parents.data?.items ?? []).map((p) => ({ value: p.id, label: p.fullName, hint: p.email }))}
              value={form.parentIds}
              onChange={(v) => set('parentIds', v)}
              placeholder="Link parents"
              max={6}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Route">
              <SimpleSelect
                value={form.routeId}
                onValueChange={(v) => setForm((f) => ({ ...f, routeId: v, pickupStopId: '', dropoffStopId: '' }))}
                noneLabel="No route"
                placeholder="No route"
                options={(routes.data?.items ?? []).map((r) => ({ value: r.id, label: r.name }))}
              />
            </Field>
            <Field label="Pick-up stop">
              <SimpleSelect value={form.pickupStopId} onValueChange={(v) => set('pickupStopId', v)} placeholder={form.routeId ? 'Choose a stop' : 'Choose a route first'} options={stopOptions} disabled={!form.routeId} />
            </Field>
            <Field label="Drop-off stop" hint="Defaults to the pick-up stop.">
              <SimpleSelect value={form.dropoffStopId} onValueChange={(v) => set('dropoffStopId', v)} noneLabel="Same as pick-up" placeholder="Same as pick-up" options={stopOptions} disabled={!form.routeId} />
            </Field>
            <Field label="Pick-up time override" hint="Optional (HH:MM).">
              <Input type="time" value={form.pickupTime} onChange={(e) => set('pickupTime', e.target.value)} />
            </Field>
            <Field label="Drop-off time override" hint="Optional (HH:MM).">
              <Input type="time" value={form.dropoffTime} onChange={(e) => set('dropoffTime', e.target.value)} />
            </Field>
          </div>
          {isEdit && (
            <label className="flex items-center justify-between gap-4 rounded-xl border p-3">
              <span>
                <span className="block text-sm font-semibold">Active</span>
                <span className="block text-xs text-muted-foreground">Inactive students are left out of trips.</span>
              </span>
              <Switch checked={form.isActive} onCheckedChange={(v) => set('isActive', v)} />
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="student-form" loading={save.isPending}>
            {isEdit ? 'Save changes' : 'Add student'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
