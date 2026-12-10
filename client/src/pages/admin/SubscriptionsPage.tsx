import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, Ticket, X } from 'lucide-react';
import { toast } from 'sonner';
import { TableCard, TableCell, TableRow } from '@/components/admin/TableCard';
import { PageHeader } from '@/components/common/PageHeader';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { SimpleSelect } from '@/components/ui/select';
import { useNotifications } from '@/contexts/NotificationsContext';
import { ApiError, api, qs } from '@/lib/api';
import { SUBSCRIPTION_STATUS } from '@/lib/labels';
import { Marker } from 'react-leaflet';
import { BaseMap, FitBounds } from '@/components/map/BaseMap';
import { emojiIcon, stopIcon } from '@/components/map/icons';
import { haversine } from '@/lib/geo';
import { useRoutes } from '@/lib/queries';
import type { AdminSubscription, Route, SubscriptionStatus } from '@/lib/types';
import { cn, formatDate, monthLabel } from '@/lib/utils';

interface ListResponse {
  month: string;
  months: string[];
  items: AdminSubscription[];
  counts: Record<SubscriptionStatus, number>;
  pendingTotal: number;
}

const FILTERS: { value: SubscriptionStatus | ''; label: string }[] = [
  { value: 'pending', label: 'Waiting' },
  { value: 'approved', label: 'Confirmed' },
  { value: 'rejected', label: 'Not accepted' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: '', label: 'All' },
];

