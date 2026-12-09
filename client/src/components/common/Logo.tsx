import { cn } from '@/lib/utils';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn('size-10', className)} aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#FFC83D" />
      <rect x="12" y="16" width="40" height="28" rx="7" fill="#142D4E" />
      <rect x="16" y="20" width="9" height="9" rx="2" fill="#FFC83D" />
      <rect x="27.5" y="20" width="9" height="9" rx="2" fill="#FFC83D" />
      <rect x="39" y="20" width="9" height="9" rx="2" fill="#FFC83D" />
      <rect x="16" y="33" width="32" height="3" rx="1.5" fill="#3B82F6" />
      <circle cx="21" cy="46" r="5" fill="#142D4E" stroke="#FFC83D" strokeWidth="2.5" />
      <circle cx="43" cy="46" r="5" fill="#142D4E" stroke="#FFC83D" strokeWidth="2.5" />
    </svg>
  );
}

export function Logo({ className, inverted = false, compact = false }: { className?: string; inverted?: boolean; compact?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <LogoMark className="size-9 shrink-0" />
      {!compact && (
        <div className="leading-none">
          <p className={cn('text-[15px] font-extrabold tracking-tight', inverted ? 'text-white' : 'text-navy dark:text-white')}>SchoolBus</p>
          <p className={cn('mt-0.5 text-[11px] font-bold tracking-[0.18em] uppercase', inverted ? 'text-sun' : 'text-sky')}>Connect</p>
        </div>
      )}
    </div>
  );
}
