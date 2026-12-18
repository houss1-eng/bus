import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Phone, Send, Ticket, X } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { LocationPicker, type LatLng } from '@/components/map/LocationPicker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Checkbox, Skeleton } from '@/components/ui/misc';
import { useNotifications } from '@/contexts/NotificationsContext';
import { ApiError, api } from '@/lib/api';
import { SUBSCRIPTION_STATUS } from '@/lib/labels';
import type { Subscription, SubscriptionChild } from '@/lib/types';
import { formatDate, monthLabel } from '@/lib/utils';

interface SubscriptionsResponse {
  months: string[];
  children: SubscriptionChild[];
  items: Subscription[];
  phone: string;
  school: LatLng | null;
}

/** The last home point a parent gave for a child, to start the next request from it. */
const lastPoint = (items: Subscription[], childId: string) => {
  const s = items.find((i) => i.studentId === childId && i.pickupLat != null && i.pickupLng != null);
  return s ? { point: { lat: s.pickupLat!, lng: s.pickupLng! }, address: s.pickupAddress, phone: s.phone } : null;
};

const KEY = ['parent', 'subscriptions'];

export default function ParentSubscriptionPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => api.get<SubscriptionsResponse>('/parent/subscriptions') });
  const [asking, setAsking] = useState<{ child: SubscriptionChild; month: string } | null>(null);
  const [moving, setMoving] = useState<SubscriptionChild | null>(null);

  // A decision arrives as a notification: refresh the statuses when one comes in.
  const { unreadCount } = useNotifications();
  useEffect(() => {
    queryClient.invalidateQueries({ queryKey: KEY });
  }, [unreadCount, queryClient]);

  const cancel = useMutation({
    mutationFn: (id: string) => api.del(`/parent/subscriptions/${id}`),
    onSuccess: () => {
      toast.success('Request cancelled');
      queryClient.invalidateQueries({ queryKey: KEY });
    },
  });

  const data = query.data;
  const find = (childId: string, month: string) => data?.items.find((i) => i.studentId === childId && i.month === month);
  const older = (data?.items ?? []).filter((i) => !data?.months.includes(i.month));
  const nameOf = (id: string) => data?.children.find((c) => c.id === id)?.fullName ?? '';

  return (
    <Page className="max-w-4xl">
      <PageHeader
        title="Bus subscription"
        description="Ask the school for the bus each month. Once the school confirms, your child is on the driver's list for that month."
      />

      {query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {query.isLoading && (
        <div className="space-y-4">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      )}
      {data && data.children.length === 0 && (
        <Card>
          <EmptyState icon="🧒" title="No children linked yet" description="Contact the school to link your child to your account." />
        </Card>
      )}

      <div className="space-y-4">
        {data?.children.map((child) => (
          <Card key={child.id} className="overflow-hidden">
            <div className="flex items-center gap-3 border-b p-4">
              <UserAvatar name={child.fullName} src={child.photo} emoji="🧒" className="size-11" />
              <div className="min-w-0">
                <p className="truncate font-bold">{child.fullName}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {[child.grade, child.route?.name, child.pickupStop && `stop: ${child.pickupStop.name}`].filter(Boolean).join(' · ') ||
                    'No route yet: the school will choose one when it confirms.'}
                </p>
                {(() => {
                  const last = lastPoint(data.items, child.id);
                  const current = data.items.some((i) => i.studentId === child.id && data.months.includes(i.month) && (i.status === 'pending' || i.status === 'approved'));
                  return last ? (
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <MapPin className="size-3.5" /> Pick-up point: {last.address || 'set on the map'}
                      </span>
                      {current && (
                        <button type="button" className="font-semibold text-sky hover:underline" onClick={() => setMoving(child)}>
                          We moved house
                        </button>
                      )}
                    </p>
                  ) : null;
                })()}
              </div>
            </div>
            <div className="divide-y">
              {data.months.map((month) => {
                const sub = find(child.id, month);
                const canAsk = !sub || sub.status === 'rejected' || sub.status === 'cancelled';
                return (
                  <div key={month} className="flex flex-wrap items-center gap-3 p-4">
                    <div className="min-w-40 flex-1">
                      <p className="font-semibold">{monthLabel(month)}</p>
                      {sub?.adminNote && (sub.status === 'rejected' || sub.status === 'approved') && (
                        <p className="text-sm text-muted-foreground">
                          {sub.status === 'rejected' ? 'Reason' : 'Note from the school'}: {sub.adminNote}
                        </p>
                      )}
                      {sub?.status === 'pending' && <p className="text-xs text-muted-foreground">Sent {formatDate(sub.createdAt, { day: 'numeric', month: 'short' })}</p>}
                    </div>
                    {sub ? (
                      <Badge variant={SUBSCRIPTION_STATUS[sub.status].variant}>{SUBSCRIPTION_STATUS[sub.status].label}</Badge>
                    ) : (
                      <Badge variant="muted">Not requested</Badge>
                    )}
                    {sub?.status === 'pending' && (
                      <Button variant="outline" size="sm" loading={cancel.isPending && cancel.variables === sub.id} onClick={() => cancel.mutate(sub.id)}>
                        <X /> Cancel request
                      </Button>
                    )}
                    {canAsk && (
                      <Button size="sm" onClick={() => setAsking({ child, month })}>
                        <Send /> {sub ? 'Ask again' : 'Ask for the bus'}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        ))}
      </div>

      {older.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-bold text-muted-foreground">Earlier months</h2>
          <Card className="divide-y">
            {older.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-3 p-4">
                <p className="min-w-40 flex-1 font-semibold">
                  {monthLabel(s.month)} <span className="font-normal text-muted-foreground">· {nameOf(s.studentId)}</span>
                </p>
                <Badge variant={SUBSCRIPTION_STATUS[s.status].variant}>{SUBSCRIPTION_STATUS[s.status].label}</Badge>
              </div>
            ))}
          </Card>
        </section>
      )}

      <RequestDialog
        value={asking}
        onClose={() => setAsking(null)}
        defaults={asking && data ? { phone: lastPoint(data.items, asking.child.id)?.phone || data.phone, ...lastPoint(data.items, asking.child.id) } : null}
        school={data?.school ?? null}
      />
      <MoveDialog
        child={moving}
        onClose={() => setMoving(null)}
        current={moving && data ? lastPoint(data.items, moving.id) : null}
        school={data?.school ?? null}
      />
    </Page>
  );
}

function RequestDialog({
  value,
  onClose,
  defaults,
  school,
}: {
  value: { child: SubscriptionChild; month: string } | null;
  onClose: () => void;
  defaults: { phone: string; point?: LatLng; address?: string } | null;
  school: LatLng | null;
}) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [phone, setPhone] = useState('');
  const [point, setPoint] = useState<LatLng | null>(null);
  const [address, setAddress] = useState('');
  const [moved, setMoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The pick-up point stays the same from month to month, unless the family moved house.
  const known = Boolean(defaults?.point);
  const locked = known && !moved;

  useEffect(() => {
    if (!value) return;
    setMoved(false);
    setNote('');
    setError(null);
    setPhone(defaults?.phone ?? '');
    setPoint(defaults?.point ?? null);
    setAddress(defaults?.address ?? '');
    // Only when the dialog opens for a child.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const send = useMutation({
    mutationFn: () =>
      api.post('/parent/subscriptions', {
        studentId: value!.child.id,
        month: value!.month,
        note: note.trim(),
        phone: phone.trim(),
        pickupLat: point!.lat,
        pickupLng: point!.lng,
        pickupAddress: address.trim(),
        movedHouse: moved,
      }),
    meta: { silent: true },
    onSuccess: () => {
      toast.success('Request sent to the school');
      queryClient.invalidateQueries({ queryKey: KEY });
      onClose();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not send the request.'),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (phone.replace(/\D/g, '').length < 6) return setError('Enter a phone number where the school and the driver can reach you.');
    if (!point) return setError('Put the pick-up point on the map: tap where your child waits, or use your current location.');
    send.mutate();
  };

  return (
    <Dialog open={Boolean(value)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Ticket className="size-5 text-sky" /> Ask for the bus
          </DialogTitle>
          <DialogDescription>
            {value && (
              <>
                {value.child.fullName} · <strong>{monthLabel(value.month)}</strong>. The bus route is planned from the pick-up points of the children.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <form id="subscription-form" onSubmit={submit} className="grid gap-4">
          {error && <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>}
          <Field label="Phone number *" hint="For the school and the driver." htmlFor="sub-phone">
            <div className="relative">
              <Phone className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="sub-phone" type="tel" inputMode="tel" autoComplete="tel" className="pl-9" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} placeholder="+216 22 000 000" />
            </div>
          </Field>
          <Field label="Pick-up point *" hint={locked ? 'Same pick-up point as before.' : undefined}>
            <LocationPicker value={point} onChange={setPoint} school={school} readOnly={locked} className={locked ? 'h-40' : 'h-64'} />
          </Field>
          {known && (
            <label className="flex items-start gap-3 rounded-xl border p-3 text-sm">
              <Checkbox
                checked={moved}
                onCheckedChange={(v) => {
                  setMoved(v === true);
                  if (v !== true) {
                    setPoint(defaults?.point ?? null);
                    setAddress(defaults?.address ?? '');
                  }
                }}
                className="mt-0.5"
              />
              <span>
                <span className="block font-semibold">We moved house</span>
                <span className="block text-xs text-muted-foreground">The pick-up point can only change when the family moves. Tick to set the new address.</span>
              </span>
            </label>
          )}
          <Field label="Landmark" hint="Optional: a street or a landmark that helps the driver, for example “in front of the pharmacy”." htmlFor="sub-address">
            <Input id="sub-address" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={160} disabled={locked} />
          </Field>
          <Field label="Message to the school" hint="Optional, for example a payment detail." htmlFor="sub-note">
            <Textarea id="sub-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="subscription-form" loading={send.isPending}>
            <Send /> Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The family moved house: a new pick-up point for the child's current bus subscriptions. */
function MoveDialog({
  child,
  onClose,
  current,
  school,
}: {
  child: SubscriptionChild | null;
  onClose: () => void;
  current: { point: LatLng; address: string } | null;
  school: LatLng | null;
}) {
  const queryClient = useQueryClient();
  const [point, setPoint] = useState<LatLng | null>(null);
  const [address, setAddress] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!child) return;
    setPoint(current?.point ?? null);
    setAddress('');
    setConfirmed(false);
    setError(null);
    // Only when the dialog opens for a child.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [child]);

  const move = useMutation({
    mutationFn: () =>
      api.post(`/parent/children/${child!.id}/move`, { pickupLat: point!.lat, pickupLng: point!.lng, pickupAddress: address.trim(), movedHouse: true }),
    meta: { silent: true },
    onSuccess: () => {
      toast.success('New pick-up point saved · the school and the driver are notified');
      queryClient.invalidateQueries({ queryKey: KEY });
      onClose();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save the new address.'),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!confirmed) return setError('Confirm that you moved house.');
    if (!point) return setError('Put the new pick-up point on the map.');
    move.mutate();
  };

  return (
    <Dialog open={Boolean(child)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MapPin className="size-5 text-sky" /> We moved house
          </DialogTitle>
          <DialogDescription>
            {child?.fullName}: the new pick-up point replaces the old one for this month and the next. The bus route is updated and the driver is told.
          </DialogDescription>
        </DialogHeader>
        <form id="move-form" onSubmit={submit} className="grid gap-4">
          {error && <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>}
          <Field label="New pick-up point *">
            <LocationPicker value={point} onChange={setPoint} school={school} />
          </Field>
          <Field label="Landmark" hint="Optional: a street or a landmark that helps the driver." htmlFor="move-address">
            <Input id="move-address" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={160} />
          </Field>
          <label className="flex items-start gap-3 rounded-xl border p-3 text-sm">
            <Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} className="mt-0.5" />
            <span className="font-semibold">We moved to a new home</span>
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="move-form" loading={move.isPending}>
            Save the new address
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
