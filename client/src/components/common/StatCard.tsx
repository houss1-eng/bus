import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

/** Stat tile: label · value · optional context line. */
export function StatCard({
  label,
  value,
  context,
  icon,
  iconClassName,
  loading,
}: {
  label: string;
  value: number | string | null | undefined;
  context?: ReactNode;
  icon: ReactNode;
  iconClassName?: string;
  loading?: boolean;
}) {
  const display = typeof value === 'number' ? (value >= 10000 ? compact.format(value) : value.toLocaleString()) : value ?? '—';
  return (
    <Card className="flex items-start gap-4 p-5">
      <div className={cn('grid size-11 shrink-0 place-items-center rounded-xl [&_svg]:size-5', iconClassName ?? 'bg-accent text-sky')}>{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-muted-foreground">{label}</p>
        {loading ? (
          <Skeleton className="mt-1.5 h-8 w-16" />
        ) : (
          <p className="mt-0.5 text-[28px] leading-tight font-bold tracking-tight">{display}</p>
        )}
        {context && !loading && <p className="mt-0.5 truncate text-xs text-muted-foreground">{context}</p>}
      </div>
    </Card>
  );
}
