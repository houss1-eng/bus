import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BellRing, KeyRound, Mail, Save, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { ImageUpload } from '@/components/common/ImageUpload';
import { PageHeader } from '@/components/common/PageHeader';
import { AvailabilityBadge } from '@/components/common/StatusBadges';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Page } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Switch } from '@/components/ui/misc';
import { useAuth, useUser } from '@/contexts/AuthContext';
import { useConfig } from '@/contexts/ConfigContext';
import { ApiError, api, tokenStore } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/labels';
import { enablePush, pushSupported } from '@/lib/push';
import type { ParentOverview, User } from '@/lib/types';
import { formatDateTime } from '@/lib/utils';
import { passwordProblem } from '@/pages/auth/ResetPasswordPage';

export default function ProfilePage() {
  const user = useUser();
  const { setUser } = useAuth();
  const config = useConfig();

  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone);
  const [email, setEmail] = useState(user.email);
  const [emailPassword, setEmailPassword] = useState('');
  const [profileImage, setProfileImage] = useState(user.profileImage);

  const saveProfile = useMutation({
    mutationFn: () =>
      api.patch<{ user: User }>('/auth/me', {
        fullName: fullName.trim(),
        phone: phone.trim(),
        profileImage,
        ...(email.trim() !== user.email ? { email: email.trim(), currentPassword: emailPassword } : {}),
      }),
    onSuccess: ({ user }) => {
      setUser(user);
      setEmailPassword('');
      toast.success('Profile saved');
    },
  });

  const updatePrefs = useMutation({
    mutationFn: (prefs: Partial<User['notificationPrefs']>) => api.patch<{ user: User }>('/auth/me', { notificationPrefs: prefs }),
    onSuccess: ({ user }) => {
      setUser(user);
      toast.success('Notification preferences saved');
    },
  });

  // Password
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const nextProblem = next ? passwordProblem(next) : null;
  const mismatch = confirm && confirm !== next ? 'The passwords do not match.' : null;
  const changePassword = useMutation({
    mutationFn: () =>
      api.post<{ token: string }>('/auth/change-password', { currentPassword: current, newPassword: next, remember: tokenStore.isRemembered() }),
    onSuccess: ({ token }) => {
      tokenStore.replace(token);
      setCurrent('');
      setNext('');
      setConfirm('');
      toast.success('Password changed. Your other devices were signed out.');
    },
  });

  const [pushState, setPushState] = useState<string | null>(null);
  const turnOnPush = async () => {
    try {
      const r = await enablePush(config);
      setPushState(r);
      if (r === 'granted') toast.success('Push notifications enabled on this device');
      else if (r === 'denied') toast.error('Notifications are blocked in your browser settings.');
      else toast.error('Push notifications are not available on this device.');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  const browserAlerts = async () => {
    if (!('Notification' in window)) return toast.error('This browser does not support notifications.');
    const p = await Notification.requestPermission();
    setPushState(p);
    if (p === 'granted') toast.success('Browser alerts enabled while the app is open in the background.');
  };

  const children = useQuery({
    queryKey: ['parent', 'overview'],
    queryFn: () => api.get<ParentOverview>('/parent/overview'),
    enabled: user.role === 'parent',
  });

  const emailChanged = email.trim() !== user.email;
  const profileDirty = fullName !== user.fullName || phone !== user.phone || emailChanged || profileImage !== user.profileImage;

  const onSave = (e: FormEvent) => {
    e.preventDefault();
    saveProfile.mutate();
  };

  return (
    <Page className="max-w-4xl">
      <PageHeader title="My profile" description="Your personal information, security and notification settings." />

      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Personal information</CardTitle>
            <CardDescription>
              {ROLE_LABEL[user.role]} account{user.lastLoginAt ? ` · last sign-in ${formatDateTime(user.lastLoginAt)}` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSave} className="grid gap-5">
              <ImageUpload value={profileImage} onChange={setProfileImage} name={fullName} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" htmlFor="fullName">
                  <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} />
                </Field>
                <Field label="Phone number" htmlFor="phone">
                  <Input id="phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+216 …" />
                </Field>
                <Field label="Email address" htmlFor="email">
                  <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </Field>
                {emailChanged && (
                  <Field label="Current password" htmlFor="emailPassword" hint="Required to change your email.">
                    <Input id="emailPassword" type="password" value={emailPassword} onChange={(e) => setEmailPassword(e.target.value)} autoComplete="current-password" />
                  </Field>
                )}
              </div>
              {user.role === 'driver' && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl bg-muted/60 p-3 text-sm">
                  <span className="font-semibold">Licence:</span> {user.licenseNumber || '—'}
                  <span className="ml-auto">
                    <AvailabilityBadge value={user.availability} />
                  </span>
                </div>
              )}
              <div className="flex justify-end">
                <Button type="submit" loading={saveProfile.isPending} disabled={!profileDirty || (emailChanged && !emailPassword)}>
                  <Save /> Save changes
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {user.role === 'parent' && children.data && (
          <Card>
            <CardHeader>
              <CardTitle>My children</CardTitle>
              <CardDescription>Contact the school to change routes or stops.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {children.data.children.map((c) => {
                const stop = c.route?.stops.find((s) => s.id === c.student.pickupStopId);
                return (
                  <div key={c.student.id} className="flex items-center gap-3 rounded-2xl border p-3">
                    <UserAvatar name={c.student.fullName} src={c.student.photo} emoji="🧒" className="size-12" />
                    <div className="min-w-0 text-sm">
                      <p className="font-bold">{c.student.fullName}</p>
                      <p className="text-muted-foreground">{c.student.grade || 'Student'}</p>
                      <p className="truncate text-muted-foreground">
                        🚌 {c.bus?.registrationNumber ?? 'No bus'} · 📍 {stop?.name ?? 'No stop'}
                      </p>
                    </div>
                  </div>
                );
              })}
              {children.data.children.length === 0 && <p className="text-sm text-muted-foreground">No children are linked to your account yet.</p>}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Notifications</CardTitle>
            <CardDescription>Choose how you want to be alerted about trips and pick-ups.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <PrefRow
              icon={<BellRing />}
              title="Push notifications"
              text="Instant alerts on this phone or computer, even when the app is closed."
              checked={user.notificationPrefs.push}
              onChange={(v) => updatePrefs.mutate({ push: v })}
            />
            <PrefRow
              icon={<Mail />}
              title="Email notifications"
              text={config.email ? 'A copy of important alerts by email.' : 'Email delivery is not configured on this server yet.'}
              checked={user.notificationPrefs.email}
              onChange={(v) => updatePrefs.mutate({ email: v })}
            />
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-muted/60 p-4">
              <Smartphone className="size-5 text-sky" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">This device</p>
                <p className="text-muted-foreground">
                  {config.push.enabled
                    ? 'Enable push to receive alerts when the app is closed.'
                    : 'In-app notifications are always on. Allow browser alerts to be notified while the app is in the background.'}
                </p>
              </div>
              {config.push.enabled && pushSupported() ? (
                <Button variant="sky" size="sm" onClick={turnOnPush}>
                  Enable push
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={browserAlerts} disabled={typeof Notification !== 'undefined' && Notification.permission === 'granted'}>
                  {typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'Alerts allowed' : 'Allow browser alerts'}
                </Button>
              )}
              {pushState && <Badge variant={pushState === 'granted' ? 'success' : 'warning'}>{pushState}</Badge>}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Change password</CardTitle>
            <CardDescription>For your security, other devices will be signed out.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4 sm:grid-cols-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!nextProblem && !mismatch) changePassword.mutate();
              }}
            >
              <Field label="Current password" htmlFor="current">
                <Input id="current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
              </Field>
              <Field label="New password" htmlFor="next" error={nextProblem}>
                <Input id="next" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
              </Field>
              <Field label="Confirm new password" htmlFor="confirm" error={mismatch}>
                <Input id="confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
              </Field>
              {changePassword.error && (
                <p className="text-sm font-medium text-destructive sm:col-span-3">
                  {changePassword.error instanceof ApiError ? changePassword.error.message : 'Could not change the password.'}
                </p>
              )}
              <div className="flex justify-end sm:col-span-3">
                <Button type="submit" variant="outline" loading={changePassword.isPending} disabled={!current || !next || !confirm || Boolean(nextProblem || mismatch)}>
                  <KeyRound /> Update password
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </Page>
  );
}

function PrefRow({ icon, title, text, checked, onChange }: { icon: ReactNode; title: string; text: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-sky [&_svg]:size-5">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-sm text-muted-foreground">{text}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}
