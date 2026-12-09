import { updateProfileSchema } from '@fairshare/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LogOut, Monitor, Moon, Smartphone, Sun } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Field, FormError, Input } from '../components/ui/field';
import { Avatar, Badge, Card, ListSkeleton, SectionTitle, Segmented } from '../components/ui/misc';
import { del, errorMessage, patch, post, type Profile } from '../lib/api';
import { useAuth, useMe } from '../lib/auth';
import { timeAgo } from '../lib/format';
import { keys, useSessions } from '../lib/queries';
import { useTheme, type ThemePref } from '../lib/theme';

export default function ProfilePage() {
    const me = useMe();
    const { setUser, signOut } = useAuth();
    const [theme, setTheme] = useTheme();
    const [form, setForm] = useState({ name: me.name, upiId: me.upiId ?? '' });
    const [phoneOpen, setPhoneOpen] = useState(false);
    const [passwordOpen, setPasswordOpen] = useState(false);

    const save = useMutation({
        mutationFn: () => {
            const parsed = updateProfileSchema.safeParse({ name: form.name, upiId: form.upiId });
            if (!parsed.success) throw new Error(parsed.error.issues[0]!.message);
            return patch<Profile>('/me', parsed.data);
        },
        onSuccess: (u) => {
            setUser(u);
            toast.success('Profile saved');
        }
    });
    const resend = useMutation({
        mutationFn: () => post<{ sent: boolean }>('/auth/email/resend'),
        onSuccess: () => toast.success(`Confirmation link sent to ${me.email}`),
        onError: (err) => toast.error(errorMessage(err))
    });

    function submit(e: FormEvent) {
        e.preventDefault();
        save.mutate();
    }

    return (
        <div className="space-y-8 animate-in">
            <div className="rise relative overflow-hidden rounded-3xl bg-linear-135 from-brand to-brand-deep p-5 text-brand-fg md:p-6">
                <div aria-hidden className="pointer-events-none absolute -top-16 -right-10 h-56 w-56 rounded-full bg-white/10 blur-2xl will-change-transform [animation:drift_18s_ease-in-out_infinite_alternate]" />
                <div className="relative flex items-center gap-4">
                    <span className="pop-in rounded-full ring-4 ring-white/25">
                        <Avatar name={me.name} src={me.avatarUrl} size="lg" />
                    </span>
                    <div className="min-w-0">
                        <h1 className="truncate font-display text-2xl font-bold tracking-tight">{me.name}</h1>
                        <p className="text-sm opacity-85">Member since {new Date(me.createdAt).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</p>
                        {me.upiId && <p className="mt-1 truncate text-sm opacity-85">UPI · {me.upiId}</p>}
                    </div>
                </div>
            </div>

            <section>
                <SectionTitle>Profile</SectionTitle>
                <Card className="p-4">
                    <form onSubmit={submit} className="space-y-4">
                        <Field label="Name">{(p) => <Input {...p} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
                        <Field label="UPI ID" hint="Friends settling up with you get a one-tap UPI payment with the amount filled in.">
                            {(p) => <Input {...p} placeholder="yourname@okaxis" value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} />}
                        </Field>
                        <FormError message={save.error ? errorMessage(save.error) || (save.error as Error).message : null} />
                        <Button type="submit" loading={save.isPending} disabled={form.name === me.name && form.upiId === (me.upiId ?? '')}>
                            Save changes
                        </Button>
                    </form>
                </Card>
            </section>

            <section>
                <SectionTitle>Sign-in methods</SectionTitle>
                <Card className="divide-y divide-border">
                    <Row label="Email" value={me.email ?? 'Not added'}>
                        {me.email && (me.emailVerifiedAt ? <Badge tone="owed">verified</Badge> : <Button size="sm" variant="outline" onClick={() => resend.mutate()} loading={resend.isPending}>Verify</Button>)}
                    </Row>
                    <Row label="Phone" value={me.phone ?? 'Not added'}>
                        {me.phone && me.phoneVerifiedAt ? (
                            <Badge tone="owed">verified</Badge>
                        ) : (
                            <Button size="sm" variant="outline" onClick={() => setPhoneOpen(true)}>
                                {me.phone ? 'Verify' : 'Add'}
                            </Button>
                        )}
                    </Row>
                    <Row label="Google" value={me.hasGoogle ? 'Connected' : 'Not connected'} />
                    <Row label="Password" value={me.hasPassword ? '••••••••' : 'Not set'}>
                        <Button size="sm" variant="outline" onClick={() => setPasswordOpen(true)}>
                            {me.hasPassword ? 'Change' : 'Set'}
                        </Button>
                    </Row>
                </Card>
                {!me.emailVerifiedAt && me.email && <p className="mt-2 px-1 text-xs text-muted">Invites sent to your email reach you once it's verified.</p>}
            </section>

            <section>
                <SectionTitle>Appearance</SectionTitle>
                <Segmented<ThemePref>
                    label="Theme"
                    value={theme}
                    onChange={setTheme}
                    options={[
                        { value: 'system', label: <span className="inline-flex items-center gap-1.5"><Monitor className="h-4 w-4" /> Auto</span> },
                        { value: 'light', label: <span className="inline-flex items-center gap-1.5"><Sun className="h-4 w-4" /> Light</span> },
                        { value: 'dark', label: <span className="inline-flex items-center gap-1.5"><Moon className="h-4 w-4" /> Dark</span> }
                    ]}
                />
            </section>

            <Sessions />

            <Button variant="outline" block onClick={() => void signOut()}>
                <LogOut className="h-4 w-4" /> Sign out
            </Button>

            <PhoneDialog open={phoneOpen} onOpenChange={setPhoneOpen} />
            <PasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} hasPassword={me.hasPassword} />
        </div>
    );
}

function Row({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
    return (
        <div className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
                <p className="text-xs text-muted">{label}</p>
                <p className="truncate text-sm">{value}</p>
            </div>
            {children}
        </div>
    );
}

function describeDevice(ua: string | null) {
    if (!ua) return 'Unknown device';
    if (/Android/i.test(ua)) return 'Android';
    if (/Windows/i.test(ua)) return /Tauri|FairShare Windows/i.test(ua) ? 'Windows app' : 'Windows · browser';
    if (/iPhone|iPad/i.test(ua)) return 'iPhone / iPad';
    if (/Mac OS/i.test(ua)) return 'Mac · browser';
    if (/Linux/i.test(ua)) return 'Linux · browser';
    return 'Browser';
}

function Sessions() {
    const { data, isLoading } = useSessions();
    const qc = useQueryClient();
    const end = useMutation({
        mutationFn: (id: string) => del(`/auth/sessions/${id}`),
        onSuccess: () => qc.invalidateQueries({ queryKey: keys.sessions })
    });

    return (
        <section>
            <SectionTitle>Signed-in devices</SectionTitle>
            <Card className="divide-y divide-border">
                {isLoading ? (
                    <div className="p-4">
                        <ListSkeleton rows={2} />
                    </div>
                ) : (
                    data?.map((s) => (
                        <div key={s.id} className="flex items-center gap-3 px-4 py-3">
                            {/Android/i.test(s.userAgent ?? '') ? <Smartphone className="h-5 w-5 text-muted" /> : <Monitor className="h-5 w-5 text-muted" />}
                            <div className="min-w-0 flex-1 text-sm">
                                <p>
                                    {describeDevice(s.userAgent)} {s.current && <Badge tone="brand">this device</Badge>}
                                </p>
                                <p className="text-xs text-muted">Active {timeAgo(s.lastUsedAt)}</p>
                            </div>
                            {!s.current && (
                                <Button size="sm" variant="ghost" onClick={() => end.mutate(s.id)} loading={end.isPending && end.variables === s.id}>
                                    Sign out
                                </Button>
                            )}
                        </div>
                    ))
                )}
            </Card>
        </section>
    );
}

function PhoneDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
    const { setUser } = useAuth();
    const [phone, setPhone] = useState('');
    const [code, setCode] = useState('');
    const [sent, setSent] = useState(false);
    const send = useMutation({ mutationFn: () => post('/auth/otp/request', { phone }), onSuccess: () => setSent(true) });
    const verify = useMutation({
        mutationFn: () => post<Profile>('/auth/phone/verify', { phone, code }),
        onSuccess: (u) => {
            setUser(u);
            toast.success('Phone number verified');
            onOpenChange(false);
        }
    });
    const error = send.error ?? verify.error;

    return (
        <Dialog open={open} onOpenChange={onOpenChange} title="Add your phone" description="Sign in with a code and get invites sent to your number.">
            <div className="space-y-4 pt-2">
                <Field label="Mobile number">{(p) => <Input {...p} type="tel" inputMode="tel" placeholder="98765 43210" value={phone} disabled={sent} onChange={(e) => setPhone(e.target.value)} />}</Field>
                {sent && (
                    <Field label="Code">
                        {(p) => <Input {...p} autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}
                    </Field>
                )}
                <FormError message={error ? errorMessage(error) : null} />
                {sent ? (
                    <Button block onClick={() => verify.mutate()} loading={verify.isPending} disabled={code.length !== 6}>
                        Verify
                    </Button>
                ) : (
                    <Button block onClick={() => send.mutate()} loading={send.isPending} disabled={phone.replace(/\D/g, '').length < 10}>
                        Send code
                    </Button>
                )}
            </div>
        </Dialog>
    );
}

function PasswordDialog({ open, onOpenChange, hasPassword }: { open: boolean; onOpenChange: (o: boolean) => void; hasPassword: boolean }) {
    const { setUser, user } = useAuth();
    const [current, setCurrent] = useState('');
    const [next, setNext] = useState('');
    const change = useMutation({
        mutationFn: () => post<{ signedOutDevices: number }>('/auth/password/change', { currentPassword: hasPassword ? current : undefined, newPassword: next }),
        onSuccess: (r) => {
            if (user) setUser({ ...user, hasPassword: true });
            toast.success(r.signedOutDevices ? `Password saved. Signed out ${r.signedOutDevices} other device(s).` : 'Password saved');
            setCurrent('');
            setNext('');
            onOpenChange(false);
        }
    });

    return (
        <Dialog open={open} onOpenChange={onOpenChange} title={hasPassword ? 'Change password' : 'Set a password'} description="Other devices will be signed out.">
            <form
                className="space-y-4 pt-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    change.mutate();
                }}
            >
                {hasPassword && (
                    <Field label="Current password">{(p) => <Input {...p} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
                )}
                <Field label="New password" hint="At least 8 characters.">
                    {(p) => <Input {...p} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
                </Field>
                <FormError message={change.error ? errorMessage(change.error) : null} />
                <Button type="submit" block loading={change.isPending} disabled={next.length < 8}>
                    Save password
                </Button>
            </form>
        </Dialog>
    );
}
