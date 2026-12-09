import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Mail, Megaphone, Send, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { TableCard, TableCell, TableRow } from '@/components/admin/TableCard';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { MultiSelect } from '@/components/common/MultiSelect';
import { PageHeader } from '@/components/common/PageHeader';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { ProgressBar } from '@/components/ui/misc';
import { SimpleSelect } from '@/components/ui/select';
import { useConfig } from '@/contexts/ConfigContext';
import { api } from '@/lib/api';
import { notificationMeta } from '@/lib/labels';
import { useBuses, useDrivers, useParents, useRoutes, useStudents } from '@/lib/queries';
import { cn, formatDateTime } from '@/lib/utils';

type Audience = 'all_parents' | 'parents' | 'route' | 'bus' | 'all_drivers' | 'drivers' | 'everyone';
type NotificationKind = 'announcement' | 'delay' | 'route_change' | 'bus_unavailable' | 'schedule_change' | 'admin_message';

interface HistoryItem {
  id: string;
  batchId: string;
  title: string;
  message: string;
  type: string;
  category: string;
  audience: string;
  createdAt: string;
  recipients: number;
  read: number;
  sentByName: string;
}

const AUDIENCES: { value: Audience; label: string }[] = [
  { value: 'all_parents', label: 'All parents' },
  { value: 'parents', label: 'Specific parents' },
  { value: 'route', label: 'Parents on a route (and its driver)' },
  { value: 'bus', label: 'Parents of a bus (and its driver)' },
  { value: 'all_drivers', label: 'All drivers' },
  { value: 'drivers', label: 'Specific drivers' },
  { value: 'everyone', label: 'All parents and drivers' },
];

const TYPES: { value: NotificationKind; label: string }[] = [
  { value: 'announcement', label: '📢 Announcement' },
  { value: 'delay', label: '⚠️ Delay' },
  { value: 'route_change', label: '🔔 Route change' },
  { value: 'bus_unavailable', label: '🔴 Bus unavailable' },
  { value: 'schedule_change', label: '🗓️ Schedule change' },
  { value: 'admin_message', label: '💬 Message' },
];

/** Ready-made messages; the delay and route change wording matches the automatic notifications. */
const TEMPLATES: { type: NotificationKind; label: string; title: string; message: (eta: string) => string }[] = [
  { type: 'delay', label: 'Bus delay', title: 'Bus delay', message: (eta) => `⚠️ Your child's school bus is delayed. New estimated arrival: ${eta || '--:--'}.` },
  { type: 'route_change', label: 'Route change', title: 'Route update', message: () => '🔔 The school bus route has been modified.' },
  {
    type: 'bus_unavailable',
    label: 'Bus unavailable',
    title: 'Bus unavailable',
    message: () => '🔴 Your child’s school bus is temporarily unavailable. The school will contact you about alternative transport.',
  },
  { type: 'schedule_change', label: 'Schedule change', title: 'Schedule change', message: () => '🗓️ Tomorrow the school bus will run on a different schedule.' },
  { type: 'announcement', label: 'Announcement', title: '', message: () => '' },
];

const EMPTY = { audience: 'all_parents' as Audience, recipientIds: [] as string[], routeId: '', busId: '', type: 'announcement' as NotificationKind, title: '', message: '', newEta: '' };

