import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { RowActions, TableCard, TableCell, TableRow } from '@/components/admin/TableCard';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useDebounced } from '@/hooks/useNow';
import { api } from '@/lib/api';
import { useParents, type ParentRow } from '@/lib/queries';
import { UserFormDialog } from './UserFormDialog';

export default function ParentsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search);
  const query = useParents(debounced);
  const [editing, setEditing] = useState<ParentRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<ParentRow | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/users/${id}`),
    onSuccess: () => {
      toast.success('Parent account deleted');
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['students'] });
    },
  });

  const items = query.data?.items ?? [];
  const open = (p: ParentRow | null) => {
    setEditing(p);
    setFormOpen(true);
  };

  return (
    <Page>
      <PageHeader
        title="Parents"
        description="Parent accounts and the children they can follow."
        actions={
          <Button onClick={() => open(null)}>
            <Plus /> Add parent
          </Button>
        }
      />
      <TableCard
        toolbar={
          <>
            <SearchInput value={search} onChange={setSearch} placeholder="Search by name, email or phone…" />
            <span className="text-sm text-muted-foreground sm:ml-auto">{query.data ? `${query.data.total} parent${query.data.total === 1 ? '' : 's'}` : ''}</span>
          </>
        }
        columns={['Parent', 'Phone', 'Children', 'Status', { label: '', className: 'w-12' }]}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => query.refetch()}
        isEmpty={items.length === 0}
        dimmed={query.isFetching && !query.isLoading}
        empty={{
          icon: <Users className="size-7" />,
          title: search ? 'No parent matches your search' : 'No parents yet',
          description: search ? undefined : 'Create parent accounts and link them to their children.',
          action: !search && (
            <Button onClick={() => open(null)}>
              <Plus /> Add parent
            </Button>
          ),
        }}
      >
        {items.map((p) => (
          <TableRow key={p.id}>
            <TableCell>
              <div className="flex items-center gap-3">
                <UserAvatar name={p.fullName} src={p.profileImage} />
                <div className="min-w-0">
                  <p className="truncate font-semibold">{p.fullName}</p>
                  <p className="truncate text-xs text-muted-foreground">{p.email}</p>
                </div>
              </div>
            </TableCell>
            <TableCell className="whitespace-nowrap">{p.phone || '—'}</TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {p.children.length === 0 && <span className="text-sm text-muted-foreground">None linked</span>}
                {p.children.map((c) => (
                  <Badge key={c.id} variant="secondary" className="gap-1.5">
                    {c.route && <span className="size-1.5 rounded-full" style={{ background: c.route.color }} />}
                    {c.fullName}
                    {c.bus && <span className="font-normal text-muted-foreground">· {c.bus.registrationNumber}</span>}
                  </Badge>
                ))}
              </div>
            </TableCell>
            <TableCell>{p.isActive ? <Badge variant="success">Active</Badge> : <Badge variant="muted">Inactive</Badge>}</TableCell>
            <TableCell>
              <RowActions onEdit={() => open(p)} onDelete={() => setDeleting(p)} />
            </TableCell>
          </TableRow>
        ))}
      </TableCard>

      <UserFormDialog role="parent" user={editing} open={formOpen} onOpenChange={setFormOpen} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.fullName}?`}
        description="The account, its notifications and its links to children are removed. The children themselves are kept."
        confirmLabel="Delete parent"
        destructive
        onConfirm={() => remove.mutateAsync(deleting!.id)}
      />
    </Page>
  );
}
