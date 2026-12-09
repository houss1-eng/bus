import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { Pagination, TableCard, TableCell, TableRow } from '@/components/admin/TableCard';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { Page } from '@/components/layout/AppShell';
import { Badge, type BadgeVariant } from '@/components/ui/badge';
import { SimpleSelect } from '@/components/ui/select';
import { useDebounced } from '@/hooks/useNow';
import { api, qs } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/labels';
import type { AuditEntry, Paged } from '@/lib/types';
import { formatDateTime } from '@/lib/utils';

const LIMIT = 25;

/** One filter dimension: either an action prefix (security events) or an entity type. */
const CATEGORIES: { value: string; label: string; params: Record<string, string> }[] = [
  { value: 'auth', label: 'Sign-in & security', params: { action: 'auth.' } },
  { value: 'user', label: 'Users', params: { entityType: 'user' } },
  { value: 'student', label: 'Students', params: { entityType: 'student' } },
  { value: 'bus', label: 'Buses', params: { entityType: 'bus' } },
  { value: 'route', label: 'Routes', params: { entityType: 'route' } },
  { value: 'trip', label: 'Trips', params: { entityType: 'trip' } },
  { value: 'notification', label: 'Notifications', params: { entityType: 'notification' } },
];

const ENTITY: Record<string, string> = {
  auth: 'Account',
  user: 'User',
  profile: 'Profile',
  student: 'Student',
  bus: 'Bus',
  route: 'Route',
  trip: 'Trip',
  notification: 'Notification',
  system: 'System',
};
const VERB: Record<string, [string, BadgeVariant]> = {
  create: ['created', 'success'],
  update: ['updated', 'info'],
  delete: ['deleted', 'danger'],
  login: ['sign-in', 'success'],
  login_failed: ['failed sign-in', 'danger'],
  logout: ['sign-out', 'muted'],
  password_change: ['password changed', 'warning'],
  password_reset: ['password reset', 'warning'],
  password_reset_requested: ['reset requested', 'muted'],
  start: ['started', 'success'],
  end: ['ended', 'info'],
  cancel: ['cancelled', 'danger'],
  delay: ['delay reported', 'warning'],
  status: ['status changed', 'info'],
  send: ['sent', 'sun'],
  seed: ['demo data loaded', 'purple'],
};

function actionLabel(action: string): [string, BadgeVariant] {
  const [entity, verb = ''] = action.split('.');
  const [word, variant] = VERB[verb] ?? [verb.replace(/_/g, ' '), 'muted' as BadgeVariant];
  return [`${ENTITY[entity] ?? entity} ${word}`.trim(), variant];
}

export default function AuditLogPage() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search);
  const params = qs({ search: debounced, ...(CATEGORIES.find((c) => c.value === category)?.params ?? {}), page, limit: LIMIT });
  const query = useQuery({ queryKey: ['audit', params], queryFn: () => api.get<Paged<AuditEntry>>(`/audit${params}`), placeholderData: (prev) => prev });
  const items = query.data?.items ?? [];

  return (
    <Page>
      <PageHeader title="Audit log" description="Who did what, and when: sign-ins, changes to people, buses and routes, trips and notifications." />
      <TableCard
        toolbar={
          <>
            <SearchInput
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder="Search by person or details…"
            />
            <SimpleSelect
              value={category}
              onValueChange={(v) => {
                setCategory(v);
                setPage(1);
              }}
              noneLabel="All events"
              placeholder="All events"
              className="sm:w-52"
              options={CATEGORIES}
            />
          </>
        }
        columns={['When', 'Who', 'Event', 'Details', 'IP address']}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => query.refetch()}
        isEmpty={items.length === 0}
        dimmed={query.isFetching && !query.isLoading}
        empty={{ icon: <ShieldCheck className="size-7" />, title: search || category ? 'No events match these filters' : 'No events recorded yet' }}
        footer={query.data && <Pagination page={page} limit={LIMIT} total={query.data.total} onPage={setPage} />}
      >
        {items.map((e) => {
          const [label, variant] = actionLabel(e.action);
          return (
            <TableRow key={e.id}>
              <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{formatDateTime(e.createdAt)}</TableCell>
              <TableCell>
                <p className="font-semibold">{e.actorName || 'System'}</p>
                {e.actorRole && <p className="text-xs text-muted-foreground">{ROLE_LABEL[e.actorRole as keyof typeof ROLE_LABEL] ?? e.actorRole}</p>}
              </TableCell>
              <TableCell>
                <Badge variant={variant}>{label}</Badge>
              </TableCell>
              <TableCell className="max-w-md text-sm">{e.summary}</TableCell>
              <TableCell className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{e.ip || '—'}</TableCell>
            </TableRow>
          );
        })}
      </TableCard>
    </Page>
  );
}
