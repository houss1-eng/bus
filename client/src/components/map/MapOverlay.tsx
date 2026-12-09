import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Round floating button for map overlays. */
export function MapButton({
  children,
  onClick,
  active,
  label,
  className,
}: {
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        'pointer-events-auto flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold shadow-soft ring-1 ring-black/5 transition active:scale-95 [&_svg]:size-4',
        active ? 'bg-sky text-white' : 'bg-card/95 text-foreground backdrop-blur hover:bg-card',
        className,
      )}
    >
      {children}
    </button>
  );
}
