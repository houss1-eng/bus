import { FlaskConical, Radio } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/misc';
import { AVAILABILITY, BUS_STATUS, STUDENT_STATUS, TRIP_STATUS } from '@/lib/labels';
import type { Availability, BusStatus, StudentAction, TripMode, TripStatus } from '@/lib/types';
import { cn } from '@/lib/utils';

export function BusStatusBadge({ status, className }: { status: BusStatus; className?: string }) {
  const s = BUS_STATUS[status] ?? BUS_STATUS.offline;
  return (
    <Badge variant={s.variant} className={className}>
      <span className={cn('size-1.5 rounded-full', s.dot)} />
      {s.label}
    </Badge>
  );
}

export function TripStatusBadge({ status, className }: { status: TripStatus; className?: string }) {
  const s = TRIP_STATUS[status];
  return (
    <Badge variant={s.variant} className={className}>
      {status === 'in_progress' && <span className="size-1.5 animate-pulse rounded-full bg-current" />}
      {s.label}
    </Badge>
  );
}

export function AvailabilityBadge({ value }: { value: Availability }) {
  const s = AVAILABILITY[value] ?? AVAILABILITY.available;
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export function StudentStatusBadge({ status }: { status: StudentAction }) {
  const s = STUDENT_STATUS[status];
  return (
    <Badge variant={s.variant}>
      <span aria-hidden>{s.icon}</span> {s.label}
    </Badge>
  );
}

/** Makes simulated data impossible to mistake for real GPS. */
export function ModeBadge({ mode, className }: { mode: TripMode; className?: string }) {
  if (mode === 'demo') {
    return (
      <Tooltip content="Simulated GPS for demonstration – not a real bus position.">
        <Badge variant="purple" className={cn('cursor-help', className)}>
          <FlaskConical /> DEMO
        </Badge>
      </Tooltip>
    );
  }
  return (
    <Tooltip content="Real GPS from the driver's device.">
      <Badge variant="success" className={cn('cursor-help', className)}>
        <Radio /> LIVE GPS
      </Badge>
    </Tooltip>
  );
}
