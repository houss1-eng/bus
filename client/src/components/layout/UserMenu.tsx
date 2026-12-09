import { useNavigate } from 'react-router';
import { LogOut, Monitor, Moon, ShieldOff, Sun, UserCircle } from 'lucide-react';
import { toast } from 'sonner';
import { UserAvatar } from '@/components/common/UserAvatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth, useUser } from '@/contexts/AuthContext';
import { useTheme, type ThemePreference } from '@/contexts/ThemeContext';
import { ROLE_LABEL } from '@/lib/labels';
import { cn, firstName } from '@/lib/utils';

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

export function UserMenu() {
  const user = useUser();
  const { logout } = useAuth();
  const { preference, setPreference } = useTheme();
  const navigate = useNavigate();

  const signOut = async (allDevices = false) => {
    await logout({ allDevices });
    toast.success(allDevices ? 'Signed out of every device.' : 'You have been signed out.');
    navigate('/login', { replace: true });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 rounded-xl p-1 pr-2 transition hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/30 focus-visible:outline-none"
          aria-label="Account menu"
        >
          <UserAvatar name={user.fullName} src={user.profileImage} className="size-8" />
          <span className="hidden text-left leading-tight md:block">
            <span className="block text-sm font-semibold">{firstName(user.fullName)}</span>
            <span className="block text-[11px] text-muted-foreground">{ROLE_LABEL[user.role]}</span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="py-2">
          <span className="block truncate text-sm font-bold text-foreground">{user.fullName}</span>
          <span className="block truncate text-xs font-normal">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/profile')}>
          <UserCircle /> My profile
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Appearance</DropdownMenuLabel>
        <div className="grid grid-cols-3 gap-1 px-1 pb-1">
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setPreference(t.value)}
              className={cn(
                'flex flex-col items-center gap-1 rounded-lg py-2 text-[11px] font-semibold transition',
                preference === t.value ? 'bg-sky/15 text-sky' : 'text-muted-foreground hover:bg-accent',
              )}
              aria-pressed={preference === t.value}
            >
              <t.icon className="size-4" />
              {t.label}
            </button>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => signOut(false)}>
          <LogOut /> Sign out
        </DropdownMenuItem>
        <DropdownMenuItem destructive onSelect={() => signOut(true)}>
          <ShieldOff /> Sign out of all devices
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
