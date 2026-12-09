import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Eye, EyeOff, LogIn, Mail, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/misc';
import { homeFor } from '@/components/layout/nav';
import { useAuth } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { ApiError } from '@/lib/api';
import type { Role } from '@/lib/types';
import { cn, firstName } from '@/lib/utils';
import { AuthLayout } from './AuthLayout';

const DEMO_ACCOUNTS: { role: Role; label: string; emoji: string; email: string; password: string }[] = [
  { role: 'admin', label: 'Administrator', emoji: '🧑‍💼', email: 'admin@schoolbus.com', password: 'Admin123!' },
  { role: 'driver', label: 'Driver', emoji: '🧑‍✈️', email: 'driver@schoolbus.com', password: 'Driver123!' },
  { role: 'parent', label: 'Parent', emoji: '👩‍👧', email: 'parent@schoolbus.com', password: 'Parent123!' },
];

const ALLOWED_PREFIX: Record<Role, string[]> = {
  admin: ['/admin', '/notifications', '/profile'],
  driver: ['/driver', '/notifications', '/profile'],
  parent: ['/parent', '/notifications', '/profile'],
};

export default function LoginPage() {
  const { login } = useAuth();
  const config = useConfig();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await login(email.trim(), password, remember);
      toast.success(`Welcome back, ${firstName(user.fullName)}!`);
      const target = from && ALLOWED_PREFIX[user.role].some((p) => from.startsWith(p)) ? from : homeFor(user.role);
      navigate(target, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="space-y-2">
        <h2 className="text-3xl font-extrabold tracking-tight">Welcome back 👋</h2>
        <p className="text-muted-foreground">Sign in to follow your school bus in real time.</p>
      </div>

      <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
        {error && (
          <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">
            {error}
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email address</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-12 pl-10"
              required
              aria-invalid={Boolean(error)}
            />
          </div>
        </div>
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link to="/forgot-password" className="text-sm font-semibold text-sky hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="password"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-12 pr-11 pl-10"
              required
              aria-invalid={Boolean(error)}
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-2 text-muted-foreground hover:text-foreground"
              aria-label={show ? 'Hide password' : 'Show password'}
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>
        <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium select-none">
          <Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} />
          Remember me on this device
        </label>
        <Button type="submit" size="lg" className="w-full" loading={loading} disabled={!email || !password}>
          {!loading && <LogIn />} Sign in
        </Button>
      </form>

      {config.demoMode && (
        <div className="mt-8 rounded-2xl border border-dashed border-border bg-card/60 p-4">
          <p className="text-xs font-bold tracking-wider text-muted-foreground uppercase">Demo accounts</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {DEMO_ACCOUNTS.map((a) => (
              <button
                key={a.role}
                type="button"
                onClick={() => {
                  setEmail(a.email);
                  setPassword(a.password);
                  setError(null);
                }}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-xl border bg-card px-2 py-3 text-xs font-semibold transition hover:border-sky hover:bg-accent',
                  email === a.email && 'border-sky bg-accent',
                )}
              >
                <span className="text-2xl">{a.emoji}</span>
                {a.label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-center text-[11px] text-muted-foreground">Tap an account to fill in its credentials, then sign in.</p>
        </div>
      )}
    </AuthLayout>
  );
}
