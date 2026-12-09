import { registerSchema } from '@fairshare/shared';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { errorMessage, post, type AuthResponse } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { GoogleButton } from './GoogleButton';

export default function RegisterPage() {
    const { signIn } = useAuth();
    const [form, setForm] = useState({ name: '', email: '', password: '' });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

    async function submit(e: FormEvent) {
        e.preventDefault();
        setError(null);
        const parsed = registerSchema.safeParse(form);
        if (!parsed.success) {
            setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
            return;
        }
        setErrors({});
        setBusy(true);
        try {
            await signIn(await post<AuthResponse>('/auth/register', parsed.data));
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <div>
            <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
            <p className="mt-1 mb-7 text-sm text-muted">It takes a minute. No card, no catch.</p>
            <GoogleButton onError={setError} />
            <form onSubmit={submit} className="space-y-4" noValidate>
                <Field label="Your name" error={errors.name}>
                    {(p) => <Input {...p} autoComplete="name" value={form.name} onChange={set('name')} />}
                </Field>
                <Field label="Email" error={errors.email}>
                    {(p) => <Input {...p} type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set('email')} />}
                </Field>
                <Field label="Password" error={errors.password} hint="At least 8 characters.">
                    {(p) => <Input {...p} type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />}
                </Field>
                <FormError message={error} />
                <Button type="submit" block size="lg" loading={busy}>
                    Create account
                </Button>
            </form>
            <p className="mt-8 text-center text-sm text-muted">
                Have an account or a phone login?{' '}
                <Link to={{ pathname: '/login', search: useLocation().search }} className="font-medium text-brand hover:underline">
                    Sign in
                </Link>
            </p>
        </div>
    );
}
