import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { errorMessage, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';

export default function ResetPasswordPage() {
    const [params] = useSearchParams();
    const token = params.get('token') ?? '';
    const navigate = useNavigate();
    const { user, signOut } = useAuth();
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (password !== confirm) return setError("The passwords don't match");
        setBusy(true);
        setError(null);
        try {
            await post('/auth/password/reset', { token, password });
            // Every device was signed out, including this one.
            if (user) await signOut();
            toast.success('Password changed. Sign in with the new one.');
            navigate('/login', { replace: true });
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    if (!token) {
        return (
            <p className="text-sm text-muted">
                This link is incomplete. <Link to="/forgot-password" className="text-brand">Ask for a new one</Link>.
            </p>
        );
    }

    return (
        <div>
            <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
            <p className="mt-1 mb-7 text-sm text-muted">You'll be signed out on every device.</p>
            <form onSubmit={submit} className="space-y-4">
                <Field label="New password" hint="At least 8 characters.">
                    {(p) => <Input {...p} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
                </Field>
                <Field label="Type it again">{(p) => <Input {...p} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
                <FormError message={error} />
                <Button type="submit" block size="lg" loading={busy} disabled={password.length < 8}>
                    Save password
                </Button>
            </form>
        </div>
    );
}
