import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, Ticket, X } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { PageHeader } from '@/components/common/PageHeader';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/misc';
import { useNotifications } from '@/contexts/NotificationsContext';
import { ApiError, api } from '@/lib/api';
import { SUBSCRIPTION_STATUS } from '@/lib/labels';
import type { Subscription, SubscriptionChild } from '@/lib/types';
import { formatDate, monthLabel } from '@/lib/utils';

interface SubscriptionsResponse {
  months: string[];
  children: SubscriptionChild[];
  items: Subscription[];
}

const KEY = ['parent', 'subscriptions'];

export default function ParentSubscriptionPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => api.get<SubscriptionsResponse>('/parent/subscriptions') });
  const [asking, setAsking] = useState<{ child: SubscriptionChild; month: string } | null>(null);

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

      <RequestDialog value={asking} onClose={() => setAsking(null)} />
    </Page>
  );
}

function RequestDialog({ value, onClose }: { value: { child: SubscriptionChild; month: string } | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (value) {
      setNote('');
      setError(null);
    }
  }, [value]);

  const send = useMutation({
    mutationFn: () => api.post('/parent/subscriptions', { studentId: value!.child.id, month: value!.month, note: note.trim() }),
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
    send.mutate();
  };

  return (
    <Dialog open={Boolean(value)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Ticket className="size-5 text-sky" /> Ask for the bus
          </DialogTitle>
          <DialogDescription>
            {value && (
              <>
                {value.child.fullName} · <strong>{monthLabel(value.month)}</strong>. The school is notified and confirms the request.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <form id="subscription-form" onSubmit={submit} className="grid gap-4">
          {error && <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>}
          <Field label="Message to the school" hint="Optional, for example a new address or a payment detail." htmlFor="sub-note">
            <Textarea id="sub-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={3} />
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
