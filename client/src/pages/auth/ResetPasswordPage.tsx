import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { ApiError, api } from '@/lib/api';
import { AuthLayout } from './AuthLayout';

export const passwordProblem = (p: string) => {
  if (p.length < 8) return 'Use at least 8 characters.';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Use at least one letter and one number.';
  return null;
};

export default function ResetPasswordPage() {
  const { token = '' } = useParams();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const problem = password ? passwordProblem(password) : null;
  const mismatch = confirm && confirm !== password ? 'The passwords do not match.' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (problem || mismatch) return;
    setLoading(true);
    setError(null);
    try {
      await api.post('/auth/reset-password', { token, password });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      {done ? (
        <div className="space-y-4">
          <div className="grid size-14 place-items-center rounded-2xl bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300">
            <CheckCircle2 className="size-7" />
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight">Password updated</h2>
          <p className="text-muted-foreground">You can now sign in with your new password. Other devices were signed out for your security.</p>
          <Button asChild size="lg" className="w-full">
            <Link to="/login">Go to sign in</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <h2 className="text-3xl font-extrabold tracking-tight">Choose a new password</h2>
            <p className="text-muted-foreground">Use at least 8 characters with a letter and a number.</p>
          </div>
          <form onSubmit={submit} className="mt-8 space-y-5">
            {error && (
              <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">
                {error}{' '}
                <Link to="/forgot-password" className="underline">
                  Request a new link
                </Link>
              </div>
            )}
            <Field label="New password" htmlFor="password" error={problem}>
              <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-12" />
            </Field>
            <Field label="Confirm password" htmlFor="confirm" error={mismatch}>
              <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="h-12" />
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={loading} disabled={!password || !confirm || Boolean(problem || mismatch)}>
              {!loading && <KeyRound />} Update password
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