export default function SubscriptionsPage() {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState<string | null>(null);
  const [status, setStatus] = useState<SubscriptionStatus | ''>('pending');
  const query = useQuery({
    queryKey: ['subscriptions', month, status],
    queryFn: () => api.get<ListResponse>(`/subscriptions${qs({ month, status })}`),
    placeholderData: (prev) => prev,
  });
  const [approving, setApproving] = useState<AdminSubscription | null>(null);
  const [closing, setClosing] = useState<{ sub: AdminSubscription; action: 'reject' | 'cancel' } | null>(null);

  // New requests arrive as notifications: refresh the list when one comes in.
  const { unreadCount } = useNotifications();
  useEffect(() => {
    queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
  }, [unreadCount, queryClient]);

  const data = query.data;
  const items = data?.items ?? [];
  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0;

  return (
    <Page>
      <PageHeader
        title="Subscriptions"
        description={
          data?.pendingTotal
            ? `${data.pendingTotal} request${data.pendingTotal === 1 ? '' : 's'} waiting for a decision. Confirmed children appear on their driver's list.`
            : "Parents' monthly bus requests. Confirmed children appear on their driver's list."
        }
      />
      <TableCard
        toolbar={
          <>
            <SimpleSelect
              value={data?.month ?? month}
              onValueChange={(v) => setMonth(v)}
              options={(data?.months ?? []).map((m) => ({ value: m, label: monthLabel(m) }))}
              placeholder="Month"
              className="w-full sm:w-48"
            />
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => {
                const count = f.value ? data?.counts[f.value] : total;
                return (
                  <button
                    key={f.label}
                    onClick={() => setStatus(f.value)}
                    className={cn(
                      'rounded-xl border px-3 py-1.5 text-sm font-semibold transition',
                      status === f.value ? 'border-sky bg-sky/10 text-foreground' : 'text-muted-foreground hover:bg-accent',
                    )}
                  >
                    {f.label}
                    {count != null && <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">{count}</span>}
                  </button>
                );
              })}
            </div>
          </>
        }
        columns={['Student', 'Parent', 'Route & stop', 'Status', { label: '', className: 'w-px' }]}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => query.refetch()}
        isEmpty={items.length === 0}
        dimmed={query.isFetching && !query.isLoading}
        empty={{
          icon: <Ticket className="size-7" />,
          title: status === 'pending' ? 'No request waiting' : 'No subscription here',
          description: `Parents ask for the bus from their account. ${data ? monthLabel(data.month) : ''}`.trim(),
        }}
      >
        {items.map((s) => (
          <TableRow key={s.id}>
            <TableCell>
              <div className="flex items-center gap-3">
                <UserAvatar name={s.student.fullName} src={s.student.photo} emoji="🧒" />
                <div className="min-w-0">
                  <p className="truncate font-semibold">{s.student.fullName}</p>
                  <p className="truncate text-xs text-muted-foreground">{s.student.grade || '—'}</p>
                </div>
              </div>
            </TableCell>
            <TableCell>
              <p className="min-w-32 font-medium">{s.requestedBy?.fullName ?? '—'}</p>
              <p className="text-xs whitespace-nowrap text-muted-foreground">{s.phone || s.requestedBy?.phone || s.requestedBy?.email}</p>
            </TableCell>
            <TableCell>
              {s.student.route ? (
                <div className="min-w-48 text-sm">
                  <p className="flex items-center gap-1.5 font-medium">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: s.student.route.color }} />
                    {s.student.route.name}
                  </p>
                  {s.student.pickupStop && <p className="pl-3.5 text-muted-foreground">{s.student.pickupStop.name}</p>}
                </div>
              ) : (
                <span className="text-sm text-muted-foreground">No route yet</span>
              )}
              {s.pickupAddress && (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">📍 {s.pickupAddress}</p>
              )}
              {s.parentNote && <p className="mt-1 max-w-64 min-w-48 text-xs text-muted-foreground italic">“{s.parentNote}”</p>}
            </TableCell>
            <TableCell>
              <Badge variant={SUBSCRIPTION_STATUS[s.status].variant}>{SUBSCRIPTION_STATUS[s.status].label}</Badge>
              <p className="mt-1 text-xs whitespace-nowrap text-muted-foreground">
                {s.decidedBy && s.status !== 'pending' ? `by ${s.decidedBy.fullName}` : `asked ${formatDate(s.createdAt, { day: 'numeric', month: 'short' })}`}
              </p>
            </TableCell>
            <TableCell>
              <div className="flex justify-end gap-1.5 whitespace-nowrap">
                {s.status === 'pending' && (
                  <>
                    <Button size="sm" onClick={() => setApproving(s)}>
                      <Check /> Confirm
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setClosing({ sub: s, action: 'reject' })}>
                      <X /> Reject
                    </Button>
                  </>
                )}
                {s.status === 'approved' && (
                  <Button size="sm" variant="outline" onClick={() => setClosing({ sub: s, action: 'cancel' })}>
                    <Ban /> Cancel
                  </Button>
                )}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableCard>

      <ApproveDialog sub={approving} onClose={() => setApproving(null)} />
      <CloseDialog value={closing} onClose={() => setClosing(null)} />
    </Page>
  );
}

function useDone(message: string, onClose: () => void) {
  const queryClient = useQueryClient();
  return () => {
    toast.success(message);
    queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
    queryClient.invalidateQueries({ queryKey: ['students'] });
    onClose();
  };
}

