import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/misc';
import { cn, colorFor, initials } from '@/lib/utils';

export function UserAvatar({
  name,
  src,
  className,
  emoji,
}: {
  name: string;
  src?: string | null;
  className?: string;
  /** Shown instead of initials when there is no picture (e.g. 🧒 for students). */
  emoji?: string;
}) {
  return (
    <Avatar className={className}>
      {src ? <AvatarImage src={src} alt={name} /> : null}
      <AvatarFallback style={{ backgroundColor: emoji ? undefined : colorFor(name) }} className={cn(emoji && 'bg-sun/30 text-lg')}>
        {emoji ?? initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}
