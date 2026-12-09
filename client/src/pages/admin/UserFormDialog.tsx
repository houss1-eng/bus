import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ImageUpload } from '@/components/common/ImageUpload';
import { MultiSelect } from '@/components/common/MultiSelect';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { Switch } from '@/components/ui/misc';
import { SimpleSelect } from '@/components/ui/select';
import { ApiError, api } from '@/lib/api';
import { AVAILABILITY } from '@/lib/labels';
import { useBuses, useStudents, type DriverRow, type ParentRow } from '@/lib/queries';
import type { Availability, User } from '@/lib/types';
import { passwordProblem } from '@/pages/auth/ResetPasswordPage';

type Role = 'parent' | 'driver';

export function UserFormDialog({
  role,
  user,
  open,
  onOpenChange,
}: {
  role: Role;
  user: ParentRow | DriverRow | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const isEdit = Boolean(user);
  const students = useStudents();
  const buses = useBuses();

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    address: '',
    password: '',
    profileImage: '',
    licenseNumber: '',
    availability: 'available' as Availability,
    busId: '',
    studentIds: [] as string[],
    isActive: true,
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm({
      fullName: user?.fullName ?? '',
      email: user?.email ?? '',
      phone: user?.phone ?? '',
      address: user?.address ?? '',
      password: '',
      profileImage: user?.profileImage ?? '',
      licenseNumber: user?.licenseNumber ?? '',
      availability: user?.availability ?? 'available',
      busId: (user as DriverRow | null)?.bus?.id ?? '',
      studentIds: (user as ParentRow | null)?.children?.map((c) => c.id) ?? [],
      isActive: user?.isActive ?? true,
    });
  }, [open, user]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const pwProblem = form.password ? passwordProblem(form.password) : null;

  const save = useMutation({
    mutationFn: () => {
      const base = {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        profileImage: form.profileImage,
        ...(form.password ? { password: form.password } : {}),
        ...(role === 'parent' ? { studentIds: form.studentIds } : { licenseNumber: form.licenseNumber.trim(), availability: form.availability, busId: form.busId || null }),
      };
      return isEdit ? api.patch<{ user: User }>(`/users/${user!.id}`, { ...base, isActive: form.isActive }) : api.post<{ user: User }>('/users', { ...base, role });
    },
    meta: { silent: true },
    onSuccess: ({ user: saved }) => {
      toast.success(isEdit ? `${saved.fullName} updated` : `${role === 'parent' ? 'Parent' : 'Driver'} account created for ${saved.fullName}`);
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['buses'] });
      onOpenChange(false);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not save.'),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!isEdit && !form.password) return setError('Please choose a password for this account.');
    if (pwProblem) return setError(pwProblem);
    save.mutate();
  };

  const busOptions = (buses.data?.items ?? []).map((b) => ({
    value: b.id,
    label: `${b.registrationNumber}${b.name ? ` · ${b.name}` : ''}${b.driver && b.driver.id !== user?.id ? ` (driver: ${b.driver.fullName})` : ''}`,
  }));
  const studentOptions = (students.data?.items ?? []).map((s) => ({
    value: s.id,
    label: s.fullName,
    hint: [s.grade, s.parents?.length ? `parents: ${s.parents.map((p) => p.fullName).join(', ')}` : 'no parent linked'].filter(Boolean).join(' · '),
  }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Edit ${user!.fullName}` : role === 'parent' ? 'Add a parent' : 'Add a driver'}</DialogTitle>
          <DialogDescription>
            {role === 'parent' ? 'Parents only ever see their own children and their bus.' : 'Drivers only see their assigned bus, route and students.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4" id="user-form">
          {error && <div className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</div>}
          <ImageUpload value={form.profileImage} onChange={(v) => set('profileImage', v)} name={form.fullName} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name *" htmlFor="u-name">
              <Input id="u-name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required minLength={2} />
            </Field>
            <Field label="Email *" htmlFor="u-email">
              <Input id="u-email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} required />
            </Field>
            <Field label="Phone" htmlFor="u-phone">
              <Input id="u-phone" type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+216 …" />
            </Field>
            <Field label="Address" htmlFor="u-address">
              <Input id="u-address" value={form.address} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label={isEdit ? 'New password' : 'Password *'} htmlFor="u-pw" hint={isEdit ? 'Leave empty to keep the current password.' : 'At least 8 characters with a letter and a number.'} error={pwProblem}>
              <Input id="u-pw" type="password" autoComplete="new-password" value={form.password} onChange={(e) => set('password', e.target.value)} />
            </Field>
            {role === 'driver' && (
              <>
                <Field label="Licence number" htmlFor="u-licence">
                  <Input id="u-licence" value={form.licenseNumber} onChange={(e) => set('licenseNumber', e.target.value)} />
                </Field>
                <Field label="Availability">
                  <SimpleSelect
                    value={form.availability}
                    onValueChange={(v) => set('availability', v as Availability)}
                    options={(Object.keys(AVAILABILITY) as Availability[]).map((a) => ({ value: a, label: AVAILABILITY[a].label }))}
                  />
                </Field>
                <Field label="Assigned bus" hint="A bus has one driver; assigning moves the previous driver off it.">
                  <SimpleSelect value={form.busId} onValueChange={(v) => set('busId', v)} noneLabel="No bus" options={busOptions} placeholder="No bus" />
                </Field>
              </>
            )}
          </div>
          {role === 'parent' && (
            <Field label="Children">
              <MultiSelect options={studentOptions} value={form.studentIds} onChange={(v) => set('studentIds', v)} placeholder="Link students to this parent" max={20} />
            </Field>
          )}
          {isEdit && (
            <label className="flex items-center justify-between gap-4 rounded-xl border p-3">
              <span>
                <span className="block text-sm font-semibold">Account active</span>
                <span className="block text-xs text-muted-foreground">Inactive accounts cannot sign in and are signed out immediately.</span>
              </span>
              <Switch checked={form.isActive} onCheckedChange={(v) => set('isActive', v)} />
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" loading={save.isPending}>
            {isEdit ? 'Save changes' : 'Create account'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