/** The route passing closest to a point (by its depot, stops and school). */
function nearestRoute(routes: Route[], point: { lat: number; lng: number }) {
  let best: Route | null = null;
  let bestD = Infinity;
  for (const r of routes) {
    for (const p of [r.startingPoint, ...r.stops, r.destination]) {
      const d = haversine(p, point);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
  }
  return best;
}

const homeIcon = emojiIcon('🏠', { size: 32, anchor: 'bottom' });
const schoolIcon = emojiIcon('🏫', { size: 24 });

function ApproveDialog({ sub, onClose }: { sub: AdminSubscription | null; onClose: () => void }) {
  const routes = useRoutes();
  const [form, setForm] = useState({ routeId: '', pickupStopId: '', dropoffStopId: '', note: '' });
  const [error, setError] = useState<string | null>(null);
  const done = useDone('Subscription confirmed · the parents and the driver are notified', onClose);
  const home = sub && sub.pickupLat != null && sub.pickupLng != null ? { lat: sub.pickupLat, lng: sub.pickupLng } : null;
  const allRoutes = routes.data?.items ?? [];

  useEffect(() => {
    if (!sub) return;
    setError(null);
    // A child without a route starts on the route passing closest to their home.
    const routeId = sub.student.routeId ?? (home && allRoutes.length ? nearestRoute(allRoutes, home)?.id ?? '' : '');
    const route = allRoutes.find((r) => r.id === routeId);
    const nearestStop =
      home && route && !route.flexible && !sub.student.pickupStopId
        ? [...route.stops].sort((a, b) => haversine(a, home) - haversine(b, home))[0]?.id ?? ''
        : '';
    setForm({
      routeId,
      pickupStopId: sub.student.routeId === routeId ? sub.student.pickupStopId ?? '' : nearestStop,
      dropoffStopId: sub.student.dropoffStopId && sub.student.dropoffStopId !== sub.student.pickupStopId ? sub.student.dropoffStopId : '',
      note: '',
    });
    // Once per request, when the routes are loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, routes.data]);

  const route = allRoutes.find((r) => r.id === form.routeId);
  const flexible = Boolean(route?.flexible);
  const stopOptions = (route?.stops ?? []).map((s, i) => ({ value: s.id, label: `${i + 1}. ${s.name}${s.pickupTime ? ` · ${s.pickupTime}` : ''}` }));

  const approve = useMutation({
    mutationFn: () => {
      const s = sub!.student;
      const dropoff = form.dropoffStopId || form.pickupStopId;
      if (flexible) {
        // The stop of a flexible route comes from the parent's point.
        return api.post(`/subscriptions/${sub!.id}/approve`, { note: form.note.trim(), ...(form.routeId !== (s.routeId ?? '') ? { routeId: form.routeId } : {}) });
      }
      const changed = form.routeId !== (s.routeId ?? '') || form.pickupStopId !== (s.pickupStopId ?? '') || dropoff !== (s.dropoffStopId ?? '');
      return api.post(`/subscriptions/${sub!.id}/approve`, {
        note: form.note.trim(),
        ...(changed ? { routeId: form.routeId || null, pickupStopId: form.pickupStopId || null, dropoffStopId: dropoff || null } : {}),
      });
    },
    meta: { silent: true },
    onSuccess: done,
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not confirm.'),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.routeId) return setError('Choose the route of this child.');
    if (!flexible && !form.pickupStopId) return setError('Choose the stop where the bus picks this child up.');
    approve.mutate();
  };

  return (
    <Dialog open={Boolean(sub)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Confirm {sub?.student.fullName}</DialogTitle>
          <DialogDescription>
            {sub && monthLabel(sub.month)}. The child is added to the driver's list of that route, and the parents and the driver are notified.
          </DialogDescription>
        </DialogHeader>
        <form id="approve-form" onSubmit={submit} className="grid gap-4">
          {error && <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>}
          {sub && (sub.phone || sub.pickupAddress) && (
            <div className="grid gap-1 rounded-xl bg-muted px-4 py-3 text-sm">
              {sub.phone && (
                <p>
                  <span className="font-semibold">Phone:</span> {sub.phone}
                </p>
              )}
              {sub.pickupAddress && (
                <p>
                  <span className="font-semibold">Landmark:</span> {sub.pickupAddress}
                </p>
              )}
            </div>
          )}
          {home && (
            <div className="h-48 overflow-hidden rounded-xl border">
              <BaseMap center={[home.lat, home.lng]} zoom={15}>
                <FitBounds
                  points={[[home.lat, home.lng], ...(route ? [[route.destination.lat, route.destination.lng] as [number, number]] : [])]}
                  fitKey={`${sub?.id}:${form.routeId}`}
                  padding={30}
                />
                <Marker position={[home.lat, home.lng]} icon={homeIcon} />
                {route && <Marker position={[route.destination.lat, route.destination.lng]} icon={schoolIcon} interactive={false} />}
                {route &&
                  !flexible &&
                  route.stops.map((st, i) => (
                    <Marker key={st.id} position={[st.lat, st.lng]} icon={stopIcon(i + 1, { color: route.color, selected: st.id === form.pickupStopId })} interactive={false} />
                  ))}
              </BaseMap>
            </div>
          )}
          {sub?.parentNote && (
            <div className="rounded-xl bg-muted px-4 py-3 text-sm">
              <span className="font-semibold">Parent's message:</span> {sub.parentNote}
            </div>
          )}
          <Field label="Route *" hint={home && !sub?.student.routeId ? 'The route passing closest to the pick-up point is suggested.' : undefined}>
            <SimpleSelect
              value={form.routeId}
              onValueChange={(v) => setForm((f) => ({ ...f, routeId: v, pickupStopId: '', dropoffStopId: '' }))}
              placeholder="Choose a route"
              options={allRoutes.map((r) => ({ value: r.id, label: `${r.name}${r.flexible ? ' · flexible' : ''}` }))}
            />
          </Field>
          {flexible ? (
            <p className="rounded-xl border border-sky/30 bg-sky/5 px-4 py-3 text-sm">
              Flexible route: a stop is placed at the parent's pick-up point, and the order and times of the route are recalculated.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Pick-up stop *" hint={home ? 'The stop closest to the pick-up point is suggested.' : undefined}>
                <SimpleSelect
                  value={form.pickupStopId}
                  onValueChange={(v) => setForm((f) => ({ ...f, pickupStopId: v }))}
                  placeholder={form.routeId ? 'Choose a stop' : 'Choose a route first'}
                  options={stopOptions}
                  disabled={!form.routeId}
                />
              </Field>
              <Field label="Drop-off stop">
                <SimpleSelect
                  value={form.dropoffStopId}
                  onValueChange={(v) => setForm((f) => ({ ...f, dropoffStopId: v }))}
                  noneLabel="Same as pick-up"
                  placeholder="Same as pick-up"
                  options={stopOptions}
                  disabled={!form.routeId}
                />
              </Field>
            </div>
          )}
          <Field label="Note to the parents" hint="Optional, for example a payment receipt number." htmlFor="approve-note">
            <Textarea id="approve-note" value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} maxLength={300} rows={2} />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" form="approve-form" loading={approve.isPending}>
            <Check /> Confirm subscription
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CloseDialog({ value, onClose }: { value: { sub: AdminSubscription; action: 'reject' | 'cancel' } | null; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reject = value?.action === 'reject';
  const done = useDone(reject ? 'Request rejected · the parents are notified' : 'Subscription cancelled · the parents and the driver are notified', onClose);

  useEffect(() => {
    if (value) {
      setNote('');
      setError(null);
    }
  }, [value]);

  const send = useMutation({
    mutationFn: () => api.post(`/subscriptions/${value!.sub.id}/${value!.action}`, { note: note.trim() }),
    meta: { silent: true },
    onSuccess: done,
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save.'),
  });

  return (
    <Dialog open={Boolean(value)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {reject ? 'Reject the request of' : 'Cancel the subscription of'} {value?.sub.student.fullName}?
          </DialogTitle>
          <DialogDescription>
            {value && monthLabel(value.sub.month)}.{' '}
            {reject ? 'The parents are told the request was not accepted.' : "The child is removed from the driver's list for this month."}
          </DialogDescription>
        </DialogHeader>
        <form
          id="close-form"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
          className="grid gap-4"
        >
          {error && <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>}
          <Field label="Reason, shown to the parents" hint="Optional." htmlFor="close-note">
            <Textarea id="close-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={3} />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" form="close-form" variant="destructive" loading={send.isPending}>
            {reject ? 'Reject request' : 'Cancel subscription'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