export default function AdminNotificationsPage() {
  const config = useConfig();
  const queryClient = useQueryClient();
  const parents = useParents();
  const drivers = useDrivers();
  const routes = useRoutes();
  const buses = useBuses();
  const students = useStudents('');
  const history = useQuery({ queryKey: ['notifications', 'history'], queryFn: () => api.get<{ items: HistoryItem[] }>('/notifications/history?limit=100') });
  const [form, setForm] = useState(EMPTY);
  const [template, setTemplate] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const applyTemplate = (t: (typeof TEMPLATES)[number]) => {
    setTemplate(t.label);
    setForm((f) => ({ ...f, type: t.type, title: t.title, message: t.message(f.newEta) }));
  };
  const setEta = (eta: string) =>
    setForm((f) => {
      const delay = TEMPLATES[0];
      // Keep the delay template in step with the new time unless the text was edited.
      const untouched = f.type === 'delay' && f.message === delay.message(f.newEta);
      return { ...f, newEta: eta, message: untouched ? delay.message(eta) : f.message };
    });

  /** Client-side estimate of the audience size (the server resolves the real list). */
  const estimate = useMemo(() => {
    const parentList = parents.data?.items.filter((p) => p.isActive) ?? [];
    const driverList = drivers.data?.items.filter((d) => d.isActive) ?? [];
    const studentList = students.data?.items.filter((s) => s.isActive) ?? [];
    const parentsOf = (pred: (s: (typeof studentList)[number]) => boolean) => new Set(studentList.filter(pred).flatMap((s) => s.parents?.map((p) => p.id) ?? [])).size;
    switch (form.audience) {
      case 'all_parents':
        return parentList.length;
      case 'all_drivers':
        return driverList.length;
      case 'everyone':
        return parentList.length + driverList.length;
      case 'parents':
      case 'drivers':
        return form.recipientIds.length;
      case 'route': {
        if (!form.routeId) return 0;
        const route = routes.data?.items.find((r) => r.id === form.routeId);
        return parentsOf((s) => s.routeId === form.routeId) + (route?.assignedBus?.driver ? 1 : 0);
      }
      case 'bus': {
        if (!form.busId) return 0;
        const bus = buses.data?.items.find((b) => b.id === form.busId);
        return parentsOf((s) => s.busId === form.busId) + (bus?.driverId ? 1 : 0);
      }
    }
  }, [form.audience, form.recipientIds, form.routeId, form.busId, parents.data, drivers.data, students.data, routes.data, buses.data]);

  const problem =
    form.title.trim().length < 2
      ? 'Add a title.'
      : form.message.trim().length < 2
        ? 'Write a message.'
        : (form.audience === 'parents' || form.audience === 'drivers') && !form.recipientIds.length
          ? `Choose at least one ${form.audience === 'parents' ? 'parent' : 'driver'}.`
          : form.audience === 'route' && !form.routeId
            ? 'Choose a route.'
            : form.audience === 'bus' && !form.busId
              ? 'Choose a bus.'
              : form.type === 'delay' && !form.newEta
                ? 'Set the new estimated arrival time.'
                : null;

  const send = useMutation({
    mutationFn: () =>
      api.post<{ batchId: string; recipients: number }>('/notifications/send', {
        audience: form.audience,
        recipientIds: form.audience === 'parents' || form.audience === 'drivers' ? form.recipientIds : [],
        routeId: form.audience === 'route' ? form.routeId : undefined,
        busId: form.audience === 'bus' ? form.busId : undefined,
        type: form.type,
        title: form.title.trim(),
        message: form.message.trim(),
        newEta: form.type === 'delay' && form.newEta ? form.newEta : undefined,
      }),
    onSuccess: ({ recipients }) => {
      toast.success(`Notification sent to ${recipients} recipient${recipients === 1 ? '' : 's'}`);
      setForm(EMPTY);
      setTemplate(null);
      queryClient.invalidateQueries({ queryKey: ['notifications', 'history'] });
    },
  });

  const meta = notificationMeta(form.type);
  const recipientOptions =
    form.audience === 'parents'
      ? (parents.data?.items ?? []).filter((p) => p.isActive).map((p) => ({ value: p.id, label: p.fullName, hint: p.children.map((c) => c.fullName).join(', ') || p.email }))
      : (drivers.data?.items ?? []).filter((d) => d.isActive).map((d) => ({ value: d.id, label: d.fullName, hint: d.bus ? `Bus ${d.bus.registrationNumber}` : 'No bus' }));

  return (
    <Page className="space-y-6">
      <PageHeader title="Send notifications" description="Announcements, delays and changes go to parents in real time, by push and by email." />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <Card>
          <CardHeader>
            <CardTitle>Compose</CardTitle>
            <CardDescription>Start from a template or write your own message.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {TEMPLATES.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  onClick={() => applyTemplate(t)}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-sm font-semibold transition',
                    template === t.label ? 'border-sky bg-sky text-white' : 'bg-card hover:bg-accent',
                  )}
                  aria-pressed={template === t.label}
                >
                  {notificationMeta(t.type).icon} {t.label}
                </button>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Send to">
                <SimpleSelect value={form.audience} onValueChange={(v) => setForm((f) => ({ ...f, audience: v as Audience, recipientIds: [] }))} options={AUDIENCES} />
              </Field>
              <Field label="Type">
                <SimpleSelect value={form.type} onValueChange={(v) => set('type', v as NotificationKind)} options={TYPES} />
              </Field>
            </div>

            {(form.audience === 'parents' || form.audience === 'drivers') && (
              <Field label={form.audience === 'parents' ? 'Parents' : 'Drivers'}>
                <MultiSelect options={recipientOptions} value={form.recipientIds} onChange={(v) => set('recipientIds', v)} placeholder={`Choose ${form.audience}`} />
              </Field>
            )}
            {form.audience === 'route' && (
              <Field label="Route">
                <SimpleSelect value={form.routeId} onValueChange={(v) => set('routeId', v)} placeholder="Choose a route" options={(routes.data?.items ?? []).map((r) => ({ value: r.id, label: r.name }))} />
              </Field>
            )}
            {form.audience === 'bus' && (
              <Field label="Bus">
                <SimpleSelect
                  value={form.busId}
                  onValueChange={(v) => set('busId', v)}
                  placeholder="Choose a bus"
                  options={(buses.data?.items ?? []).map((b) => ({ value: b.id, label: `${b.registrationNumber}${b.route ? ` · ${b.route.name}` : ''}` }))}
                />
              </Field>
            )}

            {form.type === 'delay' && (
              <Field label="New estimated arrival" htmlFor="n-eta" hint="Shown to parents in the message.">
                <Input id="n-eta" type="time" value={form.newEta} onChange={(e) => setEta(e.target.value)} className="sm:w-40" />
              </Field>
            )}

            <Field label="Title" htmlFor="n-title">
              <Input id="n-title" value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={120} placeholder="Parent–teacher meeting on Friday" />
            </Field>
            <Field label="Message" htmlFor="n-message" hint={`${form.message.length} / 1000`}>
              <Textarea id="n-message" value={form.message} onChange={(e) => set('message', e.target.value)} maxLength={1000} rows={5} placeholder="Write the message parents will read…" />
            </Field>

            <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                {estimate ? (
                  <>
                    About <span className="font-semibold text-foreground">{estimate}</span> recipient{estimate === 1 ? '' : 's'}
                  </>
                ) : (
                  'No recipients yet'
                )}
              </p>
              <Button
                variant="sun"
                size="lg"
                onClick={() => (problem ? toast.error(problem) : setConfirmOpen(true))}
                loading={send.isPending}
              >
                <Send /> Send notification
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Preview</CardTitle>
              <CardDescription>How it appears on a phone.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-3xl bg-navy p-4">
                <div className="flex gap-3 rounded-2xl bg-card p-3 shadow-lift">
                  <div className={cn('grid size-10 shrink-0 place-items-center rounded-xl text-lg', meta.tint)}>{meta.icon}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-sm font-bold">{form.title || 'Title'}</p>
                      <span className="shrink-0 text-[11px] text-muted-foreground">now</span>
                    </div>
                    <p className="mt-0.5 text-sm break-words whitespace-pre-line text-muted-foreground">{form.message || 'Your message appears here.'}</p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="p-5">
            <p className="mb-3 text-sm font-semibold">Delivery channels</p>
            <ul className="space-y-2.5 text-sm">
              <Channel icon={<BellRing />} label="In the app, instantly" on />
              <Channel icon={<Smartphone />} label="Push notification" on={config.push.enabled} off="Firebase is not configured" />
              <Channel icon={<Mail />} label="Email, for users who opted in" on={config.email} off="SMTP is not configured" />
            </ul>
          </Card>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Sent notifications</h2>
        <TableCard
          columns={['Sent', 'Notification', 'Audience', { label: 'Read', className: 'w-44' }, 'By']}
          loading={history.isLoading}
          error={history.error}
          onRetry={() => history.refetch()}
          isEmpty={(history.data?.items.length ?? 0) === 0}
          empty={{ icon: <Megaphone className="size-7" />, title: 'Nothing sent yet', description: 'Notifications you send appear here with their read rate.' }}
        >
          {history.data?.items.map((n) => {
            const m = notificationMeta(n.type);
            const rate = n.recipients ? Math.round((n.read / n.recipients) * 100) : 0;
            return (
              <TableRow key={n.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(n.createdAt)}</TableCell>
                <TableCell className="max-w-md">
                  <p className="flex items-center gap-2 font-semibold">
                    <span aria-hidden>{m.icon}</span>
                    <span className="truncate">{n.title}</span>
                  </p>
                  <p className="line-clamp-1 text-xs text-muted-foreground">{n.message}</p>
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{n.audience || '—'}</Badge>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <ProgressBar value={rate} className="flex-1" />
                    <span className="w-20 text-right text-xs tabular-nums">
                      {n.read}/{n.recipients} read
                    </span>
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap">{n.sentByName}</TableCell>
              </TableRow>
            );
          })}
        </TableCard>
      </section>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Send “${form.title.trim()}”?`}
        description={`It goes to about ${estimate} recipient${estimate === 1 ? '' : 's'} right away and cannot be recalled.`}
        confirmLabel="Send now"
        onConfirm={() => send.mutateAsync()}
      />
    </Page>
  );
}

function Channel({ icon, label, on, off }: { icon: ReactNode; label: string; on: boolean; off?: string }) {
  return (
    <li className="flex items-start gap-3">
      <span className={cn('mt-0.5 [&_svg]:size-4', on ? 'text-success' : 'text-muted-foreground')}>{icon}</span>
      <span className={cn(!on && 'text-muted-foreground')}>
        {label}
        {!on && off && <span className="block text-xs">{off}</span>}
      </span>
    </li>
  );
}
