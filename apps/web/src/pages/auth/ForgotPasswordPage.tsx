import { MailCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { errorMessage, post } from '../../lib/api';

export default function ForgotPasswordPage() {
    const [email, setEmail] = useState('');
    const [sent, setSent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function submit(e: FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            await post('/auth/password/forgot', { email });
            setSent(true);
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    if (sent) {
        return (
            <div className="text-center">
                <MailCheck className="mx-auto mb-4 h-10 w-10 text-brand" />
                <h1 className="text-2xl font-semibold">Check your inbox</h1>
                <p className="mt-2 text-sm text-muted">If {email} has an account, a reset link is on its way. It works for 30 minutes.</p>
                <Link to="/login" className="mt-8 inline-block text-sm font-medium text-brand hover:underline">
                    Back to sign in
                </Link>
            </div>
        );
    }

    return (
        <div>
            <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
            <p className="mt-1 mb-7 text-sm text-muted">We'll email you a link to choose a new one.</p>
            <form onSubmit={submit} className="space-y-4">
                <Field label="Email">{(p) => <Input {...p} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
                <FormError message={error} />
                <Button type="submit" block size="lg" loading={busy}>
                    Send reset link
                </Button>
            </form>
            <p className="mt-8 text-center text-sm text-muted">
                Signed up with your phone? <Link to="/login" className="font-medium text-brand hover:underline">Use a code instead</Link>
            </p>
        </div>
    );
}
