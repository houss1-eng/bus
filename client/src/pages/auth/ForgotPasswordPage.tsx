import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, MailCheck, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { AuthLayout } from './AuthLayout';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; devResetUrl?: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      setDone(await api.post<{ message: string; devResetUrl?: string }>('/auth/forgot-password', { email: email.trim() }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const devPath = done?.devResetUrl ? new URL(done.devResetUrl).pathname : null;

  return (
    <AuthLayout>
      <Link to="/login" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to sign in
      </Link>
      {done ? (
        <div className="mt-8 space-y-4">
          <div className="grid size-14 place-items-center rounded-2xl bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300">
            <MailCheck className="size-7" />
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight">Check your inbox</h2>
          <p className="text-muted-foreground">{done.message} The link is valid for 30 minutes.</p>
          {devPath && (
            <div className="rounded-xl border border-dashed border-violet-300 bg-violet-50 p-4 text-sm dark:border-violet-500/40 dark:bg-violet-500/10">
              <p className="font-semibold text-violet-800 dark:text-violet-200">Development mode – email is not configured</p>
              <Link to={devPath} className="mt-1 inline-block font-semibold text-sky underline-offset-4 hover:underline">
                Open the password reset page →
              </Link>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="mt-8 space-y-2">
            <h2 className="text-3xl font-extrabold tracking-tight">Forgot your password?</h2>
            <p className="text-muted-foreground">Enter your account email and we'll send you a link to choose a new password.</p>
          </div>
          <form onSubmit={submit} className="mt-8 space-y-5">
            {error && <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>}
            <Field label="Email address" htmlFor="email">
              <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12" required />
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={loading} disabled={!email}>
              {!loading && <Send />} Send reset link
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
