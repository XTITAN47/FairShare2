import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { Segmented } from '../../components/ui/misc';
import { ApiError, errorMessage, post, type AuthResponse } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { GoogleButton } from './GoogleButton';

export default function LoginPage() {
    const [mode, setMode] = useState<'email' | 'phone'>('email');
    const [error, setError] = useState<string | null>(null);

    return (
        <div>
            <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
            <p className="mt-1 mb-7 text-sm text-muted">Sign in to see who owes what.</p>

            <GoogleButton onError={setError} />

            <Segmented
                label="Sign in with"
                value={mode}
                onChange={(m) => {
                    setMode(m);
                    setError(null);
                }}
                options={[
                    { value: 'email', label: 'Email' },
                    { value: 'phone', label: 'Phone' }
                ]}
            />
            <div className="mt-5">{mode === 'email' ? <EmailForm error={error} setError={setError} /> : <PhoneForm error={error} setError={setError} />}</div>

            <p className="mt-8 text-center text-sm text-muted">
                New here?{' '}
                <Link to={{ pathname: '/register', search: useLocation().search }} className="font-medium text-brand hover:underline">
                    Create an account
                </Link>
            </p>
        </div>
    );
}

function EmailForm({ error, setError }: { error: string | null; setError: (e: string | null) => void }) {
    const { signIn } = useAuth();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);

    async function submit(e: FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            await signIn(await post<AuthResponse>('/auth/login', { email, password }));
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <form onSubmit={submit} className="space-y-4" noValidate>
            <Field label="Email">{(p) => <Input {...p} type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
            <Field
                label={
                    <span className="flex justify-between">
                        Password
                        <Link to="/forgot-password" className="text-xs font-normal text-brand hover:underline">
                            Forgot?
                        </Link>
                    </span>
                }
            >
                {(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}
            </Field>
            <FormError message={error} />
            <Button type="submit" block size="lg" loading={busy}>
                Sign in
            </Button>
        </form>
    );
}

/** Phone number → 6-digit code → (new numbers only) your name. */
export function PhoneForm({ error, setError }: { error: string | null; setError: (e: string | null) => void }) {
    const { signIn } = useAuth();
    const [step, setStep] = useState<'phone' | 'code' | 'name'>('phone');
    const [phone, setPhone] = useState('');
    const [code, setCode] = useState('');
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const [cooldown, setCooldown] = useState(0);

    function startCooldown(seconds: number) {
        setCooldown(seconds);
        const t = setInterval(() => setCooldown((c) => (c <= 1 ? (clearInterval(t), 0) : c - 1)), 1000);
    }

    async function sendCode() {
        setBusy(true);
        setError(null);
        try {
            const res = await post<{ resendAfter: number }>('/auth/otp/request', { phone });
            setStep('code');
            startCooldown(res.resendAfter);
        } catch (err) {
            if (err instanceof ApiError && typeof err.details.retryAfter === 'number') startCooldown(err.details.retryAfter);
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    async function verify(e?: FormEvent) {
        e?.preventDefault();
        setBusy(true);
        setError(null);
        try {
            await signIn(await post<AuthResponse>('/auth/otp/verify', { phone, code, ...(step === 'name' ? { name } : {}) }));
        } catch (err) {
            if (err instanceof ApiError && err.code === 'NAME_REQUIRED') setStep('name');
            else setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    if (step === 'phone') {
        return (
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    void sendCode();
                }}
                className="space-y-4"
            >
                <Field label="Mobile number" hint="We'll text you a 6-digit code. Indian numbers can skip +91.">
                    {(p) => <Input {...p} type="tel" autoComplete="tel" inputMode="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} required />}
                </Field>
                <FormError message={error} />
                <Button type="submit" block size="lg" loading={busy} disabled={phone.replace(/\D/g, '').length < 10}>
                    Send code
                </Button>
            </form>
        );
    }

    return (
        <form onSubmit={verify} className="space-y-4">
            {step === 'code' ? (
                <Field label="Enter the code" hint={`Sent to ${phone}`}>
                    {(p) => (
                        <Input
                            {...p}
                            autoFocus
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            className="text-center text-2xl tracking-[0.5em] tabular"
                            value={code}
                            onChange={(e) => {
                                const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                                setCode(v);
                            }}
                        />
                    )}
                </Field>
            ) : (
                <Field label="What should friends call you?" hint="New number: this creates your account.">
                    {(p) => <Input {...p} autoFocus autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
                </Field>
            )}
            <FormError message={error} />
            <Button type="submit" block size="lg" loading={busy} disabled={step === 'code' ? code.length !== 6 : name.trim().length < 1}>
                {step === 'code' ? 'Verify' : 'Create account'}
            </Button>
            <div className="flex justify-between text-sm">
                <button type="button" className="text-muted hover:text-fg" onClick={() => setStep('phone')}>
                    Change number
                </button>
                <button type="button" className="text-brand disabled:text-subtle" disabled={cooldown > 0 || busy} onClick={() => void sendCode()}>
                    {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
                </button>
            </div>
        </form>
    );
}
